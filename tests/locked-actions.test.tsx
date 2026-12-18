// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * G7 S4/S6, a locked-pages store: a themed page holds no token, so a shopper action started there (follow the store, ask a
 * question) goes to its own locked page, and a 401 there never signs a known-signed-in shopper out (it would loop back). A locked
 * page whose token expired between renewals asks the server once for a fresh one before giving up on the session.
 */

const { assign } = vi.hoisted(() => ({ assign: vi.fn() }));
vi.mock('../utils/navigate', () => ({ navigateTo: assign }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PATHS = { signIn: '/fr/auth/login', logout: '/fr/account/logout', session: '/fr/auth/session', actions: '/fr/account/actions' };
const SHOPPER = { firstName: 'Ada', name: 'Ada Obi', avatar: null };

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  window.history.replaceState(null, '', '/fr/products/mug?ref=home');
});
afterEach(() => {
  vi.unstubAllGlobals();
  assign.mockReset();
});

describe('isLockedPage (re-review 3, SF-B)', () => {
  it('false before the mode is set, false on a themed page, true on a locked page', async () => {
    const nav = await import('../sdk/locked-navigation');
    expect(nav.isLockedPage()).toBe(false);
    nav.setLockedNavigation({ pageLocked: false });
    expect(nav.isLockedPage()).toBe(false);
    nav.setLockedNavigation({ pageLocked: true });
    expect(nav.isLockedPage()).toBe(true);
  });
});

describe('acting as the shopper', () => {
  it('always on a store without locked pages; on a locked-pages store only with the locked page\'s memory token', async () => {
    const client = await import('../sdk/queek-client');
    expect(client.canActAsShopper()).toBe(true);
    client.enterLockedPagesMode(PATHS);
    expect(client.canActAsShopper()).toBe(false);
    client.setMemoryAccessToken('mem-1');
    expect(client.canActAsShopper()).toBe(true);
  });

  it('the action page carries its values and the way back; the default base is /account/actions', async () => {
    const client = await import('../sdk/queek-client');
    expect(client.lockedActionHref('follow', { consent: '1' })).toBe('/account/actions/follow?consent=1&return_to=%2Ffr%2Fproducts%2Fmug%3Fref%3Dhome');
    client.enterLockedPagesMode(PATHS);
    expect(client.lockedActionHref('question', { product: 'mug' }, '/fr/products/mug')).toBe('/fr/account/actions/question?product=mug&return_to=%2Ffr%2Fproducts%2Fmug');
    expect(client.lockedActionHref('offer', { product: 'flat' }, '/products/flat')).toBe('/fr/account/actions/offer?product=flat&return_to=%2Fproducts%2Fflat');
    expect(client.lockedActionHref('enquire', { product: 'flat' }, '/products/flat')).toBe('/fr/account/actions/enquire?product=flat&return_to=%2Fproducts%2Fflat');
  });
});

describe('a 401 on a locked-pages store', () => {
  it('on a themed page with a signed-in shopper: nobody is signed out or sent anywhere', async () => {
    const client = await import('../sdk/queek-client');
    const { useUserStore, seedLockedShopper } = await import('../stores/user-store');
    const { triggerReauth } = await import('../sdk/error-handler');
    client.enterLockedPagesMode(PATHS, { pageLocked: false });
    seedLockedShopper(SHOPPER);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    triggerReauth('/client/store/follow/status');
    expect(assign).not.toHaveBeenCalled();
    expect(useUserStore.getState().user?.first_name).toBe('Ada');
  });

  it('on a themed page with a guest: sign in, as before', async () => {
    const client = await import('../sdk/queek-client');
    const { triggerReauth } = await import('../sdk/error-handler');
    client.enterLockedPagesMode(PATHS, { pageLocked: false });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    triggerReauth('/client/store/follow');
    expect(assign).toHaveBeenCalledWith('/fr/auth/login?return_to=%2Ffr%2Fproducts%2Fmug%3Fref%3Dhome');
  });

  it('on a locked page: one renewal first (shared by concurrent 401s); signed out only when it fails', async () => {
    const client = await import('../sdk/queek-client');
    const { triggerReauth } = await import('../sdk/error-handler');
    client.enterLockedPagesMode(PATHS, { pageLocked: true });
    client.setMemoryAccessToken('mem-old');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const renew = vi.fn(async () => { client.setMemoryAccessToken('mem-new'); return true; });
    client.setLockedTokenRenewer(renew);
    triggerReauth('/client/store/orders');
    triggerReauth('/client/store/cart');
    await new Promise((r) => setTimeout(r, 0));
    expect(renew).toHaveBeenCalledTimes(1);
    expect(assign).not.toHaveBeenCalled();
    expect(client.getAccessToken()).toBe('mem-new');

    client.setLockedTokenRenewer(async () => false);
    triggerReauth('/client/store/orders');
    await new Promise((r) => setTimeout(r, 0));
    expect(assign).toHaveBeenCalledWith('/fr/auth/login?return_to=%2Ffr%2Fproducts%2Fmug%3Fref%3Dhome');
    expect(client.getAccessToken()).toBeNull();
  });
});

describe('shopper actions on a themed page of a locked-pages store', () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  async function storefront(node: React.ReactElement): Promise<void> {
    const { StorefrontProvider } = await import('../provider');
    await act(async () => {
      root.render(
        <StorefrontProvider vendor={{ id: 'v1', slug: 'acme', name: 'Acme' } as never} config={{ apps: { follow_card: { enabled: true, display: 'floating' } } } as never} menus={[]}>
          {node}
        </StorefrontProvider>,
      );
    });
  }

  it('Follow goes to the follow page, never carrying the consent choice in the address (no status read, no follow call)', async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const client = await import('../sdk/queek-client');
    const { seedLockedShopper } = await import('../stores/user-store');
    client.enterLockedPagesMode(PATHS, { pageLocked: false });
    seedLockedShopper(SHOPPER);
    const { FollowCard } = await import('../apps/follow-card');
    await storefront(<FollowCard />);
    await act(async () => { (host.querySelector('.core-follow-card__checkbox') as HTMLInputElement).click(); });
    await act(async () => { (host.querySelector('.core-follow-card__btn') as HTMLButtonElement).click(); });
    expect(assign).toHaveBeenCalledWith('/fr/account/actions/follow?return_to=%2Ffr%2Fproducts%2Fmug%3Fref%3Dhome');
    expect(fetchMock.mock.calls.filter((c) => String(c[0]).includes('/follow'))).toEqual([]);
  });

  it('Ask a question goes to the question page for this product', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ data: { questions: [] } }), { status: 200 })));
    const client = await import('../sdk/queek-client');
    client.enterLockedPagesMode(PATHS, { pageLocked: false });
    const { CoreProductQaBlock } = await import('../shared-blocks/product-qa');
    const qa = { product_slug: 'mug', title: 'Questions' } as unknown as Parameters<typeof CoreProductQaBlock>[0];
    await storefront(<CoreProductQaBlock {...qa} />);
    await act(async () => { (host.querySelector('.core-block-product-qa__ask-btn') as HTMLButtonElement).click(); });
    expect(assign).toHaveBeenCalledWith('/fr/account/actions/question?product=mug&return_to=%2Ffr%2Fproducts%2Fmug%3Fref%3Dhome');
  });
});
