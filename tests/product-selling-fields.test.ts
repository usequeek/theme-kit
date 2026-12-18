import { describe, expect, it } from 'vitest';
import { normalizeProduct } from '../utils/product-normalizer';

const base = { id: 'p1', p_id: 7, title: 'Two-bed flat', slug: 'two-bed-flat', price: 100000, currency: 'NGN' };

describe('normalizeProduct selling fields', () => {
  it('carries purchase_mode, negotiable, accepts_offers and price_per from the backend payload', () => {
    const product = normalizeProduct({ ...base, purchase_mode: 'enquire', negotiable: true, accepts_offers: true, price_per: 'year' });

    expect(product).toMatchObject({ purchase_mode: 'enquire', negotiable: true, accepts_offers: true, price_per: 'year' });
  });

  it('keeps a payload without the fields exactly as it was: the keys are absent, not defaulted', () => {
    const product = normalizeProduct(base);

    expect('purchase_mode' in product).toBe(false);
    expect('negotiable' in product).toBe(false);
    expect('accepts_offers' in product).toBe(false);
    expect('price_per' in product).toBe(false);
  });

  it('reads any purchase_mode but "enquire" as buy once the key exists (the backend rule)', () => {
    expect(normalizeProduct({ ...base, purchase_mode: 'buy' }).purchase_mode).toBe('buy');
    expect(normalizeProduct({ ...base, purchase_mode: 'bogus' }).purchase_mode).toBe('buy');
    expect(normalizeProduct({ ...base, purchase_mode: null as unknown as string }).purchase_mode).toBe('buy');
  });

  it('keeps accepts_offers only as a boolean and an absent one absent (explore and search send none)', () => {
    expect(normalizeProduct({ ...base, accepts_offers: false }).accepts_offers).toBe(false);
    expect('accepts_offers' in normalizeProduct({ ...base, accepts_offers: 'yes' as unknown as boolean })).toBe(false);
  });

  it('turns an empty or missing price_per into null once the key exists', () => {
    expect(normalizeProduct({ ...base, price_per: '' }).price_per).toBeNull();
    expect(normalizeProduct({ ...base, price_per: null }).price_per).toBeNull();
  });
});
