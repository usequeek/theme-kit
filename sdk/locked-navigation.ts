'use client';

/**
 * Whether this tab is on a locked-pages store (G7), and which moves must be full page loads there. A plain module with no
 * dependency, so links and hooks can ask without pulling in the SDK client. Written only by `enterLockedPagesMode`
 * (`sdk/queek-client`).
 */

let active = false;
let pageLocked = false;
let lockedPathTest: ((href: string) => boolean) | null = null;

export function setLockedNavigation(state: { pageLocked?: boolean; isLockedPath?: (href: string) => boolean }): void {
  active = true;
  pageLocked = state.pageLocked === true;
  lockedPathTest = state.isLockedPath ?? null;
}

/** This document is a locked page of a locked-pages store (a fresh full load, rendered for its own address). */
export function isLockedPage(): boolean {
  return active && pageLocked;
}

/** This tab is on a locked-pages store. */
export function isLockedPagesMode(): boolean {
  return active;
}

/**
 * Whether moving to `href` must be a full page load: on a locked-pages store, leaving a locked page (its memory holds the token)
 * or entering one (it must start as a fresh document). Themed page to themed page stays a client-side move; every other store is
 * unchanged.
 */
export function needsHardNavigation(href: string): boolean {
  if (!active) return false;
  if (pageLocked) return true;
  try {
    return lockedPathTest?.(href) ?? false;
  } catch {
    return true;
  }
}
