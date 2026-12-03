import { cookies, headers } from 'next/headers';
import { resolveCustomDomainVendorSlug, resolveCustomDomainVendorSlugRemote, resolveSubdomainVendorSlug, toPrimaryStoreHost } from '../utils/vendor-host';
import { LOCALE_CODE_HEADER, parseLocaleCode, withLocaleQuery, withLocaleTags } from '../utils/locale';
import { isMarketPricedPath, readMarketFromCookieString, withMarketQuery } from '../utils/market';
import { API_BASE_URL, request, type RequestCachePolicy, type RequestOptions } from './client';
import { getActivePlatform } from './platform';
import { readProxySecret, storefrontProxyHeaders } from './storefront-proxy-auth';

/**
 * Origin of the incoming storefront request, forwarded to the API so it
 * resolves the vendor exactly as it does for a real browser request (subdomain,
 * apex/path and custom-domain storefronts all work with zero configuration).
 *
 * MUST be read OUTSIDE a React `cache()` scope — `headers()` is a dynamic API
 * and throws when called inside a cached function. Callers read it here, then
 * pass the value into the cached fetchers.
 */
export async function getRequestOrigin(): Promise<string | undefined> {
  const h = await headers();
  const host = h.get('host');
  if (!host) return undefined;
  const proto = h.get('x-forwarded-proto') ?? (host.includes('localhost') ? 'http' : 'https');
  return `${proto}://${host}`;
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

const hostnameOf = (host: string): string => host.replace(/:\d+$/, '').toLowerCase();

/**
 * The host the visitor asked for. A standalone server bound to a loopback address proxies its own rewrites back to itself with
 * `Host: localhost:<port>` and the visitor's host in `x-forwarded-host`; that header is read on such a loopback hop only: a loopback
 * Host AND a server bound to a loopback address only (`HOSTNAME`), the storefront's own rewrite-hop rule. A server bound to every
 * interface (production, `0.0.0.0`) never proxies a rewrite to itself, so there the header is never read, and a request from outside
 * cannot pose as another host with it. A store on its own host then keeps an empty base path on that hop too, instead of `/<vendor>`
 * (which made links that a store's own pages classify wrongly).
 */
function visitorHost(h: { get(name: string): string | null }, boundHost: string | undefined = process.env.HOSTNAME): string | null {
  const host = h.get('host');
  if (!host) return null;
  if (!LOOPBACK_HOSTS.has(hostnameOf(host)) || !LOOPBACK_HOSTS.has(hostnameOf(boundHost ?? ''))) return host;
  const forwarded = h.get('x-forwarded-host')?.split(',')[0]?.trim();

  return forwarded || host;
}

/**
 * Absolute store base URL for the current request — the single source of truth
 * for the subdomain-vs-path `basePath` resolution (subdomain/custom-domain
 * storefronts serve at the bare origin; path-based access serves under
 * `/vendor-slug`). Every canonical URL, sitemap entry, and JSON-LD `url` field
 * must derive from this instead of re-deriving `basePath` inline.
 *
 * The host is the request's, except that a legacy store domain is named by the
 * primary one (see `STOREFRONT_LEGACY_DOMAINS`).
 */
export async function resolveStoreBaseUrl(vendor: string): Promise<string | null> {
  const h = await headers();
  const publicHost = visitorHost(h);
  if (!publicHost) return null;
  const proto = h.get('x-forwarded-proto') ?? (publicHost.includes('localhost') ? 'http' : 'https');
  const origin = `${proto}://${publicHost}`;
  const host = publicHost.split(':')[0] ?? '';
  const isSubdomain = !!(
    resolveSubdomainVendorSlug(host) ??
    resolveCustomDomainVendorSlug(host) ??
    (host ? await resolveCustomDomainVendorSlugRemote(host) : null)
  );
  const basePath = isSubdomain ? '' : `/${vendor}`;

  // A store reached on a legacy store domain (`STOREFRONT_LEGACY_DOMAINS`) is still
  // addressed by the primary one: the URL we emit must be the one to index and share.
  const canonicalOrigin = origin.replace(/^([a-z][a-z0-9+.-]*:\/\/)(.+)$/i, (_match, scheme: string, authority: string) => `${scheme}${toPrimaryStoreHost(authority)}`);

  return `${canonicalOrigin}${basePath}`;
}

/**
 * Server-side client for the unified `/client/store/*` scope — SSR CMS content
 * (theme, menus, pages, posts, galleries, policies). The vendor is resolved from
 * the forwarded request `Origin` (+ `X-Vendor-Slug`); pass `origin` from
 * {@link getRequestOrigin}. Replaces the legacy v1 `/vendors/{slug}/store/*` routes.
 */
/**
 * Abort budget for SSR reads. Sized above the observed p99 of the slowest
 * bootstrap call (`/theme`, ~4.4s) with headroom, so it never fails a legitimate
 * slow response — its job is to stop in-flight renders accumulating without
 * bound when the API hangs, not to enforce an SLA.
 */
const SSR_TIMEOUT_MS = 8_000;

/**
 * How long a cached SSR read lives when no revalidation reaches it (seconds). Every merchant write flushes its tags (the API's
 * StorefrontCacheRevalidator, delivered to every storefront process by push and by the flush feed), so these are safety nets.
 */
export const STORE_READ_TTL_SECONDS = {
  /** Product lists, collection product lists and product pages: price and stock live here, so the net under a lost flush is the shortest. */
  products: 3_600,
  /** `/bootstrap`: a few of its sources move without a write (the follower count, a theme registry sync), so it is held to an hour. */
  bootstrap: 3_600,
  /** Everything else (profile, pages, posts, policies, galleries, collections, metafields, metaobjects): changes only by a write. */
  content: 86_400,
} as const;

/** How far a TTL is spread around its base (±15%), per entry. */
const TTL_JITTER = 0.15;

/**
 * `base` seconds spread ±15% by a stable hash of the entry (`key`: the store and the read): the same read always gets the same TTL,
 * different reads different ones, so a cache filled at once (a deploy's cold start) never expires at once. A lockstep refill after
 * a deploy showed as a second p95 spike one TTL later (capacity rig, 3/12).
 */
export function jitteredTtl(base: number, key: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 0x01000193) >>> 0;
  // Final avalanche (murmur3 fmix32): keys that differ in one character land far apart.
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35) >>> 0;
  hash = (hash ^ (hash >>> 16)) >>> 0;
  return Math.max(1, Math.round(base * (1 - TTL_JITTER + (2 * TTL_JITTER * hash) / 0x1_0000_0000)));
}

/**
 * Which SSR reads may be cached, for how long, and under which tags.
 *
 * ALLOWLIST BY DESIGN — anything unmatched returns null and always hits the
 * origin. Never add cart, checkout, fulfillment, follow-status, reviews or
 * questions here: they are per-visitor or must be live, and the data cache is
 * shared across every visitor of a store.
 *
 * Tags are per vendor so one store's edit never flushes another's. The TTL is a
 * safety net, not the primary mechanism — `POST /api/revalidate?tag=…` from the
 * API is what makes an edit show up immediately.
 */
function resolveCachePolicy(vendorSlug: string, path: string, query?: RequestOptions['query']): RequestCachePolicy | null {
  const vendor = `v:${vendorSlug}`;
  const { products, content } = STORE_READ_TTL_SECONDS;
  const entry = `${vendorSlug}${path}`;
  const policy = (revalidate: number, suffix: string, extra?: string): RequestCachePolicy => ({
    revalidate: jitteredTtl(revalidate, entry),
    tags: extra ? [vendor, `${vendor}:${suffix}`, `${vendor}:${extra}`] : [vendor, `${vendor}:${suffix}`],
  });

  // `/config` is deliberately NOT here: nothing fetches it server-side today, and
  // its response varies by platform, so allowlisting it
  // would let a future SSR caller that omits `platform` collapse two platforms
  // onto one cached entry.
  if (path === '/info') return policy(content, 'profile');
  // Combines /theme + /menus + /pages-chrome into one API round trip. Tagged
  // with all three resource suffixes so a merchant edit to any one of them busts
  // this entry.
  if (path === '/bootstrap') return { revalidate: jitteredTtl(STORE_READ_TTL_SECONDS.bootstrap, entry), tags: [vendor, `${vendor}:theme`, `${vendor}:menus`, `${vendor}:pages`] };
  if (path === '/blog-categories') return policy(content, 'posts');
  if (/^\/pages(\/[^/]+)?$/.test(path)) return policy(content, 'pages');
  if (/^\/posts(\/[^/]+)?$/.test(path)) return policy(content, 'posts');
  if (/^\/policies(\/[^/]+)?$/.test(path)) return policy(content, 'policies');
  if (/^\/galleries(\/[^/]+)?$/.test(path)) return policy(content, 'galleries');
  // A collection's (or category's) PRODUCT list also carries `products`: every product write flushes `products`, and a product
  // published, repriced, sold out or renamed changes the collection pages it sits on too.
  if (/^\/categories$/.test(path)) return policy(content, 'categories');
  if (/^\/categories\/[^/]+\/products$/.test(path)) return policy(products, 'categories', 'products');
  if (/^\/collections$/.test(path)) return policy(content, 'collections');
  if (/^\/collections\/[^/]+\/products$/.test(path)) return policy(products, 'collections', 'products');

  // Shorter, because price and stock live here: a stale card that a shopper then
  // cannot buy at the shown price is a trust problem, even though the API
  // recomputes both at order time (and every price or stock write flushes it).
  if (path === '/products') return policy(products, 'products');

  const product = /^\/products\/([^/]+)(?:\/related)?$/.exec(path);
  if (product) return policy(products, 'products', `product:${product[1]}`);

  // Metafield definitions (the labels/types the core-owned custom-field
  // sections render values under), one owner type per read (`owner_type`,
  // product when absent — its tags stay exactly as before). Merchant-edited,
  // shared across visitors — cached like pages, busted by revalidation. A read
  // that names its owner type also carries a per-owner tag, so entries for
  // different owners are never one cache entry; the plain `metafields` tag
  // still clears them all.
  if (path === '/metafield-definitions') {
    const owner = String(query?.owner_type ?? '');
    return /^[a-z_]+$/.test(owner) ? policy(content, 'metafields', `metafields:${owner}`) : policy(content, 'metafields');
  }

  // Metaobject definitions (storefront-visible types + their field labels)
  // and entry lists/detail reads for the `metaobjects` block and its entry
  // pages. Merchant-edited, shared across visitors — same tag for both so
  // a definition edit (e.g. has_pages) and an entry write both bust the
  // same cache entries.
  if (path === '/metaobject-definitions') return policy(content, 'metaobjects');
  if (/^\/metaobjects(\/.+)?$/.test(path)) return policy(content, 'metaobjects');

  return null;
}

/**
 * True when this render is the merchant editor's preview iframe, which loads the
 * storefront with `?preview=true&id=<vendorId>`. Set by the host's request proxy, the
 * only place that sees query params before the fetch layer runs.
 *
 * A preview render MUST bypass the cache outright rather than rely on the API's
 * invalidation call. Invalidation is a distributed handshake — it needs two env vars
 * to match across two services and a live HTTP round trip — and when any part of that
 * is wrong it fails SILENTLY, leaving a merchant staring at an unchanged store for
 * the full TTL. The editor is the one surface where "eventually" is not acceptable,
 * and it already knows it is the editor, so it should not have to ask anyone.
 *
 * The API still flushes tags on save; that is what keeps the PUBLIC store fresh.
 * This just removes the editor's dependence on it.
 */
async function isPreviewRender(): Promise<boolean> {
  const h = await headers();

  return h.get('x-queek-preview') === '1';
}

/**
 * Validated locale of the incoming storefront request, or null for the
 * primary rendering. The proxy sets `x-queek-locale` for published
 * non-primary locales ONLY (absent on the primary); anything else is
 * ignored, mirroring the API's unknown-locale → source-text rule.
 *
 * THE single header-parsing site — every server fetcher resolves its locale
 * through here (directly or via `resolveRequestLocale`), never by reading
 * `next/headers` itself. Never throws: outside a request scope `headers()`
 * throws, which is treated as no locale (today's behaviour).
 */
export async function readRequestLocale(): Promise<string | null> {
  try {
    const h = await headers();
    return parseLocaleCode(h.get(LOCALE_CODE_HEADER));
  } catch {
    return null;
  }
}

/**
 * Effective locale for one server read: an explicit override wins when
 * valid, otherwise the incoming request's header decides. Invalid values in
 * either place are ignored (never an error).
 */
export async function resolveRequestLocale(explicit?: string | null): Promise<string | null> {
  return parseLocaleCode(explicit) ?? readRequestLocale();
}

/**
 * Adds the locale dimension to a resolved cache policy: every tag is
 * suffixed (`<tag>:locale:<code>`) so one locale's entries never share an
 * entry with another's, and the revalidate route's `<tag>:locale:<code>`
 * contract clears exactly that locale. No locale → the policy is returned
 * untouched (same reference, byte-identical tags).
 */
export function withLocaleCachePolicy(
  policy: RequestCachePolicy | null,
  locale: string | null | undefined,
): RequestCachePolicy | null {
  if (!policy || !parseLocaleCode(locale)) return policy;
  return { revalidate: policy.revalidate, tags: withLocaleTags(policy.tags, locale) };
}

/**
 * The market the shopper chose for this store (its cookie), for a server read.
 * Never throws: outside a request scope there is no cookie, which reads as the
 * store's own currency. `verify` (see {@link ServerStoreClientOptions}) lets the
 * host confirm the id against the store's market list; without it only the id's
 * shape is checked and the API answers in the store's currency for an id it does
 * not offer, so a stale cookie can never price anything wrongly.
 */
export async function readRequestMarket(vendorSlug: string, verify?: (marketId: number) => Promise<boolean>): Promise<number | null> {
  let marketId: number | null;
  try {
    marketId = readMarketFromCookieString((await cookies()).toString(), vendorSlug);
  } catch {
    return null;
  }

  if (marketId === null || !verify) return marketId;

  try {
    return (await verify(marketId)) ? marketId : null;
  } catch {
    return null;
  }
}

/**
 * The S8-B headers for one server-side API call (see `./storefront-proxy-auth`).
 *
 * `cached: true` — the read goes through Next's data cache (`next.revalidate`): the secret only, never the
 * shopper (the cache key includes request headers). `cached: false` — a `no-store` call: the secret plus the
 * incoming request's `cf-connecting-ip` when it has one. No secret configured: `{}`.
 *
 * Reads `headers()` on the uncached path, so call it OUTSIDE a Next cache scope, like `getRequestOrigin`. Outside
 * a request (build, tests) it quietly sends the secret alone.
 */
export async function getStorefrontApiHeaders(options: { cached: boolean }): Promise<Record<string, string>> {
  if (options.cached) return storefrontProxyHeaders();
  if (!readProxySecret()) return {};

  let shopperIp: string | null = null;
  try {
    shopperIp = (await headers()).get('cf-connecting-ip');
  } catch {
    shopperIp = null;
  }

  return storefrontProxyHeaders({ shopperIp });
}

/** Options of {@link createServerStoreClient}. */
export interface ServerStoreClientOptions {
  /**
   * Decides, per request, whether the shopper's market cookie names a market the store really offers. A host that
   * reads the store's market list passes it, so the server prices in a market only when the page and the browser
   * will: a cookie the host cannot confirm (an unpublished market, a failed list read) reads as the store currency.
   * Omitted: the cookie's shape is all that is checked and the API answers in the store currency for an unknown id.
   */
  verifyMarket?: (marketId: number) => Promise<boolean>;
}

export function createServerStoreClient(vendorSlug: string, origin?: string, options: ServerStoreClientOptions = {}): {
  get: <T>(path: string, query?: RequestOptions['query'], locale?: string) => Promise<T>;
  post: <T>(path: string, body?: unknown) => Promise<T>;
} {
  const buildHeaders = (): Record<string, string> => {
    const out: Record<string, string> = {
      'X-Platform': getActivePlatform(),
      'X-Vendor-Slug': vendorSlug,
    };
    if (origin) out.Origin = origin;
    return out;
  };

  return {
    // `locale` is an explicit override; when omitted the incoming request's
    // `x-queek-locale` header decides. Either way an absent/invalid locale
    // leaves the query and the tags exactly as today (translated reads are
    // strictly additive: `locale=<code>` on the URL plus a `:locale:<code>`
    // suffix on every cache tag).
    get: async <T>(path: string, query?: RequestOptions['query'], locale?: string) => {
      const code = await resolveRequestLocale(locale);
      // A shopper in a market gets prices in its currency: `?market=<id>` on the priced reads, and those reads
      // leave the shared data cache. The cache is shared by every visitor, its key is the URL, and a rate moves
      // without any revalidation tag, so a market price is never stored there. No market: today's request.
      const marketId = isMarketPricedPath(path) ? await readRequestMarket(vendorSlug, options.verifyMarket) : null;
      const cachePolicy =
        marketId !== null || (await isPreviewRender())
          ? null
          : withLocaleCachePolicy(resolveCachePolicy(vendorSlug, path, query), code);
      return request<T>(
        API_BASE_URL,
        `/client/store${path}`,
        {
          query: withMarketQuery(withLocaleQuery(query, code), marketId),
          timeoutMs: SSR_TIMEOUT_MS,
          cachePolicy,
        },
        // A cached read carries only the secret; an uncached one also names the shopper.
        { ...buildHeaders(), ...(await getStorefrontApiHeaders({ cached: !!cachePolicy })) },
      );
    },
    post: async <T>(path: string, body?: unknown) =>
      request<T>(API_BASE_URL, `/client/store${path}`, {
        method: 'POST',
        body: body ? JSON.stringify(body) : undefined,
        timeoutMs: SSR_TIMEOUT_MS,
        cachePolicy: null,
      }, { ...buildHeaders(), ...(await getStorefrontApiHeaders({ cached: false })) }),
  };
}
