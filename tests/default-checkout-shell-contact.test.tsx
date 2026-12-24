import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { DefaultCheckoutShell } from '../components/checkout/default-checkout-shell';
import type { CheckoutShellProps } from '../types/theme';

vi.mock('../provider', () => ({ useThemeStrings: () => (key: string) => key, useStorefront: () => ({ vendor: {}, basePath: '' }) }));
vi.mock('../hooks/use-href', () => ({ useHref: () => (path: string) => path }));
vi.mock('../components/locked-aware-link', () => ({ LockedAwareLink: ({ children }: { children: React.ReactNode }) => <a>{children}</a> }));

const props = { cartItems: null, deliveryModes: null, addressPicker: null, deliverySourcePicker: null, shippingZonePicker: null, schedulePicker: null, paymentPicker: null, promoInput: null, noteInputs: null, feesBreakdown: null, deliveryMessage: null, submitButton: null, activeTab: 'checkout', onTabChange: () => undefined, totalCount: 1, subtotal: 1, currency: 'NGN', mode: 'page', policies: [] } as unknown as CheckoutShellProps;

it('puts the storefront\'s own contact block where the kit\'s stands, and the kit\'s when there is none', () => {
  const own = renderToStaticMarkup(<DefaultCheckoutShell {...props} contact={<p>your email</p>} />);
  expect(own).toContain('your email');
  expect(own).not.toContain('core-checkout-contact');
  expect(renderToStaticMarkup(<DefaultCheckoutShell {...props} />)).toContain('core-checkout-contact');
});
