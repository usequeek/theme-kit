// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import type { CartItem } from '../types/cart';
import { useCartStore } from '../stores/cart-store';
import { isClaimedLine } from '../utils/line-properties';

// Claim v2: a booked line's quantity is its claim's units (a party of 3 is one line of 3). A quantity control never changes it,
// and a plain line steps as before.

function line(over: Partial<CartItem> = {}): CartItem {
  return {
    id: 'p1~claim-abc',
    product_id: 'p1',
    shop_id: 's1',
    title: 'Group class',
    slug: 'group-class',
    image: null,
    unit_price: 1000,
    quantity: 3,
    addons: [],
    variant_id: null,
    variant_title: null,
    properties: { 'app.booking.claim': 'token.sig' },
    ...over,
  } as CartItem;
}

beforeEach(() => {
  useCartStore.setState({ items: [] });
});

describe('setQuantity on a claimed line', () => {
  it('holds a units-3 line at 3 whatever a stepper asks, without touching the store', () => {
    useCartStore.setState({ items: [line()] });
    const before = useCartStore.getState().items;
    let writes = 0;
    const unsubscribe = useCartStore.subscribe(() => {
      writes += 1;
    });

    for (const asked of [4, 2, 1, 30]) {
      useCartStore.getState().setQuantity('p1~claim-abc', 's1', asked);
    }
    unsubscribe();

    expect(useCartStore.getState().items).toBe(before);
    expect(useCartStore.getState().items[0].quantity).toBe(3);
    expect(writes).toBe(0);
  });

  it('still removes the line when asked for zero or less, and removeItem works', () => {
    useCartStore.setState({ items: [line(), line({ id: 'p1~claim-def', properties: { 'app.booking.claim': 'other.sig' } })] });

    useCartStore.getState().setQuantity('p1~claim-abc', 's1', 0);
    expect(useCartStore.getState().items.map((item) => item.id)).toEqual(['p1~claim-def']);

    useCartStore.getState().removeItem('p1~claim-def', 's1');
    expect(useCartStore.getState().items).toEqual([]);
  });

  it('steps a plain line and an uncoupled-property line exactly as before', () => {
    useCartStore.setState({
      items: [
        line({ id: 'plain', quantity: 1, properties: undefined }),
        line({ id: 'engraved', quantity: 1, properties: { 'app.engraving.text': 'Ada' } }),
        line({ id: 'other-shop', shop_id: 's2', quantity: 3, properties: undefined }),
      ],
    });

    useCartStore.getState().setQuantity('plain', 's1', 4);
    useCartStore.getState().setQuantity('engraved', 's1', 2);
    // a line of another shop is never touched by this shop's call
    useCartStore.getState().setQuantity('other-shop', 's1', 5);

    const quantities = Object.fromEntries(useCartStore.getState().items.map((item) => [item.id, item.quantity]));
    expect(quantities).toEqual({ plain: 4, engraved: 2, 'other-shop': 3 });
  });
});

describe('isClaimedLine', () => {
  it('is true only for an app claim property', () => {
    expect(isClaimedLine({ properties: { 'app.booking.claim': 'x' } })).toBe(true);
    expect(isClaimedLine({ properties: { 'APP.Booking.CLAIM': 'x' } })).toBe(true);
    expect(isClaimedLine({ properties: { 'app.booking.note': 'x' } })).toBe(false);
    expect(isClaimedLine({ properties: { claim: 'x' } })).toBe(false);
    expect(isClaimedLine({ properties: null })).toBe(false);
    expect(isClaimedLine({})).toBe(false);
  });
});
