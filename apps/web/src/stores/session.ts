import type { CurrentUser, Locale, LoginInput, UpdateMeInput } from '@bookpadel/shared';
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { accountApi } from '@/api/account.ts';
import { applyLocale } from '@/plugins/i18n.ts';

export const useSessionStore = defineStore('session', () => {
  const user = ref<CurrentUser | null>(null);
  /** False until we know whether somebody is logged in. */
  const ready = ref(false);
  let loading: Promise<void> | undefined;

  const isLoggedIn = computed(() => user.value !== null);

  function setUser(next: CurrentUser | null) {
    user.value = next;
    if (next) void applyLocale(next.locale);
  }

  /** Asks the server who is logged in, once. Tries again later if the server was unreachable. */
  function ensureLoaded(): Promise<void> {
    loading ??= refresh()
      .catch(() => {
        loading = undefined;
      })
      .finally(() => {
        ready.value = true;
      });
    return loading;
  }

  async function refresh() {
    setUser(await accountApi.session());
  }

  async function login(input: LoginInput) {
    setUser(await accountApi.login(input));
  }

  async function completeRegistration(token: string, password: string) {
    setUser(await accountApi.completeRegistration(token, password));
  }

  async function logout() {
    await accountApi.logout();
    user.value = null;
  }

  async function update(input: UpdateMeInput) {
    setUser(await accountApi.update(input));
  }

  async function uploadAvatar(file: File) {
    setUser(await accountApi.uploadAvatar(file));
  }

  async function removeAvatar() {
    setUser(await accountApi.removeAvatar());
  }

  /** Switches at once; people who are logged in also get their emails in that language. */
  async function changeLocale(locale: Locale) {
    await applyLocale(locale);
    if (user.value) await update({ locale });
  }

  return {
    user,
    ready,
    isLoggedIn,
    setUser,
    ensureLoaded,
    refresh,
    login,
    completeRegistration,
    logout,
    update,
    uploadAvatar,
    removeAvatar,
    changeLocale,
  };
});
