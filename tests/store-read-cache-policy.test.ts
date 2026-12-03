import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * The shared data cache's policy for the server store reads (`resolveCachePolicy`): which reads are cached, for how long, under
 * which tags. Every merchant write flushes tags, so the tags decide what a write refreshes; the TTLs are only the safety net.
 */

vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ toString: () => '' }),
}));

afterEach(() => vi.unstubAllGlobals());

type Captured = { next?: { revalidate: number; tags: string[] }; cache?: string };

async function policyOf(path: string): Promise<Captured> {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => ({ ok: true, json: async () => ({ data: {} }) }));
  vi.stubGlobal('fetch', fetchMock);
  const { createServerStoreClient } = await import('../sdk/server-store-client');
  await createServerStoreClient('acme', 'http://origin.test').get(path);
  const [[, init]] = fetchMock.mock.calls as unknown as Array<[string, Captured]>;
  return init;
}

describe('store read cache policy', () => {
  it('tags a collection or category PRODUCT list with `products` too, so every product write refreshes it', async () => {
    expect((await policyOf('/collections/summer/products')).next?.tags).toEqual(['v:acme', 'v:acme:collections', 'v:acme:products']);
    expect((await policyOf('/categories/shoes/products')).next?.tags).toEqual(['v:acme', 'v:acme:categories', 'v:acme:products']);
  });

  it('keeps the collection and category lists under their own tag only', async () => {
    expect((await policyOf('/collections')).next?.tags).toEqual(['v:acme', 'v:acme:collections']);
    expect((await policyOf('/categories')).next?.tags).toEqual(['v:acme', 'v:acme:categories']);
  });

  it('never caches a collection detail read outside the allowlist', async () => {
    expect((await policyOf('/collections/summer')).next).toBeUndefined();
  });

  it('tags a product page with the store products tag and its own', async () => {
    expect((await policyOf('/products/oak-chair')).next?.tags).toEqual(['v:acme', 'v:acme:products', 'v:acme:product:oak-chair']);
  });

  it('holds price-bearing reads about an hour and content about a day: a flush, not the TTL, is what refreshes them', async () => {
    const { STORE_READ_TTL_SECONDS } = await import('../sdk/server-store-client');
    expect(STORE_READ_TTL_SECONDS).toEqual({ products: 3_600, bootstrap: 3_600, content: 86_400 });
    const near = (value: number | undefined, base: number) => value !== undefined && value >= base * 0.85 && value <= base * 1.15;
    expect(near((await policyOf('/collections/summer/products')).next?.revalidate, 3_600)).toBe(true);
    expect(near((await policyOf('/products/oak-chair')).next?.revalidate, 3_600)).toBe(true);
    expect(near((await policyOf('/collections')).next?.revalidate, 86_400)).toBe(true);
  });

  it('spreads each TTL ±15% by entry, the same every time for one read, so a cold cache never expires in lockstep', async () => {
    const { jitteredTtl } = await import('../sdk/server-store-client');
    const ttls = Array.from({ length: 200 }, (_, i) => jitteredTtl(3_600, `acme/products/item-${i}`));
    expect(Math.min(...ttls)).toBeGreaterThanOrEqual(3_060);
    expect(Math.max(...ttls)).toBeLessThanOrEqual(4_140);
    expect(new Set(ttls).size).toBeGreaterThan(100);
    expect(jitteredTtl(3_600, 'acme/products')).toBe(jitteredTtl(3_600, 'acme/products'));
    expect((await policyOf('/products')).next?.revalidate).toBe((await policyOf('/products')).next?.revalidate);
  });

  it('reads every TTL from the one constant block, spread by entry', async () => {
    const { STORE_READ_TTL_SECONDS, jitteredTtl } = await import('../sdk/server-store-client');
    expect((await policyOf('/products')).next?.revalidate).toBe(jitteredTtl(STORE_READ_TTL_SECONDS.products, 'acme/products'));
    expect((await policyOf('/bootstrap')).next?.revalidate).toBe(jitteredTtl(STORE_READ_TTL_SECONDS.bootstrap, 'acme/bootstrap'));
    expect((await policyOf('/pages/about')).next?.revalidate).toBe(jitteredTtl(STORE_READ_TTL_SECONDS.content, 'acme/pages/about'));
    expect((await policyOf('/info')).next?.revalidate).toBe(jitteredTtl(STORE_READ_TTL_SECONDS.content, 'acme/info'));
  });
});
