// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A locked-pages store (G7): the shopper's session is the store server's, in HttpOnly cookies. The kit holds the locked page's
 * access token in memory only (never storage), signs in and out by navigating to the store's own pages, keeps exactly the
 * server-rendered shopper values in its user store (nothing read from or written to storage), and sends the sign-in steps to the
 * store's session handler with the page's form token.
 */

const { assign } = vi.hoisted(() => ({ assign: vi.fn() }));
vi.mock('../utils/navigate', () => ({ navigateTo: assign }));

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  document.body.innerHTML = '<script type="application/json" id="qk-page">{"form_token":"ft-1","kind":"signin"}</script>';
  window.history.replaceState(null, '', '/fr/account?tab=orders');
});
afterEach(() => {
  vi.unstubAllGlobals();
  assign.mockReset();
});

const PATHS = { signIn: '/fr/auth/login', logout: '/fr/account/logout', session: '/fr/auth/session' };

describe('the token lives in memory only', () => {
  it('never reads or writes storage once the store is locked', async () => {
    localStorage.setItem('queek_client_access_token', 'legacy-access');
    const client = await import('../sdk/queek-client');
    expect(client.getAccessToken()).toBe('legacy-access');

    client.enterLockedPagesMode(PATHS);
    expect(client.isLockedPagesMode()).toBe(true);
    expect(client.getAccessToken()).toBeNull();

    client.setMemoryAccessToken('mem-1');
    expect(client.getAccessToken()).toBe('mem-1');
    expect(client.clientAuthHeaders('acme').Authorization).toBe('Bearer mem-1');

    client.setAuthTokens('a', 'r');
    expect(localStorage.getItem('queek_client_access_token')).toBe('legacy-access');
    expect(localStorage.getItem('queek_client_refresh_token')).toBeNull();
    expect(client.getAccessToken()).toBe('mem-1');

    client.setMemoryAccessToken(null);
    expect(client.getAccessToken()).toBeNull();
  });

  it('sends the cached SDK client its memory token', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ data: { user: { id: 'u1' } } }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    const client = await import('../sdk/queek-client');
    client.enterLockedPagesMode(PATHS);
    client.setMemoryAccessToken('mem-2');
    await client.getQueekClient('acme').get('/client/auth/me');
    const headers = new Headers((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].headers);
    expect(headers.get('Authorization')).toBe('Bearer mem-2');
  });
});

describe('signing in and out are navigations', () => {
  it('open() goes to the store sign-in page with this page as return_to; signup too', async () => {
    const client = await import('../sdk/queek-client');
    const { useAuthModalStore } = await import('../stores/auth-modal-store');
    client.enterLockedPagesMode(PATHS);
    useAuthModalStore.getState().open();
    expect(assign).toHaveBeenLastCalledWith('/fr/auth/login?return_to=%2Ffr%2Faccount%3Ftab%3Dorders');
    useAuthModalStore.getState().open('signup');
    expect(assign).toHaveBeenLastCalledWith('/fr/auth/signup?return_to=%2Ffr%2Faccount%3Ftab%3Dorders');
    expect(useAuthModalStore.getState().isOpen).toBe(false);
  });

  it('a lost session (401) navigates to sign in, never a modal; the memory token is dropped', async () => {
    const client = await import('../sdk/queek-client');
    const { triggerReauth } = await import('../sdk/error-handler');
    const { useAuthModalStore } = await import('../stores/auth-modal-store');
    client.enterLockedPagesMode(PATHS);
    client.setMemoryAccessToken('mem-3');
    triggerReauth('/client/store/orders');
    expect(assign).toHaveBeenCalledWith('/fr/auth/login?return_to=%2Ffr%2Faccount%3Ftab%3Dorders');
    expect(client.getAccessToken()).toBeNull();
    expect(useAuthModalStore.getState().isOpen).toBe(false);
  });

  it('an unlocked store keeps the modal', async () => {
    const { useAuthModalStore } = await import('../stores/auth-modal-store');
    useAuthModalStore.getState().open();
    expect(useAuthModalStore.getState().isOpen).toBe(true);
    expect(assign).not.toHaveBeenCalled();
  });
});

describe('the user store on a locked-pages store', () => {
  it('holds exactly the server-rendered values and never touches storage', async () => {
    localStorage.setItem('queek-storefront-user', JSON.stringify({ state: { user: { id: 'u1', email: 'old@x.com' }, isAuthenticated: true }, version: 0 }));
    const { useUserStore, seedLockedShopper } = await import('../stores/user-store');
    seedLockedShopper({ firstName: 'Ada', name: 'Ada Obi', avatar: 'https://media.usequeek.com/a.png' });
    const state = useUserStore.getState();
    expect(state.isAuthenticated).toBe(true);
    expect(state.user).toMatchObject({ first_name: 'Ada', name: 'Ada Obi', avatar: 'https://media.usequeek.com/a.png', email: null, phone: '' });
    state.setUser({ id: 'u9', name: 'X', first_name: 'X', last_name: '', email: 'x@x.com', phone: '1', avatar: null });
    expect(localStorage.getItem('queek-storefront-user')).toContain('old@x.com');
    seedLockedShopper(null);
    expect(useUserStore.getState().isAuthenticated).toBe(false);
  });
});

describe('postLockedSession', () => {
  it("posts to the store's session handler with the page's form token, same-origin", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const client = await import('../sdk/queek-client');
    client.enterLockedPagesMode(PATHS);
    const result = await client.postLockedSession('email-login', { payload: { email: 'a@b.c' } });
    expect(result).toEqual({ status: 200, body: { ok: true } });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/fr/auth/session/email-login');
    expect(init.credentials).toBe('same-origin');
    expect(JSON.parse(String(init.body))).toEqual({ payload: { email: 'a@b.c' }, form_token: 'ft-1' });
  });

  it('never throws: no answer is status 0', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    const client = await import('../sdk/queek-client');
    expect(await client.postLockedSession('token')).toEqual({ status: 0, body: {} });
  });
});
