// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { JSX } from 'react';
import { StorefrontProvider } from '../provider';
import { DefaultCartShell } from '../components/cart/default-cart-shell';
import type { CartItem, CartMinimumOrder } from '../types/cart';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) => (
    <a href={href} {...rest}>{children as never}</a>
  ),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const item: CartItem = {
  id: 'p1',
  product_id: 'p1',
  shop_id: 's1',
  title: 'Mug',
  image: null,
  unit_price: 1000,
  quantity: 1,
  addons: [],
};

const unmet: CartMinimumOrder = { amount: '2000.00', currency: 'NGN', remaining: '1000.00', met: false };
const met: CartMinimumOrder = { amount: '2000.00', currency: 'NGN', remaining: '0.00', met: true };

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

function mount(minimumOrder?: CartMinimumOrder | null, currency = 'NGN'): HTMLElement {
  const noop = (): void => {};
  const shell: JSX.Element = (
    <StorefrontProvider vendor={{ id: 'v1', slug: 'demo', name: 'Demo' } as never} config={{} as never} menus={[]}>
      <DefaultCartShell
        items={[item]}
        currency={currency}
        total={1000}
        empty={false}
        minimumOrder={minimumOrder}
        onIncrease={noop}
        onDecrease={noop}
        onRemove={noop}
      />
    </StorefrontProvider>
  );
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(shell));

  return host;
}

const notice = (el: HTMLElement): HTMLElement | null => el.querySelector<HTMLElement>('.core-cart-page__minimum');
const checkout = (el: HTMLElement): HTMLAnchorElement => el.querySelector<HTMLAnchorElement>('.core-cart-page__checkout-btn')!;

/** Ticks the terms box, the only other thing that holds the checkout link. */
function agreeToTerms(el: HTMLElement): void {
  act(() => el.querySelector<HTMLInputElement>('.core-cart-page__terms input')!.click());
}

/**
 * Clicks the checkout link; true when the click went through (nothing cancelled it). A document-level listener reads the verdict
 * after React's handlers ran and then cancels the click itself, so jsdom does not try to navigate.
 */
function clickCheckout(el: HTMLElement): boolean {
  let wentThrough = false;
  const settle = (event: Event): void => {
    wentThrough = !event.defaultPrevented;
    event.preventDefault();
  };
  document.addEventListener('click', settle);
  act(() => {
    checkout(el).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
  document.removeEventListener('click', settle);

  return wentThrough;
}

describe('DefaultCartShell minimum order', () => {
  it('says how much to add when the cart is below the minimum', () => {
    const el = mount(unmet);

    expect(notice(el)?.textContent).toBe('Add ₦1,000 more to check out');
    expect(notice(el)?.getAttribute('role')).toBe('status');
  });

  it('prints the remaining amount in the currency it came in', () => {
    const el = mount({ amount: '20.00', currency: 'USD', remaining: '12.50', met: false }, 'USD');

    expect(notice(el)?.textContent).toBe('Add $12.50 more to check out');
  });

  it('shows no notice once the minimum is met', () => {
    expect(notice(mount(met))).toBeNull();
  });

  it('shows no notice when the cart carries no minimum', () => {
    expect(notice(mount(undefined))).toBeNull();
    act(() => root?.unmount());
    host?.remove();
    expect(notice(mount(null))).toBeNull();
  });

  it('holds the checkout link below the minimum even with the terms ticked, and names the reason on the link', () => {
    const el = mount(unmet);
    agreeToTerms(el);

    expect(checkout(el).getAttribute('aria-disabled')).toBe('true');
    expect(checkout(el).getAttribute('aria-describedby')).toBe(notice(el)?.id);
    expect(notice(el)?.id).toBeTruthy();
    expect(clickCheckout(el)).toBe(false);
  });

  it('lets the checkout link through once the terms are ticked when the minimum is met', () => {
    const el = mount(met);

    expect(checkout(el).getAttribute('aria-disabled')).toBe('true'); // terms not ticked yet: held as before
    agreeToTerms(el);

    expect(checkout(el).getAttribute('aria-disabled')).toBe('false');
    expect(checkout(el).hasAttribute('aria-describedby')).toBe(false);
    expect(clickCheckout(el)).toBe(true);
  });

  it('lets the checkout link through once the terms are ticked when the cart carries no minimum', () => {
    const el = mount(undefined);
    agreeToTerms(el);

    expect(checkout(el).getAttribute('aria-disabled')).toBe('false');
    expect(clickCheckout(el)).toBe(true);
  });

  it('prints nothing and holds nothing when the remaining amount is malformed (the server still refuses the order)', () => {
    const el = mount({ ...unmet, remaining: 'soon' });
    agreeToTerms(el);

    expect(notice(el)).toBeNull();
    expect(checkout(el).getAttribute('aria-disabled')).toBe('false');
  });
});
