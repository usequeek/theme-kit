'use client';

import { QueekSdkError } from '@usequeek/client-sdk';
import { useAuthModalStore } from '../stores/auth-modal-store';
import { useUserStore } from '../stores/user-store';
import { isReauthSuppressed } from './reauth-guard';
import { isLockedPagesMode, lockedPagesPaths, lockedSignInHref, setMemoryAccessToken } from './queek-client';
import { navigateTo } from '../utils/navigate';

/**
 * True when the error is an unauthenticated (401) failure from the API or the
 * SDK token layer: the customer session is missing, expired or revoked.
 *
 * @example
 * try {
 *   await client.get('/client/orders');
 * } catch (error) {
 *   if (isUnauthenticatedError(error)) triggerReauth('orders');
 * }
 */
export function isUnauthenticatedError(err: unknown): boolean {
  if (err instanceof QueekSdkError) {
    if (err.code === 'unauthenticated') return true;
    if (err.status === 401) return true;
  }
  return false;
}

/**
 * Clear the local customer session and open the sign-in modal. Safe to call
 * repeatedly. The SDK's `onUnauthenticated` callback (configured in
 * `queek-client.ts`) calls it, so most code never needs to.
 *
 * `reason` (usually the request path) is logged to help trace which call
 * lost the session. It must not contain tokens.
 */
export function triggerReauth(reason?: string): void {
  if (isReauthSuppressed()) {
    console.warn(`[theme-kit] a request lost its session (${reason ?? 'unknown request'}), but sign-in is in progress, so the customer was not signed out.`);
    return;
  }
  if (reason) {
    console.warn(`[theme-kit] session expired on ${reason}: signing the customer out and opening sign-in.`);
  }
  useUserStore.getState().logout();
  // A locked-pages store (G7): the session is the server's; a lost one means signing in again on the store's own sign-in page,
  // a full navigation (never a modal over a themed page). Already there: nothing to do.
  if (isLockedPagesMode()) {
    setMemoryAccessToken(null);
    const signIn = lockedPagesPaths()?.signIn ?? '/auth/login';
    if (typeof window !== 'undefined' && window.location.pathname !== signIn) navigateTo(lockedSignInHref('login'));
    return;
  }
  useAuthModalStore.getState().open('login');
}
