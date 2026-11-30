import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';
import { authModalStore, useAuthModalStore } from '../stores/auth-modal-store';
import { cartStore, useCartStore } from '../stores/cart-store';
import { checkoutStore, useCheckoutStore } from '../stores/checkout-store';
import { lineTextStore, useLineTextStore } from '../stores/line-text-store';
import { toastStore, useToastStore } from '../stores/toast-store';
import { userStore, useUserStore } from '../stores/user-store';

const KIT = resolve(__dirname, '..');

/** A production browser bundle of code that uses only the vanilla stores and the SDK client, as a page without React would: the modules it ships. */
async function vanillaBundle(): Promise<{ inputs: string[]; gzipBytes: number }> {
  const result = await build({
    stdin: {
      contents: `
        import { cartStore } from './stores/cart-store';
        import { checkoutStore } from './stores/checkout-store';
        import { toastStore, toast } from './stores/toast-store';
        import { lineTextStore } from './stores/line-text-store';
        import { userStore } from './stores/user-store';
        import { authModalStore } from './stores/auth-modal-store';
        import { getQueekClient } from './sdk/queek-client';
        import { productRequiresVariant } from './utils/match-variant';
        import { requiredAddonsSatisfied, resolveSelectedAddons } from './utils/addon-selection';
        globalThis.__vanilla = { cartStore, checkoutStore, toastStore, toast, lineTextStore, userStore, authModalStore, getQueekClient,
          productRequiresVariant, requiredAddonsSatisfied, resolveSelectedAddons };
      `,
      resolveDir: KIT,
      sourcefile: 'vanilla-entry.ts',
      loader: 'ts',
    },
    bundle: true,
    write: false,
    metafile: true,
    minify: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' },
    logLevel: 'silent',
  });

  // `metafile.inputs` lists every module the bundler read, tree-shaken or not; the output's own inputs are what it ships.
  const [output] = Object.values(result.metafile.outputs);
  const inputs = Object.entries(output.inputs).filter(([, input]) => input.bytesInOutput > 0).map(([path]) => path);

  return { inputs, gzipBytes: gzipSync(result.outputFiles[0].contents).length };
}

describe('vanilla stores (a page without React)', () => {
  it('the cart, checkout, toast, line text, user and sign-in stores and the SDK client bundle without React', async () => {
    const { inputs, gzipBytes } = await vanillaBundle();

    expect(inputs.filter((input) => /node_modules\/(react|react-dom|scheduler|next)\//.test(input))).toEqual([]);
    expect(inputs.filter((input) => /node_modules\/zustand\/esm\/(react|index)\.mjs$/.test(input))).toEqual([]);
    expect(inputs.filter((input) => input.endsWith('stores/bind-store.ts') || input.endsWith('.tsx'))).toEqual([]);
    // Recorded, not a budget: the platform JS budget is measured on the page's own bundle.
    console.info(`[vanilla stores] ${(gzipBytes / 1024).toFixed(1)} KB gz`);
  });

  it.each([
    ['cart', useCartStore, cartStore],
    ['checkout', useCheckoutStore, checkoutStore],
    ['toast', useToastStore, toastStore],
    ['line text', useLineTextStore, lineTextStore],
    ['user', useUserStore, userStore],
    ['sign-in modal', useAuthModalStore, authModalStore],
  ] as const)('the %s hook and its store are one store', (_name, hook, store) => {
    expect(typeof hook).toBe('function');
    expect(hook.getState).toBe(store.getState);
    expect(hook.setState).toBe(store.setState);
    expect(hook.subscribe).toBe(store.subscribe);
    expect(hook.getInitialState).toBe(store.getInitialState);
  });

  it('the persisted stores keep their persist api and storage keys', () => {
    expect(useCartStore.persist).toBe(cartStore.persist);
    expect(cartStore.persist.getOptions().name).toBe('queek-storefront-cart');
    expect(useCheckoutStore.persist).toBe(checkoutStore.persist);
    expect(checkoutStore.persist.getOptions().name).toBe('queek-storefront-checkout');
    expect(useUserStore.persist).toBe(userStore.persist);
    expect(userStore.persist.getOptions().name).toBe('queek-storefront-user');
  });

  it('a write through the store is what the hook reads, and the reverse', () => {
    cartStore.getState().setCurrency('usd');
    expect(useCartStore.getState().currency).toBe('USD');
    useCheckoutStore.getState().setPromoCode('SAVE10');
    expect(checkoutStore.getState().promoCode).toBe('SAVE10');
    checkoutStore.getState().setPromoCode('');
    cartStore.getState().setCurrency('NGN');
  });
});
