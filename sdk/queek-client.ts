'use client';

import { createQueekClient, type QueekClientInstance, type StorageAdapter } from '@usequeek/client-sdk';
import { triggerReauth } from './error-handler';
import { isLockedPagesMode, needsHardNavigation, setLockedNavigation } from './locked-navigation';
import { getActivePlatform } from './platform';
import { getBrowserMarketId, isMarketPricedPath, withMarketPath } from '../utils/market';

// This file is 'use client' — every export here only ever runs in the browser.
// ALWAYS same-origin-relative, on purpose: the host app's `next.config` rewrite
// already proxies /api/v1/client/:path* to the real API server-side, so the
// browser never needs (or should have) the API's actual host. Reading
// NEXT_PUBLIC_QUEEK_API_URL here would let a misconfigured env var (e.g. the
// same absolute value used for the SERVER-side QUEEK_API_URL) leak
// api.usequeek.com straight into every client-side request, visible in the
// browser Network tab for autocomplete/resolve/fees/couriers/
// addresses. No such var read = structurally impossible to leak it from here.
export const API_BASE_URL = '/api/v1';
export const QUEEK_AUTH_URL = process.env.NEXT_PUBLIC_QUEEK_AUTH_URL ?? 'https://auth.usequeek.com';

const ACCESS_KEY = 'queek_client_access_token';
const REFRESH_KEY = 'queek_client_refresh_token';

// SSR-safe localStorage adapter — tokens survive page refresh
const localStorageAdapter: StorageAdapter = {
  getItem: (key) => (typeof window !== 'undefined' ? localStorage.getItem(key) : null),
  setItem: (key, value) => { if (typeof window !== 'undefined') localStorage.setItem(key, value); },
  removeItem: (key) => { if (typeof window !== 'undefined') localStorage.removeItem(key); },
};

/**
 * A locked-pages store (G7): the shopper's session lives in HttpOnly cookies the storefront server alone reads. A locked page
 * holds a short access token in THIS memory only (never storage, a URL or a channel), fetched from the server's
 * `/auth/session/token`; a themed page holds none (guest). The refresh token never exists in the browser.
 */
export interface LockedPagesPaths {
  /** The store's sign-in page, with its base path (`/auth/login`, `/fr/auth/login`). */
  signIn: string;
  /** The store's sign-out page (`/account/logout`). */
  logout: string;
  /** The session handlers' base (`/auth/session`). */
  session: string;
  /**
   * The store's action pages' base (`/account/actions`, `/fr/account/actions`): a themed page holds no token, so a shopper action
   * started there (follow the store, ask a question) is confirmed on its own locked page. Absent: `/account/actions`.
   */
  actions?: string;
}

let lockedPaths: LockedPagesPaths | null = null;
let memoryAccessToken: string | null = null;

const memoryAdapter: StorageAdapter = {
  getItem: (key) => (key === ACCESS_KEY ? memoryAccessToken : null),
  setItem: () => {},
  removeItem: (key) => { if (key === ACCESS_KEY) memoryAccessToken = null; },
};

function tokenStorage(): StorageAdapter {
  return lockedPaths ? memoryAdapter : localStorageAdapter;
}

/**
 * Switch this tab to a locked-pages store's model. Idempotent; the host calls it on every page of such a store. Once the store's
 * adoption window is closed (`adoptionOpen: false`) an old browser session can no longer be adopted, so the token keys an older
 * kit stored are removed here, on any page: nothing a theme could read stays behind.
 */
export function enterLockedPagesMode(paths: LockedPagesPaths, options: { adoptionOpen?: boolean; pageLocked?: boolean; isLockedPath?: (href: string) => boolean } = {}): void {
  setLockedNavigation({ pageLocked: options.pageLocked, isLockedPath: options.isLockedPath });
  if (options.adoptionOpen === false && typeof window !== 'undefined') {
    try {
      localStorage.removeItem(ACCESS_KEY);
      localStorage.removeItem(REFRESH_KEY);
    } catch {
      // Storage blocked: nothing was kept there either.
    }
  }
  if (lockedPaths && lockedPaths.signIn === paths.signIn && lockedPaths.logout === paths.logout && lockedPaths.session === paths.session && lockedPaths.actions === paths.actions) return;
  lockedPaths = { ...paths };
  resetClientCache();
}

/** The locked-pages paths when this tab is on such a store, else null. */
export function lockedPagesPaths(): LockedPagesPaths | null {
  return lockedPaths;
}

export { isLockedPagesMode, needsHardNavigation };

/** The locked page's access token (memory only); null signs the client out of the session. */
export function setMemoryAccessToken(token: string | null): void {
  memoryAccessToken = token;
  resetClientCache();
}

/** Where a locked-pages store sends a shopper to sign in, coming back to `returnTo` (default: this page). */
export function lockedSignInHref(mode: 'login' | 'signup' = 'login', returnTo?: string): string {
  const base = lockedPaths?.signIn ?? '/auth/login';
  const page = mode === 'signup' ? base.replace(/\/login$/, '/signup') : base;
  const back = returnTo ?? (typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : '/');

  return `${page}?return_to=${encodeURIComponent(back)}`;
}

/**
 * Whether this page can act as the signed-in shopper: always on a store without locked pages; on a locked-pages store only a locked
 * page that booted its token. A themed page of such a store holds none, so a call needing the shopper must not go out from it (it
 * would answer 401); the action goes to its locked page instead (`lockedActionHref`).
 */
export function canActAsShopper(): boolean {
  return lockedPaths === null || memoryAccessToken !== null;
}

/**
 * The locked page that confirms a shopper action started on a themed page (`follow`, `question`), with its own values and the way
 * back (`return_to`, default: this page). The proxy sends a shopper without a session to sign in first and back to it.
 */
export function lockedActionHref(action: 'follow' | 'question', params: Record<string, string> = {}, returnTo?: string): string {
  const base = lockedPaths?.actions ?? '/account/actions';
  const back = returnTo ?? (typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : '/');
  const query = new URLSearchParams({ ...params, return_to: back });

  return `${base}/${action}?${query.toString()}`;
}

let tokenRenewer: (() => Promise<boolean>) | null = null;
let renewing: Promise<boolean> | null = null;

/**
 * The locked page's way to get a fresh token from the server (its session boot registers it). A 401 on a locked page calls it ONCE
 * before giving up on the session: the token may have expired between renewals (a sleeping laptop, a slow tab).
 */
export function setLockedTokenRenewer(renew: (() => Promise<boolean>) | null): void {
  tokenRenewer = renew;
}

/** Renew the locked page's token once (concurrent callers share one attempt). False when there is no renewer or it failed. */
export function renewLockedToken(): Promise<boolean> {
  if (!tokenRenewer) return Promise.resolve(false);
  if (!renewing) {
    renewing = tokenRenewer().catch(() => false).finally(() => { renewing = null; });
  }

  return renewing;
}

/** The form token a locked page rendered for its calls to the session handlers (`<script type="application/json" id="qk-page">`). */
export function lockedFormToken(): string {
  if (typeof document === 'undefined') return '';
  try {
    const parsed = JSON.parse(document.getElementById('qk-page')?.textContent ?? '{}') as { form_token?: unknown };
    return typeof parsed.form_token === 'string' ? parsed.form_token : '';
  } catch {
    return '';
  }
}

/** One POST to the store's session handler `<action>` with the page's form token. Never throws; `status` 0 = no answer. */
export async function postLockedSession(action: string, body: Record<string, unknown> = {}): Promise<{ status: number; body: Record<string, unknown> }> {
  const base = lockedPaths?.session ?? '/auth/session';
  try {
    const response = await fetch(`${base}/${action}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ ...body, form_token: lockedFormToken() }),
    });
    const parsed = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    return { status: response.status, body: parsed ?? {} };
  } catch {
    return { status: 0, body: {} };
  }
}

/**
 * The SDK's HTTP layer hardcodes `X-Platform: storefront` (auth.js) and writes
 * it AFTER any per-request headers, so neither `config.platform` nor a request
 * override can change it. We intercept via `config.fetch` and rewrite the header
 * to the active platform at request time — so `/qr` requests (config, fees,
 * product detail, order submit, auth) are correctly stamped `instore_qr` while
 * the rest of the site stays `storefront`. Reads the holder per request, so a
 * single cached client serves both platforms.
 */
const platformFetch: typeof fetch = (rawInput, init) => {
  const input = withActiveMarket(rawInput);
  if (init?.headers) {
    const headers = new Headers(init.headers);
    headers.set('X-Platform', getActivePlatform());
    return fetch(input, { ...init, headers }).then(captureRequestId);
  }
  return fetch(input, init).then(captureRequestId);
};

/**
 * The shopper's market rides every priced store call as `?market=<id>` (reads,
 * cart writes, the quote and the order): the one place the SDK-backed client
 * learns it, so no caller can forget it. No market chosen: the URL is untouched.
 * The SDK always hands `fetch` a string URL; anything else passes through.
 */
function withActiveMarket(input: RequestInfo | URL): RequestInfo | URL {
  const marketId = getBrowserMarketId();
  if (marketId === null || typeof input !== 'string' || !input.includes('/client/store/') || !isMarketPricedPath(input)) {
    return input;
  }
  return withMarketPath(input, marketId);
}

/**
 * Every API response carries a request id. The SDK's `request()` returns only
 * the parsed body, so this wrapper — the one place every SDK call's raw Response
 * passes through — is where it can be read at all. Kept as the last-seen value:
 * the only consumer is the checkout failure log, which is exactly the report a
 * customer support ticket needs to be traceable to an API request.
 */
const REQUEST_ID_HEADERS = ['x-request-id', 'x-correlation-id', 'request-id'];

let lastRequestId: string | null = null;

function captureRequestId(response: Response): Response {
  for (const name of REQUEST_ID_HEADERS) {
    const value = response.headers.get(name);
    if (value) {
      lastRequestId = value;
      break;
    }
  }

  return response;
}

/** The API request id of the most recent SDK call, when it sent one. */
export function getLastRequestId(): string | null {
  return lastRequestId;
}

let cachedClient: QueekClientInstance | null = null;
let cachedSlug: string | null = null;
let cachedTokens: string | null = null;

/** The stored token pair, as one comparable value. */
function storedTokens(): string {
  const storage = tokenStorage();
  return `${lockedPaths ? 'locked' : 'stored'}\n${storage.getItem(ACCESS_KEY) ?? ''}\n${storage.getItem(REFRESH_KEY) ?? ''}`;
}

function resetClientCache(): void {
  cachedClient = null;
  cachedSlug = null;
  cachedTokens = null;
}

/**
 * The Queek customer SDK client for this store, created once and reused.
 * Browser only: it keeps the customer's tokens in `localStorage` and sends
 * every request to the same-origin `/api/v1`. A 401 signs the customer out and
 * opens the sign-in modal (see `triggerReauth`).
 *
 * The SDK reads the tokens once, when the client is created, so the cached
 * client is rebuilt whenever the stored pair changed under it. Another tab
 * signing in writes the tokens here too, and the user store syncs across tabs:
 * a client still holding no token would send a signed-in shopper's request
 * bare, its 401 would sign them out, and that sign-out would sync back to the
 * tab they had just signed in on.
 *
 * @example
 * const client = getQueekClient(vendor.slug);
 * const orders = await client.get('/client/store/orders');
 */
export function getQueekClient(vendorSlug?: string): QueekClientInstance {
  const slug = vendorSlug ?? null;
  const tokens = storedTokens();

  if (cachedClient && cachedSlug === slug && cachedTokens === tokens) {
    return cachedClient;
  }

  cachedClient = createQueekClient({
    baseUrl: API_BASE_URL,
    fetch: platformFetch,
    ...(slug ? { vendorSlug: slug } : {}),
    accessTokenStorage: tokenStorage(),
    refreshTokenStorage: tokenStorage(),
    accessTokenStorageKey: ACCESS_KEY,
    refreshTokenStorageKey: REFRESH_KEY,
    onUnauthenticated: ({ path }) => {
      triggerReauth(path);
    },
  });
  cachedSlug = slug;
  cachedTokens = tokens;

  return cachedClient;
}

/** The customer's current access token, or null when signed out or on the server. For one-off requests outside the SDK; never log it. */
export function getAccessToken(): string | null {
  if (lockedPaths) return memoryAccessToken;
  return typeof window !== 'undefined' ? localStorage.getItem(ACCESS_KEY) : null;
}

/**
 * Headers for a raw `fetch` to the API outside the SDK. Needed only for verbs
 * the SDK does not expose (it has GET/POST/PUT/DELETE — no PATCH). Mirrors the
 * headers the SDK sends so the request is authenticated + scoped identically.
 */
export function clientAuthHeaders(vendorSlug?: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    'X-Platform': getActivePlatform(),
  };
  const token = getAccessToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (vendorSlug) headers['X-Vendor-Slug'] = vendorSlug;
  return headers;
}

/** Persist tokens from external auth flows (Google OAuth, email-password) and reset the SDK cache. */
export function setAuthTokens(accessToken: string, refreshToken: string): void {
  // A locked-pages store never keeps a token in storage: its sessions are sealed by the server.
  if (typeof window === 'undefined' || lockedPaths) return;
  localStorage.setItem(ACCESS_KEY, accessToken);
  localStorage.setItem(REFRESH_KEY, refreshToken);
  // Reset cache so the next getQueekClient() reads the new tokens from localStorage.
  resetClientCache();
}
