import { computed, reactive, ref, watch, type UnwrapNestedRefs } from 'vue';
import type { z } from 'zod';
import { ApiError } from '@/api/client.ts';
import { useErrorText } from './useErrorText.ts';

/**
 * Form state checked with the same rules as the API. Fields are checked on the
 * first submit and then live, so nobody sees errors while still typing.
 */
export function useForm<Schema extends z.ZodObject, Values extends Record<keyof z.input<Schema>, unknown>>(
  schema: Schema,
  initial: Values,
  submit: (values: z.output<Schema>) => Promise<unknown>,
) {
  const { errorText, fieldErrorText } = useErrorText();
  const values = reactive({ ...initial }) as UnwrapNestedRefs<Values>;
  const codes = ref<Record<string, string>>({});
  const failure = ref<unknown>(null);
  const pending = ref(false);
  let live = false;

  function check() {
    const result = schema.safeParse(values);
    codes.value = {};
    for (const issue of result.error?.issues ?? []) codes.value[issue.path.join('.')] ??= issue.message;
    return result;
  }

  watch(values, () => {
    if (live) check();
  });

  async function onSubmit() {
    if (pending.value) return;
    failure.value = null;
    live = true;
    const result = check();
    if (!result.success) return;
    pending.value = true;
    try {
      await submit(result.data);
    } catch (error) {
      if (error instanceof ApiError && Object.keys(error.fields).length > 0) codes.value = error.fields;
      else failure.value = error;
    } finally {
      pending.value = false;
    }
  }

  function reset() {
    live = false;
    Object.assign(values, initial);
    codes.value = {};
    failure.value = null;
  }

  // Computed from codes, so messages follow a language switch.
  const errors = computed(() =>
    Object.fromEntries(Object.entries(codes.value).map(([field, code]) => [field, fieldErrorText(code)])),
  );
  const formError = computed(() => (failure.value ? errorText(failure.value) : ''));

  /** The error code of the last failed submit, for pages that react to a specific one. */
  const failureCode = computed(() => (failure.value instanceof ApiError ? failure.value.code : null));

  return { values, errors, formError, failureCode, pending, onSubmit, reset };
}
