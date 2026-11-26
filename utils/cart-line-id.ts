import type { CartAddon } from '../types/cart';
import { isBlankText } from './blank-text';

/**
 * `variantId` folds into the base id (not appended like addons) so a variant
 * line and its product's plain (no-variant) line can never collide even if
 * addons also match — two genuinely different purchasable things. Omitting it
 * entirely for a no-variant product keeps every already-persisted cart's ids
 * unchanged (existing localStorage carts, in-flight server carts) rather than
 * reshaping ids for products that were never affected by this gap.
 */
export function makeItemId(
  productId: string,
  addons: CartAddon[],
  variantId?: string | null,
  properties?: Record<string, unknown> | null,
): string {
  const base = variantId ? `${productId}::${variantId}` : productId;
  const withAddons = addons.length === 0 ? base : `${base}-${addons.map((addon) => addon.item_id).sort().join(',')}`;
  const suffix = propertiesSuffix(properties);

  return suffix === '' ? withAddons : `${withAddons}${suffix}`;
}

/** FNV-1a (32 bit) over the UTF-8 bytes of `text`, as 8 hex digits. */
function fnv1a(text: string, seed: number): string {
  let hash = seed >>> 0;

  for (const byte of new TextEncoder().encode(text)) {
    hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
  }

  return hash.toString(16).padStart(8, '0');
}

/**
 * `~p-` plus 12 hex digits over the canonical JSON (keys sorted) of the
 * non-blank string values, or an empty string when there are none, so a line
 * without text keeps the id it has always had. Callers pass labelled keys only.
 */
function propertiesSuffix(properties?: Record<string, unknown> | null): string {
  if (!properties) {
    return '';
  }

  const canonical: Record<string, string> = {};

  for (const key of Object.keys(properties).sort()) {
    const value = properties[key];

    if (typeof value === 'string' && !isBlankText(value)) {
      canonical[key] = value;
    }
  }

  if (Object.keys(canonical).length === 0) {
    return '';
  }

  const json = JSON.stringify(canonical);

  return `~p-${(fnv1a(json, 0x811c9dc5) + fnv1a(json, 0x9e3779b9)).slice(0, 12)}`;
}
