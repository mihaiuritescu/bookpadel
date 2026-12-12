import { onBeforeUnmount, onMounted, type Ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { onBeforeRouteLeave } from 'vue-router';
import { useSessionStore } from '@/stores/session.ts';

/** Asks before leaving a page with changes that were not saved. */
export function useUnsavedGuard(isDirty: Readonly<Ref<boolean>>) {
  const { t } = useI18n();
  const session = useSessionStore();
  onBeforeRouteLeave(() => !isDirty.value || !session.isLoggedIn || window.confirm(t('common.leave')));

  const onUnload = (event: BeforeUnloadEvent) => {
    if (isDirty.value) event.preventDefault();
  };
  onMounted(() => window.addEventListener('beforeunload', onUnload));
  onBeforeUnmount(() => window.removeEventListener('beforeunload', onUnload));
}
