'use client';

import { createStore } from 'zustand/vanilla';
import { bindStore } from './bind-store';
import { isLockedPagesMode, lockedSignInHref } from '../sdk/queek-client';
import { navigateTo } from '../utils/navigate';

interface AuthModalState {
  isOpen: boolean;
  mode: 'login' | 'signup';
  open: (mode?: 'login' | 'signup') => void;
  close: () => void;
}

/**
 * Open and close state for the sign-in modal. `open('signup')` starts on the sign-up step. Most code uses `useAuth()` instead.
 * On a locked-pages store (G7) there is no modal: `open()` is a full navigation to the store's own sign-in page, which brings the
 * shopper back here.
 */
export const authModalStore = createStore<AuthModalState>()((set) => ({
  isOpen: false,
  mode: 'login',
  open: (mode = 'login') => {
    if (isLockedPagesMode()) {
      navigateTo(lockedSignInHref(mode));
      return;
    }
    set({ isOpen: true, mode });
  },
  close: () => set({ isOpen: false }),
}));

/** The React hook over `authModalStore`: the same store (zustand's `create` is `createStore` + this), so `useAuthModalStore.getState()` is
 *  `authModalStore.getState()`. Code that must not load React (the standalone Liquid page) imports `authModalStore`; this line is pure, so a
 *  bundle that never reads `useAuthModalStore` drops it, and React with it. */
export const useAuthModalStore = /* @__PURE__ */ bindStore(authModalStore);
