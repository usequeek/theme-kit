'use client';

import { createStore } from 'zustand/vanilla';
import { bindStore } from './bind-store';
import { createJSONStorage, persist } from 'zustand/middleware';

export interface StorefrontUser {
  id: string;
  name: string;
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string;
  avatar: string | null;
  /** API flag: false for social/email signups that still lack a real phone. */
  profile_complete?: boolean;
  delivery_info?: {
    map_lat: number;
    map_lng: number;
    address: string;
  };
}

/**
 * A signed-in customer whose account is missing the details we require to
 * fulfil an order. The API's `profile_complete` is itself derived purely from
 * phone+name presence (`phone !== null && name !== ''`), so both it and the raw
 * `!user.phone` check are gated by `requiresPhone` together — there's no case where one applies without the
 * other.
 *
 * `requiresPhone` — defaults true (delivery/pickup orders need a real number
 * to reach the customer). Pass false for in-person channels like instore_qr:
 * the vendor already has the customer physically present, so a phone is not
 * needed to fulfil the order (matches POS, which never requires it either).
 *
 * `requiresEmail` — pass true for an automated-shipping vendor: the
 * courier lookup needs a real email, which a phone-OTP-only signup never has.
 * Defaults false everywhere else so this stays a no-op for every other caller.
 */
export function isProfileIncomplete(
  user: StorefrontUser | null,
  options: { requiresPhone?: boolean; requiresEmail?: boolean } = {},
): boolean {
  if (!user) {
    return false;
  }
  const { requiresPhone = true, requiresEmail = false } = options;
  return (requiresPhone && (user.profile_complete === false || !user.phone)) || (requiresEmail && !user.email);
}

interface UserState {
  user: StorefrontUser | null;
  isAuthenticated: boolean;
  setUser: (user: StorefrontUser) => void;
  updateDeliveryInfo: (info: { map_lat: number; map_lng: number; address: string }) => void;
  logout: () => void;
}

const STORAGE_KEY = 'queek-storefront-user';

/**
 * A locked-pages store (G7) never keeps the shopper in storage: the store's server renders the four values a theme may know
 * (signed in, first name, name, avatar) and `seedLockedShopper` puts exactly those here. Every other field is empty.
 */
let memoryOnly = false;

const userStorage = {
  getItem: (name: string): string | null => (memoryOnly || typeof window === 'undefined' ? null : localStorage.getItem(name)),
  setItem: (name: string, value: string): void => { if (!memoryOnly && typeof window !== 'undefined') localStorage.setItem(name, value); },
  removeItem: (name: string): void => { if (typeof window !== 'undefined') localStorage.removeItem(name); },
};

export const userStore = createStore<UserState>()(
  persist(
    (set) => ({
      user: null,
      isAuthenticated: false,
      setUser: (user) => set({ user, isAuthenticated: true }),
      updateDeliveryInfo: (info) =>
        set((state) => ({
          user: state.user ? { ...state.user, delivery_info: info } : null,
        })),
      logout: () => set({ user: null, isAuthenticated: false }),
    }),
    {
      name: STORAGE_KEY,
      storage: createJSONStorage(() => userStorage),
    },
  ),
);

/** The React hook over `userStore`: the same store (zustand's `create` is `createStore` + this), so `useUserStore.getState()` is
 *  `userStore.getState()`. Code that must not load React (the standalone Liquid page) imports `userStore`; this line is pure, so a
 *  bundle that never reads `useUserStore` drops it, and React with it. */
export const useUserStore = /* @__PURE__ */ bindStore(userStore);

/** The shopper a locked-pages store's server rendered (null = signed out); storage is never read or written again in this tab. */
export function seedLockedShopper(shopper: { firstName: string; name: string; avatar: string | null } | null): void {
  // The shopper details an older kit stored (email, phone, name) are removed on every page of the store: the server's snapshot
  // replaces them, and nothing a theme could read stays behind.
  if (!memoryOnly) userStorage.removeItem(STORAGE_KEY);
  memoryOnly = true;
  const current = userStore.getState();
  const user: StorefrontUser | null = shopper
    ? { id: '', name: shopper.name, first_name: shopper.firstName, last_name: '', email: null, phone: '', avatar: shopper.avatar, profile_complete: true }
    : null;
  if (JSON.stringify(current.user) === JSON.stringify(user) && current.isAuthenticated === (user !== null)) return;
  userStore.setState({ user, isAuthenticated: user !== null });
}

// Cross-tab sync: when another tab logs in or out, rehydrate this tab
// so auth state stays consistent everywhere the SDK is used.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY && !memoryOnly) {
      void userStore.persist.rehydrate();
    }
  });
}
