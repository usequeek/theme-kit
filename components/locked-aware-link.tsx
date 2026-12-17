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
  const target = hrefString(props.href);
  if (needsHardNavigation(target)) {
    // Next's routing-only props have no meaning on a plain anchor.
    const { href: _href, prefetch: _prefetch, replace: _replace, scroll: _scroll, shallow: _shallow, passHref: _passHref, legacyBehavior: _legacy, locale: _locale, onNavigate: _onNavigate, ...rest } = props as ComponentProps<typeof Link> & { onNavigate?: unknown };
    return <a {...(rest as ComponentProps<'a'>)} href={target} />;
  }

  return <Link {...props} />;
}

/** A link target as the address it names: a string as is, a URL object (`{pathname, query, hash}`) formatted. */
function hrefString(href: ComponentProps<typeof Link>['href']): string {
  if (typeof href === 'string') return href;
  const query = typeof href.query === 'string'
    ? href.query
    : new URLSearchParams(Object.entries(href.query ?? {}).flatMap(([key, value]) => (Array.isArray(value) ? value : [value]).filter((v) => v !== undefined && v !== null).map((v) => [key, String(v)]))).toString();
  const rawSearch = href.search ?? query;
  const search = rawSearch ? `?${String(rawSearch).replace(/^\?/, '')}` : '';
  const hash = href.hash ? `#${href.hash.replace(/^#/, '')}` : '';

  return `${href.pathname ?? ''}${search}${hash}` || '/';
}

/** `push`/`replace` that are full page loads where G7 needs one (as LockedAwareLink) and the router's own move everywhere else. */
export function useLockedAwareRouter(): { push: (url: string) => void; replace: (url: string) => void } {
  const router = useRouter();

  return useMemo(() => ({
    push: (url: string) => (needsHardNavigation(url) ? navigateTo(url) : router.push(url)),
    replace: (url: string) => (needsHardNavigation(url) ? window.location.replace(url) : router.replace(url)),
  }), [router]);
}
