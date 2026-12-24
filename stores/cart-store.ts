'use client';

import { createStore } from 'zustand/vanilla';
import { bindStore } from './bind-store';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { CartAddon, CartItem } from '../types/cart';
import type { Product, ProductVariant } from '../types/product';
import { toast } from './toast-store';
import { normalizeCurrencyCode, PLATFORM_DEFAULT_CURRENCY, roundAmount } from '../utils/format';
import { trackStorefrontEvent } from '../apps/storefront-events';
import { catalogItemId, toPId } from '../utils/catalog-id';
import { getActivePlatform, platformScopedStorage } from '../sdk/platform';
import { productRequiresVariant } from '../utils/match-variant';
import { readLineText } from './line-text-store';
import { makeItemId } from '../utils/cart-line-id';
import { isClaimedLine } from '../utils/line-properties';

/** What `addItemWithAddons` did: `added` wrote or merged a line, anything else wrote nothing. */
export type CartAddResult = 'added' | 'variant_required' | 'text_required' | 'enquiry_only';

/** Options of `addItemWithAddons`. `silent` suppresses its toasts so a caller adding several lines can announce once. */
export interface AddItemOptions {
  silent?: boolean;
}

interface CartState {
  items: CartItem[];
  /** Set once per vendor mount by the storefront host. The store has no
   *  React context, so this is how it learns the active vendor's currency
   *  for analytics event values. The initial value is the platform default as
   *  a last resort only; the host overwrites it with the vendor's currency on
   *  mount. List-level `meta.currency` is never a source. */
  currency: string;
  setCurrency: (currency: string) => void;
  addProduct: (product: Product, quantity?: number, variant?: ProductVariant | null) => void;
  addItemWithAddons: (
    product: Product,
    quantity: number,
    addons: CartAddon[],
    variant?: ProductVariant | null,
    options?: AddItemOptions,
  ) => CartAddResult;
  removeItem: (id: string, shopId: string) => void;
  setQuantity: (id: string, shopId: string, quantity: number) => void;
  clearShopCart: (shopId: string) => void;
  /** Replaces a shop's items with the server-persisted cart — only called when
   *  the local cart for that shop is empty (by the storefront host), so this
   *  never clobbers what the customer is actively looking at. */
  adoptServerItems: (shopId: string, items: CartItem[]) => void;
}

// The line id lives in a non-client module so server code (the storefront's section renders) computes the same id
// the browser holds; re-exported here, so every importer is unchanged.
export { makeItemId } from '../utils/cart-line-id';

const CART_STORAGE_NAME = 'queek-storefront-cart';

/**
 * Removes one shop's lines from the PERSISTED cart without touching the live
 * store, for a page that is about to reload. A shopper who changes market gets
 * every price in another currency, and a line keeps the unit price it was added
 * at, so it must not survive into the new currency; the server cart still holds
 * the lines and the reload adopts them re-priced. Changing the live store here
 * would make the cart sync delete that server copy, so this writes storage only.
 */
export function dropPersistedShopLines(shopId: string): void {
  const storage = platformScopedStorage();

  try {
    const raw = storage.getItem(CART_STORAGE_NAME);
    if (!raw) return;

    const persisted = JSON.parse(raw) as { state?: { items?: CartItem[] } };
    if (!Array.isArray(persisted.state?.items)) return;

    persisted.state.items = persisted.state.items.filter((entry) => entry.shop_id !== shopId);
    storage.setItem(CART_STORAGE_NAME, JSON.stringify(persisted));
  } catch {
    // Unreadable storage holds nothing worth keeping; the reload starts from the server cart.
    storage.removeItem(CART_STORAGE_NAME);
  }
}

/**
 * The cart store. Prefer the `useCart()` and `useShopCart()` hooks; read this
 * directly only from non-React code (`cartStore.getState()`). Lines persist
 * in `localStorage` under a per-channel key.
 */
export const cartStore = createStore<CartState>()(
  persist(
    (set, get) => ({
      items: [],
      currency: PLATFORM_DEFAULT_CURRENCY,
      setCurrency: (currency) => set({ currency: normalizeCurrencyCode(currency) }),
      addProduct: (product, quantity = 1, variant = null) => {
        get().addItemWithAddons(product, quantity, [], variant);
      },
      addItemWithAddons: (product, quantity = 1, addons = [], variant = null, options = {}) => {
        // A variant-enabled product has no valid "no selection" line: the cart
        // save fails server-side, so persisting one only moves the failure to
        // checkout. Themes gate
        // their add button too, but a theme is presentation — correctness
        // cannot depend on every theme getting it right.
        // A listing sold by enquiry is never bought: refused with the server's own sentence, whichever theme or panel asked (a theme
        // is presentation, so correctness cannot depend on its add button being hidden).
        if (product.purchase_mode === 'enquire') {
          if (!options.silent) {
            toast({ title: 'Sold by enquiry', description: `${product.title} is sold by enquiry: contact the store to buy it.`, tone: 'error' });
          }
          console.error('[cart] refused an enquiry-only listing:', product.id);
          return 'enquiry_only';
        }

        if (!variant && productRequiresVariant(product)) {
          if (!options.silent) {
            toast({
              title: 'Select options',
              description: `Choose an option for ${product.title} before adding it to your cart.`,
            });
          }
          console.error('[cart] refused a variant-enabled product added with no variant:', product.id);
          return 'variant_required';
        }

        // Text an app asked for on this product. A product with nothing
        // registered reads as empty, which is the behaviour of a kit without line text.
        const lineText = readLineText(product.shop_id, product.id);

        if (lineText.missingRequired.length > 0) {
          const missing = lineText.missingRequired[0];

          if (!options.silent) {
            toast({ title: `Add your ${missing.label} before adding to cart` });
          }
          console.error('[cart] refused a product added without its required line text:', product.id, missing.key);
          return 'text_required';
        }

        const hasLineText = Object.keys(lineText.properties).length > 0;
        const itemId = makeItemId(product.id, addons, variant?.id, hasLineText ? lineText.properties : null);
        const addonTotal = addons.reduce((sum, addon) => sum + addon.price, 0);
        // A variant's own price/stock override the base product's — the same
        // precedence the quick-add flow uses.
        const unitPrice = (variant?.pricing.sale_amount ?? product.pricing.sale_amount) + addonTotal;
        const itemMedia = [variant?.media, product.media].find((media) => media && (media.thumbnail ?? media.image) != null);
        const itemImage = itemMedia ? (itemMedia.thumbnail ?? itemMedia.image) : null;
        // The tier map belongs to `media.image`: when the picked url IS that image (the API's thumbnail falls back to it) the line can
        // render a small copy; a separate thumbnail file is small already.
        const itemImageVariants = itemMedia && itemImage === itemMedia.image ? (itemMedia.image_variants ?? null) : null;

        // Confirm the add with a global toast (works across every theme) —
        // except on QR, which has its own persistent cart bar (QrCartBar)
        // always visible on screen, so a toast on top of it is redundant
        // (and its "View cart" action has nothing QR-specific to open).
        if (getActivePlatform() !== 'instore_qr' && !options.silent) {
          toast({
            title: 'Added to cart',
            description: variant?.title ? `${product.title} (${variant.title})` : product.title,
            image: itemImage,
            showCart: true,
          });
        }
        const addedQuantity = Math.max(1, quantity);
        // The catalog ids of this line (what the pixel sends); null when the payload carries none.
        const productPId = toPId(product.p_id);
        const variantPId = toPId(variant?.p_id);

        set((state) => {
          const existing = state.items.findIndex(
            (entry) => entry.id === itemId && entry.shop_id === product.shop_id,
          );

          if (existing >= 0) {
            const items = [...state.items];
            const current = items[existing];
            items[existing] = {
              ...current,
              quantity: current.quantity + Math.max(1, quantity),
              unit_price: unitPrice,
              ...(productPId !== null ? { product_p_id: productPId } : {}),
              ...(variantPId !== null ? { variant_p_id: variantPId } : {}),
            };

            return { items };
          }

          return {
            items: [
              ...state.items,
              {
                id: itemId,
                product_id: product.id,
                shop_id: product.shop_id,
                title: product.title,
                slug: product.slug,
                image: itemImage,
                ...(itemImageVariants ? { image_variants: itemImageVariants } : {}),
                unit_price: unitPrice,
                quantity: Math.max(1, quantity),
                addons,
                variant_id: variant?.id ?? null,
                variant_title: variant?.title ?? null,
                // Like `properties`: a payload without a p_id leaves the key off, so a line keeps the shape it always had.
                ...(productPId !== null ? { product_p_id: productPId } : {}),
                ...(variantPId !== null ? { variant_p_id: variantPId } : {}),
                ...(hasLineText ? { properties: lineText.properties, property_labels: lineText.labels } : {}),
              },
            ],
          };
        });

        trackStorefrontEvent('product_added_to_cart', {
          currency: get().currency,
          value: roundAmount(unitPrice * addedQuantity),
          items: [
            {
              ...catalogItemId({ variantPId, productPId, hasVariant: variant !== null, fallbackId: product.id }),
              item_name: product.title,
              price: unitPrice,
              quantity: addedQuantity,
            },
          ],
        });

        return 'added';
      },
      removeItem: (id, shopId) => {
        set((state) => ({
          items: state.items.filter((entry) => !(entry.id === id && entry.shop_id === shopId)),
        }));
      },
      setQuantity: (id, shopId, quantity) => {
        if (quantity <= 0) {
          get().removeItem(id, shopId);

          return;
        }

        // A booked line holds the quantity its claim covers (its signed units): a stepper never changes it. Removing it still works.
        const current = get().items.find((entry) => entry.id === id && entry.shop_id === shopId);

        if (current !== undefined && isClaimedLine(current)) {
          return;
        }

        set((state) => ({
          items: state.items.map((entry) => {
            if (entry.id === id && entry.shop_id === shopId) {
              return { ...entry, quantity };
            }

            return entry;
          }),
        }));
      },
      clearShopCart: (shopId) => {
        set((state) => ({
          items: state.items.filter((entry) => entry.shop_id !== shopId),
        }));
      },
      adoptServerItems: (shopId, items) => {
        set((state) => ({
          items: [...state.items.filter((entry) => entry.shop_id !== shopId), ...items],
        }));
      },
    }),
    {
      name: CART_STORAGE_NAME,
      storage: createJSONStorage(platformScopedStorage),
    },
  ),
);

/** The React hook over `cartStore`: the same store (zustand's `create` is `createStore` + this), so `useCartStore.getState()` is
 *  `cartStore.getState()`. Code that must not load React (the standalone Liquid page) imports `cartStore`; this line is pure, so a
 *  bundle that never reads `useCartStore` drops it, and React with it. */
export const useCartStore = /* @__PURE__ */ bindStore(cartStore);
