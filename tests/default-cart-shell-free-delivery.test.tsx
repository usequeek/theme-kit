// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { JSX } from 'react';
import { StorefrontProvider } from '../provider';
import { DefaultCartShell } from '../components/cart/default-cart-shell';
import type { CartFreeDelivery, CartItem, CartMinimumOrder } from '../types/cart';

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

const unmetMinimum: CartMinimumOrder = { amount: '2000.00', currency: 'NGN', remaining: '1000.00', met: false };
const metMinimum: CartMinimumOrder = { amount: '2000.00', currency: 'NGN', remaining: '0.00', met: true };
const adding: CartFreeDelivery = { amount: '5000.00', currency: 'NGN', remaining: '1500.00', met: false };
const reached: CartFreeDelivery = { amount: '5000.00', currency: 'NGN', remaining: '0.00', met: true };

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

function mount(props: { minimumOrder?: CartMinimumOrder | null; freeDelivery?: CartFreeDelivery | null }): HTMLElement {
  const noop = (): void => {};
  const shell: JSX.Element = (
    <StorefrontProvider vendor={{ id: 'v1', slug: 'demo', name: 'Demo' } as never} config={{} as never} menus={[]}>
      <DefaultCartShell items={[item]} currency="NGN" total={1000} empty={false} onIncrease={noop} onDecrease={noop} onRemove={noop} {...props} />
    </StorefrontProvider>
  );
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(shell));

  return host;
}

const minimum = (el: HTMLElement): HTMLElement | null => el.querySelector<HTMLElement>('.core-cart-page__minimum');
const free = (el: HTMLElement): HTMLElement | null => el.querySelector<HTMLElement>('.core-cart-page__freedelivery');
const checkout = (el: HTMLElement): HTMLAnchorElement => el.querySelector<HTMLAnchorElement>('.core-cart-page__checkout-btn')!;
/** Every status line in the summary card: the cart must show one notice, never two. */
const notices = (el: HTMLElement): HTMLElement[] => [...el.querySelectorAll<HTMLElement>('.core-cart-page__summary [role="status"]')];

describe('DefaultCartShell free delivery', () => {
  it('says how much to add for free delivery', () => {
    const el = mount({ freeDelivery: adding });

    expect(free(el)?.textContent).toBe('Add ₦1,500 more for free delivery');
    expect(free(el)?.getAttribute('role')).toBe('status');
    expect(free(el)?.classList.contains('is-free')).toBe(false);
  });

  it('says delivery is free once the amount is reached', () => {
    const el = mount({ freeDelivery: reached });

    expect(free(el)?.textContent).toBe("You've got free delivery");
    expect(free(el)?.classList.contains('is-free')).toBe(true);
  });

  it('says it is for delivery orders while the shopper has not chosen delivery or pickup', () => {
    expect(free(mount({ freeDelivery: { ...adding, deliveryOnly: true } }))?.textContent).toBe('Add ₦1,500 more for free delivery on delivery orders');
    act(() => root?.unmount());
    host?.remove();
    expect(free(mount({ freeDelivery: { ...reached, deliveryOnly: true } }))?.textContent).toBe("You've got free delivery on delivery orders");
  });

  it('prints the remaining amount in the currency it came in', () => {
    const el = mount({ freeDelivery: { amount: '50.00', currency: 'USD', remaining: '12.50', met: false } });

    expect(free(el)?.textContent).toBe('Add $12.50 more for free delivery');
  });

  it('shows nothing when the store sends no free-delivery progress', () => {
    expect(free(mount({}))).toBeNull();
    act(() => root?.unmount());
    host?.remove();
    expect(free(mount({ freeDelivery: null }))).toBeNull();
  });

  it('prints nothing for a malformed remaining amount', () => {
    expect(free(mount({ freeDelivery: { ...adding, remaining: 'soon' } }))).toBeNull();
  });

  it('shows ONE notice: below the minimum order only the minimum shows, with the link held for it', () => {
    const el = mount({ minimumOrder: unmetMinimum, freeDelivery: adding });

    expect(notices(el)).toHaveLength(1);
    expect(minimum(el)?.textContent).toBe('Add ₦1,000 more to check out');
    expect(free(el)).toBeNull();
    expect(checkout(el).getAttribute('aria-describedby')).toBe(minimum(el)?.id);
  });

  it('shows free delivery once the minimum is met, still one notice', () => {
    const el = mount({ minimumOrder: metMinimum, freeDelivery: adding });

    expect(notices(el)).toHaveLength(1);
    expect(minimum(el)).toBeNull();
    expect(free(el)?.textContent).toBe('Add ₦1,500 more for free delivery');
  });

  it('never holds the checkout link and never labels it: free delivery is information only', () => {
    const el = mount({ freeDelivery: adding });
    act(() => el.querySelector<HTMLInputElement>('.core-cart-page__terms input')!.click());

    expect(checkout(el).getAttribute('aria-disabled')).toBe('false');
    expect(checkout(el).hasAttribute('aria-describedby')).toBe(false);
  });
});
