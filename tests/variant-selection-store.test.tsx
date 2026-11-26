// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useVariantSelection, type VariantSelection } from '../hooks/use-variant-selection';
import { selectedOptionsFor, useSharedVariantSelection, useVariantSelectionStore } from '../stores/variant-selection-store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function variant(pId: number, options: Record<string, string>, price: number, inStock = true) {
  return {
    id: `v-${pId}`, p_id: pId, title: `v${pId}`, is_active: true,
    pricing: { sale_amount: price, compare_at_amount: price, discount_percent: 0 },
    inventory: { in_stock: inStock }, media: {},
    option_values: Object.entries(options).map(([option_name, value]) => ({ option_name, value })),
  };
}

function productOf(pId: number) {
  return {
    id: `p${pId}`, p_id: pId,
    pricing: { sale_amount: 4000, compare_at_amount: 4000, discount_percent: 0 },
    inventory: { in_stock: true }, variants_count: 2,
    options: [{ name: 'Size', values: [{ value: 'S' }, { value: 'M' }] }],
    variants: [variant(pId * 10 + 1, { Size: 'S' }, 1000), variant(pId * 10 + 2, { Size: 'M' }, 2000)],
  } as never;
}

let root: Root;
let host: HTMLDivElement;
const seen: Record<string, VariantSelection> = {};

function Shared({ name, product }: { name: string; product: never }) {
  seen[name] = useSharedVariantSelection(product);
  return <span data-name={name}>{seen[name].activePrice}</span>;
}

function Local({ name, product }: { name: string; product: never }) {
  seen[name] = useVariantSelection(product);
  return <span data-name={name}>{seen[name].activePrice}</span>;
}

beforeEach(() => {
  useVariantSelectionStore.setState({ selections: {}, products: {} });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('per-product variant selection store', () => {
  it('two islands on one product stay in sync', () => {
    const product = productOf(1);
    act(() => root.render(<><Shared name="picker" product={product} /><Shared name="button" product={product} /></>));
    expect(seen.picker.selectedOptions).toEqual({ Size: 'S' });

    act(() => seen.picker.selectOption('Size', 'M'));

    expect(seen.button.selectedOptions).toEqual({ Size: 'M' });
    expect(seen.button.activePrice).toBe(2000);
    expect(host.textContent).toBe('20002000');
    expect(useVariantSelectionStore.getState().products[1]).toBe(product);
  });

  it('another product keeps its own choice', () => {
    const one = productOf(1);
    const two = productOf(2);
    act(() => root.render(<><Shared name="one" product={one} /><Shared name="two" product={two} /></>));
    act(() => seen.one.selectOption('Size', 'M'));
    expect(seen.two.selectedOptions).toEqual({ Size: 'S' });
    expect(selectedOptionsFor(one)).toEqual({ Size: 'M' });
    expect(selectedOptionsFor(two)).toEqual({ Size: 'S' });
  });

  it('server render opens on the same seed as useVariantSelection (no hydration drift)', () => {
    const product = productOf(3);
    expect(renderToString(<Shared name="ssr" product={product} />)).toBe(renderToString(<Local name="ssr-local" product={product} />).replace('ssr-local', 'ssr'));
  });

  it("a React theme's useVariantSelection behaves as before: its own state, untouched by the store", () => {
    const product = productOf(4);
    act(() => root.render(<><Local name="a" product={product} /><Local name="b" product={product} /><Shared name="c" product={product} /></>));
    act(() => seen.a.selectOption('Size', 'M'));
    expect(seen.a.selectedOptions).toEqual({ Size: 'M' });
    expect(seen.b.selectedOptions).toEqual({ Size: 'S' });
    expect(seen.c.selectedOptions).toEqual({ Size: 'S' });
    expect(useVariantSelectionStore.getState().selections[4]).toBeUndefined();
  });
});
