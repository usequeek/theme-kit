'use client';

import type { ComponentProps, JSX } from 'react';
import { useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { needsHardNavigation } from '../sdk/locked-navigation';
import { navigateTo } from '../utils/navigate';

/**
 * A link that is a full page load where G7 needs one, and a normal client-side link everywhere else. On a locked-pages store a
 * locked page's memory holds the shopper's access token, so nothing may soft-navigate into, out of or between locked pages: a
 * themed page mounted inside that document would run beside the token (`needsHardNavigation`). Every other store: unchanged.
 */
export function LockedAwareLink(props: ComponentProps<typeof Link>): JSX.Element {
  if (typeof props.href === 'string' && needsHardNavigation(props.href)) {
    const href = props.href;
    // Next's routing-only props have no meaning on a plain anchor.
    const { href: _href, prefetch: _prefetch, replace: _replace, scroll: _scroll, shallow: _shallow, passHref: _passHref, legacyBehavior: _legacy, locale: _locale, onNavigate: _onNavigate, ...rest } = props as ComponentProps<typeof Link> & { onNavigate?: unknown };
    return <a {...(rest as ComponentProps<'a'>)} href={href} />;
  }

  return <Link {...props} />;
}

/** `push`/`replace` that are full page loads where G7 needs one (as LockedAwareLink) and the router's own move everywhere else. */
export function useLockedAwareRouter(): { push: (url: string) => void; replace: (url: string) => void } {
  const router = useRouter();

  return useMemo(() => ({
    push: (url: string) => (needsHardNavigation(url) ? navigateTo(url) : router.push(url)),
    replace: (url: string) => (needsHardNavigation(url) ? window.location.replace(url) : router.replace(url)),
  }), [router]);
}
