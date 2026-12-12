const KEY = 'bookpadel.returnPath';
const LIFETIME_MS = 24 * 60 * 60 * 1000;

/**
 * Registering goes through an email, which opens a new tab. This remembers where
 * someone was going, so a match invitation is not lost on the way.
 */
export function rememberReturnPath(path: string): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ path, until: Date.now() + LIFETIME_MS }));
  } catch {
    // Without storage they can still open the link again.
  }
}

export function takeReturnPath(): string | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { path: string; until: number } | null;
    localStorage.removeItem(KEY);
    return saved && saved.until > Date.now() && /^\/(?!\/)/.test(saved.path) ? saved.path : null;
  } catch {
    return null;
  }
}
