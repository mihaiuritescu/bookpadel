import type { Locale } from '@bookpadel/shared';

const DELETED_PLAYER: Record<Locale, string> = { ro: 'Jucător șters', en: 'Deleted player' };

/** For emails and files. The screens translate an empty name themselves. */
export const nameIn = (locale: Locale, name: string | null | undefined) => name || DELETED_PLAYER[locale];
