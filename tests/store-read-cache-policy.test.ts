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

  it('holds price-bearing reads an hour and content a day: a flush, not the TTL, is what refreshes them', async () => {
    const { STORE_READ_TTL_SECONDS } = await import('../sdk/server-store-client');
    expect(STORE_READ_TTL_SECONDS).toEqual({ products: 3_600, bootstrap: 3_600, content: 86_400 });
    expect((await policyOf('/collections/summer/products')).next?.revalidate).toBe(3_600);
    expect((await policyOf('/products/oak-chair')).next?.revalidate).toBe(3_600);
    expect((await policyOf('/collections')).next?.revalidate).toBe(86_400);
  });

  it('reads every TTL from the one constant block', async () => {
    const { STORE_READ_TTL_SECONDS } = await import('../sdk/server-store-client');
    expect((await policyOf('/products')).next?.revalidate).toBe(STORE_READ_TTL_SECONDS.products);
    expect((await policyOf('/bootstrap')).next?.revalidate).toBe(STORE_READ_TTL_SECONDS.bootstrap);
    expect((await policyOf('/pages/about')).next?.revalidate).toBe(STORE_READ_TTL_SECONDS.content);
    expect((await policyOf('/info')).next?.revalidate).toBe(STORE_READ_TTL_SECONDS.content);
  });
});
