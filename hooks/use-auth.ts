'use client';

import { useAuthModalStore } from '../stores/auth-modal-store';
import { useUserStore } from '../stores/user-store';
import { isLockedPagesMode, lockedPagesPaths } from '../sdk/queek-client';
import { navigateTo } from '../utils/navigate';

/** Sign-out on a locked-pages store (G7) is the store's own page, which ends the server session; elsewhere the local sign-out. */
function lockedAwareLogout(storeLogout: () => void): () => void {
  return () => {
    const paths = lockedPagesPaths();
    if (isLockedPagesMode() && paths) {
      navigateTo(paths.logout);
      return;
    }
    storeLogout();
  };
}

/**
 * The signed-in customer and the sign-in modal controls.
 *
 * `user` is null and `isAuthenticated` false until the shopper signs in.
 * `openAuthModal('signup')` opens the kit's sign-in flow on the sign-up step.
 *
 * @example
 * const { user, isAuthenticated, openAuthModal, logout } = useAuth();
 * return isAuthenticated ? <button onClick={logout}>Sign out</button> : <button onClick={() => openAuthModal()}>Sign in</button>;
 */
export function useAuth() {
  return {
    user: useUserStore((state) => state.user),
    isAuthenticated: useUserStore((state) => state.isAuthenticated),
    setUser: useUserStore((state) => state.setUser),
    logout: lockedAwareLogout(useUserStore((state) => state.logout)),
    openAuthModal: useAuthModalStore((state) => state.open),
    closeAuthModal: useAuthModalStore((state) => state.close),
    authModalOpen: useAuthModalStore((state) => state.isOpen),
    authMode: useAuthModalStore((state) => state.mode),
  };
}
