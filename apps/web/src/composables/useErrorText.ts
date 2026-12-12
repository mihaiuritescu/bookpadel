import { useI18n } from 'vue-i18n';
import { ApiError } from '@/api/client.ts';

export function useErrorText() {
  const { t, te } = useI18n();
  return {
    errorText: (error: unknown) => t(`errors.${error instanceof ApiError ? error.code : 'internal'}`),
    fieldErrorText: (code: string) => t(te(`fieldErrors.${code}`) ? `fieldErrors.${code}` : 'fieldErrors.invalid'),
  };
}
