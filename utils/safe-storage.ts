/**
 * The ONE door to `localStorage` and `sessionStorage`. No other source file in the kit touches either (`tests/safe-storage-guard.test.ts`).
 *
 * Where site storage is blocked (third-party cookies off, the store in an iframe, some privacy settings and extensions) even READING
 * the `window.localStorage` property throws a SecurityError, so `?.` and `typeof` guards do not help: only a try/catch does. That
 * unguarded read took a whole storefront page down.
 *
 * Here no call throws. Memory is consulted ONLY when the browser's storage is unreachable or throws: a `null` from working storage
 * means the value is genuinely absent, and falling back to memory there would make the two disagree. Memory keeps a value stable for the
 * rest of the page view (a cart token, a checkout attempt id) and is forgotten on a full reload. It is never used on the server, where
 * a module-level map would be shared between visitors.
 */

export interface SafeStore {
  get(key: string): string | null;
  /** True when the browser's own storage took the value; false when only this page view's memory holds it. */
  set(key: string, value: string): boolean;
  remove(key: string): void;
}

type Area = 'localStorage' | 'sessionStorage';

function makeStore(area: Area): SafeStore {
  const memory = new Map<string, string>();

  const reach = (): Storage | null => {
    try {
      return globalThis[area] ?? null;
    } catch {
      return null;
    }
  };

  return {
    get(key) {
      if (typeof window === 'undefined') return null;
      try {
        const storage = reach();
        if (storage) return storage.getItem(key);
      } catch {
        /* blocked: memory below */
      }

      return memory.get(key) ?? null;
    },
    set(key, value) {
      if (typeof window === 'undefined') return false;
      try {
        const storage = reach();
        if (storage) {
          storage.setItem(key, value);
          memory.delete(key);

          return true;
        }
      } catch {
        /* blocked or full: memory below */
      }
      memory.set(key, value);

      return false;
    },
    remove(key) {
      memory.delete(key);
      if (typeof window === 'undefined') return;
      try {
        reach()?.removeItem(key);
      } catch {
        /* blocked: nothing was kept there either */
      }
    },
  };
}

/** Survives a reload and other tabs (where the browser allows it). */
export const localStore: SafeStore = makeStore('localStorage');

/** One tab session. */
export const sessionStore: SafeStore = makeStore('sessionStorage');
