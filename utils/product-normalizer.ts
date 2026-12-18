import type {
  LegacyProductLike,
  MetafieldValue,
  Product,
  ProductCategory,
  ProductImage,
  ProductOption,
  ProductPricing,
  ProductVariantOptionValue,
} from '../types/product';
import { normalizeCurrencyCode } from './format';
import { toPId } from './catalog-id';

const KIND_SET = new Set(['physical', 'service', 'digital']);
const STATUS_SET = new Set(['active', 'inactive']);

function toNumber(value: unknown, fallback = 0): number {
  const next = typeof value === 'number' ? value : Number(value);

  return Number.isFinite(next) ? next : fallback;
}

function toBool(value: unknown, fallback = false): boolean {
  if (typeof value === 'boolean') {
    return value;
  }

  if (value === 1 || value === '1' || value === 'true') {
    return true;
  }

  if (value === 0 || value === '0' || value === 'false') {
    return false;
  }

  return fallback;
}

/**
 * Same base/sale/compare-at shape as normalizePricing(), but a variant's own price lives on
 * FLAT fields (price/discount_price/compare_at_price/discount_amount), never nested
 * under a `pricing` key.
 * Reading `variant.pricing?.sale_amount` (as this used to) is always undefined, so every
 * variant silently fell back to the base product's price — picking Denim vs Taupe never
 * changed what was shown, even though the backend had already computed the right number.
 */
type RawVariant = NonNullable<LegacyProductLike['variants']>[number];

function normalizeVariantPricing(variant: RawVariant, raw: LegacyProductLike): ProductPricing {
  const hasFlatBase = typeof variant.price === 'number' || typeof variant.price === 'string';
  const productPricing = normalizePricing(raw);

  if (!hasFlatBase && !variant.pricing) {
    return productPricing;
  }

  const baseAmount = toNumber(variant.pricing?.base_amount, hasFlatBase ? toNumber(variant.price) : productPricing.base_amount);
  const saleAmount = toNumber(variant.pricing?.sale_amount, toNumber(variant.discount_price, baseAmount));
  const compareAtAmount = toNumber(variant.pricing?.compare_at_amount, toNumber(variant.compare_at_price, baseAmount));
  const discountAmount = toNumber(
    variant.pricing?.discount_amount,
    toNumber(variant.discount_amount, Math.max(compareAtAmount - saleAmount, 0)),
  );

  return {
    base_amount: baseAmount,
    sale_amount: saleAmount,
    compare_at_amount: compareAtAmount,
    discount_amount: discountAmount,
    discount_percent: toNumber(
      variant.pricing?.discount_percent,
      compareAtAmount > 0 ? Math.round((discountAmount / compareAtAmount) * 100) : 0,
    ),
    is_price_from: false,
    tax_inclusive: productPricing.tax_inclusive,
    price_range: {
      min_amount: saleAmount,
      max_amount: saleAmount,
    },
  };
}

function normalizePricing(raw: LegacyProductLike): ProductPricing {
  const legacyBase = toNumber(raw.price, 0);
  const legacySale = toNumber(raw.discount_price, legacyBase);
  const legacyCompareAt = toNumber(raw.compare_at_price, legacyBase);
  const source = raw.pricing ?? {};
  const baseAmount = toNumber(source.base_amount, legacyBase);
  const saleAmount = toNumber(source.sale_amount, legacySale);
  const compareAtAmount = toNumber(source.compare_at_amount, legacyCompareAt || baseAmount);
  const discountAmount = toNumber(source.discount_amount, Math.max(compareAtAmount - saleAmount, 0));

  return {
    base_amount: baseAmount,
    sale_amount: saleAmount,
    compare_at_amount: compareAtAmount,
    discount_amount: discountAmount,
    discount_percent: toNumber(
      source.discount_percent,
      compareAtAmount > 0 ? Math.round((discountAmount / compareAtAmount) * 100) : 0,
    ),
    is_price_from: toBool(source.is_price_from, toBool(raw.is_price_from, false)),
    tax_inclusive: toBool(source.tax_inclusive, false),
    price_range: {
      min_amount: toNumber(source.price_range?.min_amount, saleAmount),
      max_amount: toNumber(source.price_range?.max_amount, saleAmount),
    },
  };
}

function normalizeVariantOptionValues(
  value: ProductVariantOptionValue[] | Record<string, string> | undefined,
): ProductVariantOptionValue[] {
  if (!value) {
    return [];
  }

  if (Array.isArray(value)) {
    return value;
  }

  return Object.entries(value).map(([optionName, optionValue]) => ({
    option_name: optionName,
    value: optionValue,
  }));
}

function normalizeOptions(raw: LegacyProductLike): ProductOption[] {
  if (!Array.isArray(raw.options)) {
    return [];
  }

  return raw.options.reduce<ProductOption[]>((rows, option) => {
    const name = typeof option.name === 'string' ? option.name.trim() : '';
    if (name === '') {
      return rows;
    }

    // values_detailed (objects carrying color_code/image) is the richer, authoritative source —
    // values (plain strings) is a fallback for a shape that never sends values_detailed. These
    // describe the SAME set of values, never both at once — concatenating them (as this used to)
    // double-counted every option value.
    const source = Array.isArray(option.values_detailed) && option.values_detailed.length > 0
      ? option.values_detailed
      : (Array.isArray(option.values) ? option.values : []);

    const values = source
      .map((entry) => {
        if (typeof entry === 'string') {
          return {
            value: entry,
            label: entry,
            color_code: null,
            image: null,
          };
        }

        const value = typeof entry.value === 'string' ? entry.value : '';
        if (value === '') {
          return null;
        }

        return {
          value,
          label: typeof entry.label === 'string' && entry.label !== '' ? entry.label : value,
          color_code: typeof entry.color_code === 'string' ? entry.color_code : null,
          image: typeof entry.image === 'string' ? entry.image : null,
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));

    rows.push({
      name,
      type: option.type ?? null,
      values,
    });

    return rows;
  }, []);
}

function normalizeCategories(raw: LegacyProductLike): ProductCategory[] {
  if (!Array.isArray(raw.categories)) {
    return [];
  }

  return raw.categories.reduce<ProductCategory[]>((rows, category) => {
    const name = typeof category.name === 'string' ? category.name.trim() : '';
    if (name === '') {
      return rows;
    }

    rows.push({
      id: String(category.id ?? ''),
      name,
      slug: String(category.slug ?? ''),
    });

    return rows;
  }, []);
}

/** The presented `metafields` map of any owner, or null when the payload carries none. */
function presentedMetafields(source: unknown): Record<string, MetafieldValue> | null {
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    return null;
  }

  return source as Record<string, MetafieldValue>;
}

function normalizeMetafields(raw: LegacyProductLike): Record<string, MetafieldValue> {
  // Explicit whitelist like every other field above: without this the
  // presented metafields (incl. linked metaobject entries) are dropped at
  // runtime and <ProductMetafields /> renders nothing at every call site.
  return presentedMetafields(raw.metafields) ?? {};
}

function cleanUrl(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

/**
 * The ONE ordered product-image list, primary first, built from
 * `media.images` ONLY (order preserved, entries cleaned). A legacy `gallery`
 * key on the payload is ignored — never derived, never passed through.
 * Never an empty-string url, never a null: products without an `images`
 * list get `[]`.
 */
function normalizeImages(raw: LegacyProductLike): ProductImage[] {
  const media = raw.media ?? {};
  const title = typeof raw.title === 'string' ? raw.title : '';

  const provided = media.images;
  if (!Array.isArray(provided) || provided.length === 0) {
    return [];
  }

  return provided.flatMap((entry, index): ProductImage[] => {
    const url = entry ? cleanUrl(entry.url) : null;
    if (!url) {
      return [];
    }

    return [
      {
        id: entry.id ?? `image-${index}`,
        url,
        alt: cleanUrl(entry.alt) ?? title,
        variants: entry.variants ?? null,
      },
    ];
  });
}

export function normalizeProduct(raw: LegacyProductLike): Product {
  const shopId = String(raw.shop_id ?? raw.vendor_id ?? raw.shop?.id ?? raw.vendor?.id ?? '');

  return {
    shop_id: shopId,
    id: String(raw.id ?? ''),
    p_id: toNumber(raw.p_id, 0),
    title: String(raw.title ?? ''),
    slug: String(raw.slug ?? ''),
    excerpt: raw.excerpt ?? null,
    description: raw.description ?? null,
    kind:
      typeof raw.kind === 'string' && KIND_SET.has(raw.kind)
        ? (raw.kind as Product['kind'])
        : 'physical',
    status:
      typeof raw.status === 'string' && STATUS_SET.has(raw.status)
        ? (raw.status as Product['status'])
        : 'active',
    barcode: typeof raw.barcode === 'string' && raw.barcode !== '' ? raw.barcode : null,
    // Item-level code is the source — list-level meta.currency is never read
    // (it stamps the platform default even on non-NGN stores). Missing or
    // malformed codes fall back to the platform default as a last resort.
    currency: normalizeCurrencyCode(raw.currency),
    pricing: normalizePricing(raw),
    shop: {
      id: String(raw.shop?.id ?? raw.vendor?.id ?? shopId),
      name: raw.shop?.name ?? raw.vendor?.name ?? null,
      slug: raw.shop?.slug ?? raw.vendor?.slug ?? null,
      logo: raw.shop?.logo ?? raw.vendor?.logo ?? null,
      rating: toNumber(raw.shop?.rating ?? raw.vendor?.rating, 0),
      rating_count: toNumber(raw.shop?.rating_count ?? raw.vendor?.rating_count, 0),
    },
    media: {
      thumbnail: raw.media?.thumbnail ?? raw.thumbnail ?? null,
      image: raw.media?.image ?? raw.image ?? null,
      original: raw.media?.original ?? null,
      primary_variant_image: raw.media?.primary_variant_image ?? null,
      // Srcset tier maps — MUST be carried through: this whitelist is the only
      // path products take into the app (use-products, use-product-sections,
      // use-related-products, use-shop, api/products, api/collections, qr/*),
      // so dropping them here makes <Image variants> dead at every call site.
      // `?? null` (not `?? undefined`) keeps "no map" and "backend sent null"
      // indistinguishable, which is exactly how consumers treat them.
      image_variants: raw.media?.image_variants ?? null,
      primary_variant_image_variants: raw.media?.primary_variant_image_variants ?? null,
      // Top-level fields on the real payload, not nested under media (see
      // LegacyProductLike's own note) — media?.video_url/video_poster_url
      // covers a preview/demo payload that happens to nest them there too.
      video_url: raw.media?.video_url ?? raw.video_url ?? null,
      video_poster_url: raw.media?.video_poster_url ?? raw.video_poster_url ?? null,
      // The ONE ordered list (primary first) — backend `images` verbatim,
      // cleaned. No `gallery` passthrough: legacy keys are ignored.
      images: normalizeImages(raw),
    },
    inventory: {
      in_stock: toBool(raw.inventory?.in_stock, toBool(raw.in_stock, toNumber(raw.stock, 0) > 0)),
      tracking: toBool(raw.inventory?.tracking, toBool(raw.inventory_tracking, false)),
      quantity: toNumber(raw.inventory?.quantity, toNumber(raw.stock, 0)),
    },
    variants_count: Array.isArray(raw.variants) ? raw.variants.length : 0,
    review_summary: {
      rating: toNumber(raw.review_summary?.rating ?? raw.rating, 0),
      review_count: toNumber(raw.review_summary?.review_count ?? raw.review_count, 0),
    },
    flags: {
      featured: toBool(raw.flags?.featured, false),
      is_marketplace: toBool(raw.flags?.is_marketplace, true),
      is_wholesale: toBool(raw.flags?.is_wholesale, false),
      is_new: toBool(raw.flags?.is_new, false),
    },
    categories: normalizeCategories(raw),
    options: normalizeOptions(raw),
    variants: Array.isArray(raw.variants)
      ? raw.variants.map((variant, index) => {
        const variantMetafields = presentedMetafields(variant.metafields);

        return {
          id: String(variant.id ?? `variant-${index}`),
          // Only a real `p_id` (a positive whole number) is carried; a payload without one keeps its shape.
          ...(toPId(variant.p_id) !== null ? { p_id: toPId(variant.p_id) as number } : {}),
          sku: variant.sku ?? null,
          barcode: typeof variant.barcode === 'string' && variant.barcode !== '' ? variant.barcode : null,
          title: variant.title ?? null,
          option_values: normalizeVariantOptionValues(variant.option_values),
          pricing: normalizeVariantPricing(variant, raw),
          inventory: {
            // Same flat-vs-nested mismatch as pricing: the backend sends in_stock/stock/
            // track_inventory directly on the variant, never nested under `inventory`.
            in_stock: toBool(variant.inventory?.in_stock, toBool(variant.in_stock, true)),
            tracking: toBool(variant.inventory?.tracking, toBool(variant.track_inventory, false)),
            quantity: toNumber(variant.inventory?.quantity, toNumber(variant.stock, 0)),
          },
          media: variant.media ?? {
            thumbnail: raw.media?.thumbnail ?? null,
            image: raw.media?.image ?? null,
          },
          weight: variant.weight ?? null,
          position: variant.position ?? index,
          is_active: toBool(variant.is_active, true),
          // Same whitelist reason as the product's: a payload without the key
          // keeps the variant's shape exactly as before.
          ...(variantMetafields ? { metafields: variantMetafields } : {}),
        };
      })
      : [],
    addons: raw.addons ?? [],
    reviews: raw.reviews ?? [],
    metafields: normalizeMetafields(raw),
    ...normalizeSellingFields(raw),
    created_at: raw.created_at ?? null,
    updated_at: raw.updated_at ?? null,
  };
}

/**
 * The backend's selling fields, whitelisted the way every other field is. A payload without them keeps its exact shape (the keys are
 * absent, never defaulted): `purchase_mode` is `'enquire'` only for exactly `'enquire'` and `'buy'` for any other value once the key
 * exists (the same rule as the backend's `Product::sellingFieldsOf`); `accepts_offers` is kept only as a real boolean.
 */
function normalizeSellingFields(raw: LegacyProductLike): Pick<Product, 'purchase_mode' | 'negotiable' | 'accepts_offers' | 'price_per'> {
  return {
    ...('purchase_mode' in raw ? { purchase_mode: raw.purchase_mode === 'enquire' ? ('enquire' as const) : ('buy' as const) } : {}),
    ...('negotiable' in raw ? { negotiable: raw.negotiable === true } : {}),
    ...(typeof raw.accepts_offers === 'boolean' ? { accepts_offers: raw.accepts_offers } : {}),
    ...('price_per' in raw ? { price_per: typeof raw.price_per === 'string' && raw.price_per !== '' ? raw.price_per : null } : {}),
  };
}

export function extractProducts(value: unknown): LegacyProductLike[] {
  if (!Array.isArray(value)) {
    if (value && typeof value === 'object') {
      const payload = value as Record<string, unknown>;
      if (Array.isArray(payload.data)) {
        return extractProducts(payload.data);
      }

      if (payload.data && typeof payload.data === 'object') {
        return [payload.data as LegacyProductLike];
      }
    }

    return [];
  }

  // Check if this is a grouped response: [{title, data: [products]}, ...]
  const first = value[0] as Record<string, unknown> | undefined;
  if (first && Array.isArray(first.data) && typeof first.title === 'string') {
    return (value as Array<{ data: LegacyProductLike[] }>).flatMap((group) => group.data ?? []);
  }

  return value as LegacyProductLike[];
}
