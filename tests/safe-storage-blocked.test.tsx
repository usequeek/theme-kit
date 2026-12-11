// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Chrome with site data blocked (third-party cookies off, the store in an iframe, a privacy extension): merely READING
// `window.localStorage` / `window.sessionStorage` throws a SecurityError.

vi.mock('../stores/toast-store', () => ({ toast: () => {} }));
vi.mock('../apps/storefront-events', () => ({ trackStorefrontEvent: () => {} }));

import { clientAuthHeaders, getAccessToken, getQueekClient, setAuthTokens } from '../sdk/queek-client';
import { platformScopedKey, platformScopedStorage } from '../sdk/platform';
import { useCartStore } from '../stores/cart-store';
import { useUserStore } from '../stores/user-store';
import { ConsentRegimeProvider, useAnalyticsConsent } from '../apps/use-analytics-consent';
import { StorefrontProvider } from '../provider';
import { localStore, sessionStore } from '../utils/safe-storage';

const saved: Array<[string, PropertyDescriptor | undefined]> = [];

beforeEach(() => {
  for (const name of ['localStorage', 'sessionStorage'] as const) {
    saved.push([name, Object.getOwnPropertyDescriptor(globalThis, name)]);
    Object.defineProperty(globalThis, name, {
      configurable: true,
      get() {
        throw new DOMException(`Failed to read the '${name}' property from 'Window': Access is denied for this document.`, 'SecurityError');
      },
    });
  }
});
afterEach(() => {
  for (const [name, descriptor] of saved.splice(0)) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete (globalThis as Record<string, unknown>)[name];
  }
});

describe('with site storage blocked', () => {
  it('really throws on a bare read (the setup is faithful)', () => {
    expect(() => window.localStorage).toThrow(/Access is denied/);
    expect(() => globalThis.sessionStorage?.getItem('x')).toThrow(/Access is denied/);
  });

  it('the safe stores never throw and hold a value for the page view', () => {
    expect(localStore.get('k')).toBeNull();
    expect(localStore.set('k', 'v')).toBe(false);
    expect(localStore.get('k')).toBe('v');
    localStore.remove('k');
    expect(localStore.get('k')).toBeNull();
    expect(sessionStore.set('s', '1')).toBe(false);
    expect(sessionStore.get('s')).toBe('1');
    sessionStore.remove('s');
  });

  it('the customer token: set, read, sent on a request and a client are built, nothing throws', async () => {
    expect(getAccessToken()).toBeNull();
    expect(() => getQueekClient('shop')).not.toThrow();

    setAuthTokens('access-1', 'refresh-1');
    expect(getAccessToken()).toBe('access-1');
    expect(clientAuthHeaders('shop').Authorization).toBe('Bearer access-1');

    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ data: {} }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    try {
      await getQueekClient('shop').get('/client/store/follow/status');
      expect(new Headers((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].headers).get('Authorization')).toBe('Bearer access-1');
    } finally {
      vi.unstubAllGlobals();
    }
    useUserStore.getState().logout();
  });

  it('the platform-scoped storage (the persisted stores) is stable in memory', () => {
    const storage = platformScopedStorage();
    expect(storage.getItem('a')).toBeNull();
    expect(() => storage.setItem('a', '1')).not.toThrow();
    expect(storage.getItem('a')).toBe('1');
    storage.removeItem('a');
    expect(storage.getItem('a')).toBeNull();
    expect(platformScopedKey('a')).toBe('a');
  });

  it('the persisted stores accept writes: a signed-in user and an item in the cart', () => {
    expect(() => useUserStore.getState().setUser({ id: 'u1', name: 'Ada' } as never)).not.toThrow();
    expect(useUserStore.getState().isAuthenticated).toBe(true);
    expect(() =>
      useCartStore.getState().addItemWithAddons(
        { id: 'p1', shop_id: 's1', title: 'Mug', slug: 'mug', pricing: { sale_amount: 1000 }, media: { thumbnail: null, image: null }, variants: [], variants_count: 0 } as never,
        1,
        [],
        null,
      ),
    ).not.toThrow();
    expect(useCartStore.getState().items).toHaveLength(1);
    useCartStore.setState({ items: [] });
    useUserStore.getState().logout();
  });

  describe('components that read storage at mount', () => {
    let container: HTMLDivElement;
    let root: Root;
    let latest: ReturnType<typeof useAnalyticsConsent>;

    function Probe(): null {
      latest = useAnalyticsConsent('v1');
      return null;
    }
    function Store({ children }: { children: ReactNode }) {
      return (
        <ConsentRegimeProvider required>
          <StorefrontProvider vendor={{ id: 'v1', slug: 'v1', name: 'v1' } as never} config={{ apps: {} } as never} menus={[]}>
            {children}
          </StorefrontProvider>
        </ConsentRegimeProvider>
      );
    }

    beforeEach(() => {
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
    });
    afterEach(async () => {
      await act(async () => root.unmount());
      container.remove();
    });

    it('useAnalyticsConsent reads, decides and re-reads the answer', async () => {
      await act(async () => root.render(<Store><Probe /></Store>));
      expect(latest).toBeTruthy();
      await act(async () => latest.decide({ analytics: true }));
      expect(latest.decision).toBe(true);
    });
  });
});
