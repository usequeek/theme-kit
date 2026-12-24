# @usequeek/theme-kit

The runtime a Queek storefront theme is built on: hooks for products, cart, auth
and search, state stores, the page and block renderer, navigation, shared blocks,
and locale strings. A theme is React components and CSS; this kit supplies
everything that talks to Queek. See the
[theme documentation](https://docs.usequeek.com/docs/themes) for how themes work
end to end.

## Requirements

- **Next.js 15 or later (App Router)**, `react` and `react-dom` 19 or later. The
  kit imports `next` itself (links, navigation, server request headers), so it
  runs inside a Next.js app, not in a bare React app.
- `@usequeek/client-sdk` `^0.4.0`, the Queek customer SDK the auth and checkout
  hooks call.
- Node.js 22 or later (the version CI tests on).
- TypeScript with `moduleResolution: bundler` and `jsx: react-jsx`.

## Install

```bash
npm install @usequeek/theme-kit
```

The package ships TypeScript source, not a build. Most modules carry a
`'use client'` directive, and that directive is the whole contract with the
React Server Components boundary; bundlers routinely strip or hoist it when a
library is pre-compiled, which silently turns a client module into a server
one. The consumer transpiles the package instead, so the directives reach the
bundler that enforces them:

```ts
// next.config.ts
export default { transpilePackages: ['@usequeek/theme-kit'] };
```

A vitest setup that renders kit components needs the package inlined
(`server.deps.inline: ['@usequeek/theme-kit']`) so the shipped `.tsx` source is
transformed like first-party code.

## Quickstart

A product list that loads, handles a failed request, links to each product and
adds to the cart:

```tsx
'use client';

import { useCart } from '@usequeek/theme-kit/hooks/use-cart';
import { useHref } from '@usequeek/theme-kit/hooks/use-href';
import { useProducts } from '@usequeek/theme-kit/hooks/use-products';
import { Link } from '@usequeek/theme-kit/navigation';
import { formatMoney } from '@usequeek/theme-kit/utils/format';

export function PopularProducts() {
  const { products, isLoading, error } = useProducts({ limit: 4, sort: 'popular' });
  const { addProduct } = useCart();
  const href = useHref();

  if (isLoading) return <p>Loading…</p>;
  if (error) return <p>We could not load products. Please try again.</p>;

  return (
    <ul>
      {products.map((product) => (
        <li key={product.id}>
          <Link href={href(`/products/${product.slug}`)}>{product.title}</Link>
          <span>{formatMoney(product.pricing.sale_amount, product.currency)}</span>
          <button type="button" onClick={() => addProduct(product)}>
            Add to cart
          </button>
        </li>
      ))}
    </ul>
  );
}
```

The storefront mounts `StorefrontProvider` for every theme, so a theme never
renders it. Hooks called outside it throw an error that says so. In a test or a
script, wrap the component yourself:

```tsx
<StorefrontProvider vendor={vendor} config={config} menus={[]}>
  <PopularProducts />
</StorefrontProvider>
```

## Use

```ts
import { useCart } from '@usequeek/theme-kit/hooks/use-cart';
import type { ThemeModule } from '@usequeek/theme-kit/types/theme';
```

Import the module you need by its deep path. The barrels (`.` and `./client`)
declare the public surface, meaning what a theme is allowed to build against,
but importing through them pulls every client module into one chunk and can
break an app's build.

There is no `exports` map: with source-shipped `.ts`/`.tsx`, an extensionless
wildcard target does not resolve, so subpaths resolve off the filesystem under
`moduleResolution: bundler`. The package therefore has no subpath
encapsulation; what a theme may import is the surface the barrels declare,
checked by `tests/public-surface.test.ts`.

Theme CSS ships with the package: `@usequeek/theme-kit/shared-blocks/core-blocks.css`
(framework-owned blocks), plus per-component CSS next to its component
(`components/variant-picker.css`, `apps/apps.css`).

### Hooks

The hooks that fetch (products, shop, categories, posts, reviews, questions,
related products, product detail) report failure through an `error` field (an
`Error`, or `null`). They never throw and never leave an unhandled rejection, and
they keep the data already on screen. They return `isLoading`, except
`useProductDetail`, which returns `loadingDetail`. In preview, hooks read
`previewData` from the provider and make no request.

| Hook | Module | Returns |
| --- | --- | --- |
| `useProducts(options?)` | `hooks/use-products` | A product list: `{ products, isLoading, error }` |
| `useProductBySlug(slug)` | `hooks/use-products` | One product by slug: `{ product, isLoading, error }` |
| `useProductDetail(listProduct, isOpen, vendorSlug?, locale?)` | `hooks/use-product-detail` | A list product completed with variants and add-ons |
| `useRelatedProducts(slug, limit?, { fallback }?)` | `hooks/use-related-products` | Related products; `fallback` (e.g. `{ sort: 'popular', limit: 9 }`) is read only when none come back |
| `useProductSections({ enabled }?)` | `hooks/use-product-sections` | The catalogue in sections (render `SearchResultsLoading` from `components/search-loading` while it loads); `enabled: false` (a closed search sheet) reads nothing until it turns true |
| `logoSrc(url, variants)` | `utils/image-srcset` | The smallest copy of a store logo tall enough for a 120 px logo box on a 3x screen (`LOGO_MAX_CSS_HEIGHT`); a theme that draws a taller logo must raise it |
| `useShop(options?)` + `useShopParams()` | `hooks/use-shop`, `hooks/use-shop-params` | The shop catalogue page and its URL state |
| `useCollectionParams()` | `hooks/use-collection-params` | Search, sort and page state for a collection page |
| `useCategories(options?)` | `hooks/use-categories` | Categories, flattened |
| `usePosts(options?)` | `hooks/use-posts` | Blog posts |
| `useReviews(block)` | `hooks/use-reviews` | Reviews and the rating summary |
| `useProductQuestions(block)` | `hooks/use-product-questions` | Product questions and answers |
| `useCart()` / `useShopCart(shopId)` | `hooks/use-cart`, `hooks/use-shop-cart` | The cart and its actions; one shop's lines and totals |
| `useAddAppBlockLines(shopId)` | `hooks/use-add-app-block-lines` | Adds the products of an add-to-cart app block: `{ addLines, pending }` |
| `useAuth()` | `hooks/use-auth` | The signed-in customer and sign-in modal controls |
| `useVariantSelection(product, preferredVariantPId?)` | `hooks/use-variant-selection` | Option selection state and the add-to-cart gate; opens on a linked `?variant=` |
| `useSearch(query, products, collections)` | `hooks/use-search` | Instant search over data you hold |
| `useFooterInView(active?)` | `hooks/use-footer-in-view` | True while the page's own `<footer>` is on screen; a card pinned to the bottom hides while it is true |
| `useHref()` | `hooks/use-href` | Builds a store-relative link |
| `useLocales()` | `hooks/use-locales` | The store's languages and the active one |
| `useStorefront()` / `useStorefrontLocale()` / `useThemeStrings()` | `provider` | The store, the request locale, the bound `t` |
| `useProductCount()` | `provider` | `(count) => number \| null`: the product count to print, `null` unless the store turned counts on (`config.display.show_product_counts`, off by default). Print every product count through it and render nothing for `null` |

### Image loading

`ProductMediaFrame` (and `buildMediaFrames`, which marks `MediaFrame.lazy` on every frame after the first) renders a product gallery's
later frames, thumbnails and avatar-sized frames with `loading="lazy"`. Whatever a product page shows first (the first frame, a selected
variant's photo, a modal hero) stays eager, without `fetchPriority="high"` (measured: it made LCP later). `logoSrc` renders the smallest
logo copy that still holds every pixel a 120 px logo box shows on a 3x screen (`LOGO_MAX_CSS_HEIGHT`).

### Cart pricing

`useShopCart(shopId)` and `CartPanelController` also return `pricing`: what the
server charges for exactly the lines on screen (quantity-break and spend-gate
discounts included), or `null`. Amounts are decimal strings as the server sent
them; print them with `formatWireMoney(amount, currency)` (from
`utils/format`) and never compute a discount in a theme. When `pricing` is `null`, print `unit_price x quantity` as
before.

```tsx
const { items, total, pricing } = useShopCart(vendor.id);

items.map((item) => {
  const line = cartLinePricing(pricing, item.id); // from utils/cart-pricing
  return line ? (
    <Fragment key={item.id}>
      {line.list_line_total ? <del>{formatWireMoney(line.list_line_total, currency)}</del> : null}
      <ins>{formatWireMoney(line.line_total, currency)}</ins>
    </Fragment>
  ) : (
    formatMoney(item.unit_price * item.quantity, currency)
  );
});
```

`formatWireMoney` hands the string to Intl untouched and follows the same rule
as `formatMoney`: a whole amount prints without decimals (`₦4,500`), any other
amount prints all of the currency's minor-unit digits (`US$11.50`, KWD `1.250`,
never `US$11.5`), a zero-decimal currency never prints decimals, and an amount
with more digits than the currency has is rounded by Intl. It returns an empty
string for anything that is not a plain decimal (a leading `-` is allowed). The
storefront app's own `formatWireMoney` (numbers, em dash for a missing amount)
prints through these two.

The host app supplies the server pricing once, above every theme, with
`<CartServerPricingProvider value={pricing}>` (`hooks/use-cart-server-pricing`).

### Add-to-cart app blocks

An add-to-cart app block puts the products its app named into the cart with one
press. The storefront reads the block's lines (type `AppBlockAddToCartRead`, from
`types/app-block`), then calls `useAddAppBlockLines(shopId)` and prints ONE notice
from the result. No app code runs, the app never writes to the cart, and no price
is touched: each line is priced like the same product added from its page.

```tsx
const { addLines, pending } = useAddAppBlockLines(vendor.id);

async function onPress(): Promise<void> {
  const result = await addLines(read.lines);
  if (result.complete) {
    notify('added');
  } else {
    // result.outcomes: one { index, status, title, ... } per line, in order
    notifyNotAdded(result.outcomes.filter((outcome) => outcome.status !== 'added'));
  }
}
```

Each line ends as `added`, `customise` (any required add-on group, pack groups
included, or required line text: the shopper must choose on the product page),
`variant_required`, `unavailable` (gone, inactive, `in_stock` false, another
store; the quantity is never compared with stock, which checkout enforces), `failed` (the
product could not be read; retry can help) or `over_limit` (past the 20th line).
A line that is not added never stops the others. Say "added" only when
`complete` is true. The statuses are what the kit can know from the product as
read; it cannot see the host's cart write, so the host keeps handling that
write's own answers.

While a press is pending, an `addLines` call with the same lines in the same
order returns the pending result and adds nothing, so a double click adds the
pack once; a different pack runs on its own (also disable the button on
`pending`). A malformed entry in `lines` is `failed`, and a throw while handling
one line never loses the outcomes of the others.

Limits: a line's `properties` are not written to the cart in this version (an app
claim or other app text never reaches the line). The outcome carries
`properties_dropped` and the result `propertiesDropped` (true when an added line
had some), so the renderer can say so. Products are read fresh on every press.
`addItemWithAddons` takes an optional fifth argument `{ silent: true }` that
suppresses its toasts, and now returns `'added' | 'variant_required' |
'text_required'`.

## Errors

Requests go through one place (`sdk/client.ts`). A non-2xx answer throws
`ApiRequestError`, a request that outlives its budget throws `ApiTimeoutError`.
Branch on `code`, never on the message:

| Field | Meaning |
| --- | --- |
| `code` | `unauthenticated` (401), `forbidden` (403), `not_found` (404), `rate_limited` (429), `client_error` (other 4xx), `server_error` (5xx), `timeout` |
| `status`, `url` | The HTTP status and the full request URL (`ApiRequestError` only) |
| `retryable` | `true` for 429, 5xx and timeouts. The kit never retries a write on its own: a timed-out POST may already have reached the API. |
| `requestId` | The API's `x-request-id`, for a support ticket |
| `retryAfterSeconds` | The API's `Retry-After`, when it sent one |
| `detail` | The API's own error message, when its body carried one |
| `cause` | The original `DOMException` (`ApiTimeoutError` only) |

Messages never include the query string, so search terms stay out of logs.
Server-side fetchers that must render "not found" for a missing resource use
`swallowNotFound`, which returns `null` for a 404 and rethrows everything else,
so an API outage never shows as a missing page.

## Configuration (storefront host)

Themes set none of these; the storefront host does.

| Variable | Used for |
| --- | --- |
| `QUEEK_API_URL` (or `NEXT_PUBLIC_QUEEK_API_URL`) | Origin of the Queek API for server-side reads. Without it the kit falls back to `http://127.0.0.1:8000/api/v1` and warns once in production builds. |
| `NEXT_PUBLIC_QUEEK_AUTH_URL` | Origin of the sign-in service (default `https://auth.usequeek.com`). |
| `STOREFRONT_DOMAIN` | The primary store domain: stores live at `{slug}.<domain>` and the URLs the storefront emits use it (default `queek.com.ng`). |
| `STOREFRONT_LEGACY_DOMAINS` | Comma list of former store domains that still resolve a store (e.g. `queek.com.ng` after a move). The host app redirects them to the primary domain; the kit names the primary one in canonical URLs. Unset = none. |
| `CUSTOM_DOMAIN_VENDOR_MAP` | JSON object mapping a custom domain to a store slug. |

Browser requests are always same-origin (`/api/v1/client/*`), so the host needs
a rewrite from that path to the API. The browser never learns the API origin.

### Editor preview

A host that lets the merchant dashboard preview a store passes the dashboard's
origin to the bridge. The preview takes messages from the listed origins only
(local dev servers are allowed outside production):

```tsx
<EditModeBridge editorOrigins={['https://dashboard.usequeek.com']} />
```

## Theme strings

The kit's UI-string mechanism (`strings/theme-strings.ts`; pure, with no
`next/*` and no React). A theme or provider that passes nothing renders in
English. See also [Translating your theme](https://docs.usequeek.com/docs/themes/translations).

- **Authoring contract.** `t(dictionaries, key, vars?, locale?)`: dot-path
  lookup (`cart.title`), `{var}` interpolation (`{{`/`}}` escape to literal
  braces; a missing var keeps its `{placeholder}`), CLDR plurals via
  `Intl.PluralRules` — a key holding `{ one, two, few, many, other }`
  (nested, or flat `key.one` … `key.other` suffix keys) selects by
  `vars.count`, defaulting to `other`. Locale-aware `formatThemeNumber`,
  `formatThemeDate` and `formatThemeMoney` replace hardcoded `en-GB`
  formatting; an unknown locale falls back to English. Keys are dotted
  lowercase `scope.thing.state`, max **40 chars**; values max **1000 chars**.
  Merchant overrides are stored as `<theme-slug>.<key>` in a 64-character
  field, so the key budget leaves 23 chars for the slug plus the dot.
- **Two surfaces.** Server (provider-free): the host supplies per-locale
  loaders and calls
  `createThemeStrings({ locale, loaders })` — `{ override, theme, core }`,
  each `(locale) => Promise<dict | null>` — usually a per-locale dynamic
  `import()` with a try/catch returning null when the file is absent — then
  passes the bound `t` via props/closure. A throwing loader simply drops
  out of the chain.
  Client: `<StorefrontProvider strings={…}>` (optional, no-op when absent)
  plus `useThemeStrings()` returning the same bound `t`; works inside
  `ThemeMount`. The kit ships `locales/en.default.json` (cart, checkout,
  auth, blog) as the last-resort English default.
- **Fallback.** Ordered dictionaries (merchant override → host-loaded
  locale dictionaries → `manifest.strings` → kit core English default);
  first hit wins. The last fallback is the English default *value* —
  never the raw key, never "translation missing". Absent everywhere
  renders `""` (and warns once per key in development only — an empty
  string would otherwise leak internal key names into the UI).
- **Theme English travels with the theme.** A theme ships its own English
  defaults in its manifest: `import strings from './locales/en.default.json'`
  inside the theme, then `manifest: { …, strings }` (`ThemeManifest.strings`,
  ENGLISH ONLY — never other locales). `useThemeStrings()` layers it
  between the host's `strings` prop and the kit core English, so hosts that
  mount a theme with no `strings` (e.g. theme previews) still render the
  theme's English with zero host cooperation. Host dictionaries always win
  where present; keys missing there fall back to manifest English, never
  to `""`.
- **Per-locale loading.** `createThemeStrings` reads ONLY the active
  locale's dictionaries, and the host passes ONLY that locale to the
  provider — other `{lang}.json` files never enter the client bundle.
  Only `locales/en.default.json` may be statically imported (by
  `strings/theme-strings.ts` itself); every other locale arrives via the
  host's dynamic `import()` per locale.
- **Typed keys (optional, compile-time).** A theme opts in per call site —
  untyped `t(key)` callers keep compiling unchanged.
  `ThemeStringKey<typeof strings>` derives the key union from the theme's
  English dictionary object (nested objects flatten to dotted keys, a
  plural map counts as ONE key, flat literal dotted keys stay one key),
  and `createThemeT` binds it to any `t`:

  ```ts
  import enDefault from './locales/en.default.json';
  import { createThemeT } from '@usequeek/theme-kit/strings/theme-strings';

  const { t } = await createThemeStrings({ locale });
  const tt = createThemeT<typeof enDefault>(t); // server …
  // … or client: const tt = createThemeT<typeof enDefault>(useThemeStrings());
  tt('cart.title'); // ok
  // tt('cart.titl'); // type error — typo keys fail, valid keys pass
  ```

- **Pseudo-locale QA (dev/test only, never shipped).**
  `pseudoLocalize(dictionary, options?)`
  (`strings/pseudo-locale.ts`, pure: no `next/*`, no React) returns a
  pseudo dictionary with identical keys and plural-map shape — every
  value accent-mapped, ~30% longer, wrapped in `[!! … !!]` markers —
  while `{placeholders}` and `{{`/`}}` escapes pass through and keys are
  never touched. Use it two ways. As a dev-only locale, mount with the
  pseudo dictionary as the `strings` prop: everything that went through
  `t()` renders pseudo, so any text that remains plain English next to
  pseudo text is a hard-coded (un-wrapped) string. In tests, render with
  the pseudo dictionary and run the English-leak scan over the HTML:

  ```tsx
  import { pseudoLocalize, assertNoEnglishLeak } from '@usequeek/theme-kit/strings/pseudo-locale';

  const pseudo = pseudoLocalize(enDefault, { rtl: true }); // spot-check RTL too
  const html = renderToStaticMarkup(
    <StorefrontProvider vendor={…} config={…} menus={[]} strings={pseudo}>
      <MySection />
    </StorefrontProvider>,
  );
  assertNoEnglishLeak(html, { allowlist: ['Queek'] }); // throws on any plain-English node
  ```

  `findEnglishLeaks(html, { allowlist, includeAttributes })` returns the
  offending node texts instead of throwing; the scan covers visible text
  nodes plus `aria-label`/`placeholder`/`title`/`alt` (opt out with
  `includeAttributes: false`). Pseudo dictionaries are built on demand
  in dev/test and never enter a client bundle.

## Locale-aware dates, numbers and relative time

Dates, counts, money and relative time follow the SHOPPER's language, and
English reads the way the STORE's country writes it: a US store prints
`Oct 2, 2026` and `$11.50`, a Nigerian store `2 Oct 2026` and `₦5,000`, a
British one `2 Oct 2026` and `£8`. No country is ever assumed: with nothing to
go on the kit prints neutral English (`en`) in UTC.

- **One mapping.** `resolveIntlLocale(locale, region?)` (`utils/locale.ts`,
  pure: no `next/*`, no React) is the single canonical storefront-code →
  Intl-locale mapping every formatter goes through. English takes the region
  its code names (`en-GB` stays `en-GB`), else `region`, else neutral `en`;
  missing/invalid codes are English; everything else passes through (`fr`,
  `ar`, `pt-BR`, `zh-CN`, `yo`, `ha`, `sw`, …). A region English is not
  formatted in natively on both the server (Node 22) and the browser reads as
  `en` too, so the two never print differently (hydration).
  `resolveSupportedLocale` falls back to English in the same region when the
  runtime's ICU lacks a locale — formatting never throws.
- **Where the region comes from.** Dates: `storeRegion(store)`, the store's
  `country_code`, else its currency's home. Money: the currency's home
  (`currencyRegion`: USD → US, NGN → NG; none for EUR and the X-codes), so a
  store's own currency prints its bare local sign; an `en-GB` reader still
  sees `US$5`. So pass money formatters the storefront locale
  (`useStorefrontLocale()`), never the store's display tag: `en-US` there would
  print a naira market price as `NGN 5,000`. Zone: `storeTimeZone(store)`, the
  store's `timezone`, else UTC.
- **What themes call.** In a client component, `useStoreDisplayFormat()`
  (`provider`) returns `{ locale, timeZone }` for this store; pass them to
  `formatShopperDate(value, locale, options?, timeZone)`, or to
  `formatThemeDate(value, locale, { ...options, timeZone })`. On the server,
  `storeDisplayFormat(requestLocale, profile)` gives the same answer from the
  same profile, so the server render and the browser agree. Siblings:
  `formatThemeNumber`, `formatThemeMoney`, and
  `formatThemeRelativeTime(-1, 'day', locale)` (`hier`, `أمس`, `ontem`, …,
  `numeric: 'auto'`). `formatThemeMoney` uses the currency's default
  decimals (`₦5,000.00`); `formatMoney` drops them from a whole amount
  (`₦5,000`) and otherwise prints all of them (`₦0.28`, `$11.50`).
  `formatCount`/`formatMoney` take an optional locale. `PostMeta`, the
  reviews and Q&A blocks and date metafields read the store's format.
- **Fallbacks.** Unknown locale → English in the store's region; no region →
  neutral `en`; no zone → UTC; invalid date → `''`; minimal-ICU runtimes
  render English rather than throwing.
- **Plural selection stays separate.** `canonicalThemeLocale`
  (`strings/theme-strings.ts`) is for `t()` plural selection ONLY: it returns
  a bare `'en'` tag with no region. Never pass it to a date, number, money or
  relative-time formatter — formatters use `resolveIntlLocale` instead.

```tsx
import { useStoreDisplayFormat } from '@usequeek/theme-kit/provider';
import { formatShopperDate } from '@usequeek/theme-kit/utils/format';

const { locale, timeZone } = useStoreDisplayFormat();
formatShopperDate(post.published_at, locale, { year: 'numeric', month: 'long', day: 'numeric' }, timeZone);
// US store → "October 2, 2026" · Nigerian store → "2 October 2026" · fr → "2 octobre 2026"
```

## Consumers

- **Queek storefronts** install this package from npm
  (`"@usequeek/theme-kit": "^x.y.z"`) and transpile it via
  `transpilePackages`.
- **Theme developers** start from
  [`usequeek/theme-starter`](https://github.com/usequeek/theme-starter), which
  builds against this package.

## Custom data: metafields & metaobjects

Product pages receive custom data already resolved — never fetch it:

```tsx
import { ProductMetafields } from '@usequeek/theme-kit/components/product-metafields';
import type { ProductPageProps } from '@usequeek/theme-kit/types/theme';

export default function ProductPage({ product, metafieldDefinitions }: ProductPageProps) {
  return <ProductMetafields product={product} definitions={metafieldDefinitions} />;
}
```

- MUST: place `<ProductMetafields product definitions={metafieldDefinitions} />`
  on the product page. `product.metafields` (`types/product.ts`) arrives as
  presented values — a scalar, scalar list, `MetaobjectEntry`, or
  `MetaobjectEntry[]`; labels come via `metafieldDefinitions` (unknown keys
  fall back to a humanised key). The component renders nothing when there is
  nothing visible to show.
- MAY: compose your own layout with the exported `EntryCard` and `renderValue`
  from the same module instead of placing the section.
- Collections, blog posts and product variants carry custom fields too. Each
  arrives as `metafields` on the resource — `collection.metafields`,
  `post.metafields` (blog posts only, `type=post`; pages, galleries and policies
  carry none) and `variant.metafields` (inside `product.variants`) — keyed
  `namespace.key` (`custom.fabric`), always an object (`{}` when none), and only
  with the definitions the merchant marked storefront-visible. A new definition
  is private until the merchant makes it visible, so a value you cannot see is
  not an error. Labels come from the page's definitions: `metafieldDefinitions`
  on the collection and post pages (`CollectionPageProps`, `PostPageProps`),
  `variantMetafieldDefinitions` on the product page. Place the matching section
  (all optional props, every one renders nothing when there is nothing visible):

  ```tsx
  <CollectionMetafields collection={collection} definitions={metafieldDefinitions} />
  <PostMetafields post={post} definitions={metafieldDefinitions} />
  <VariantMetafields variant={selectedVariant} definitions={variantMetafieldDefinitions} />
  // or any owner through the one component behind them:
  <Metafields owner="collection" metafields={collection.metafields} definitions={metafieldDefinitions} />
  ```

  `owner` is `'product' | 'variant' | 'collection' | 'post'`. All owners emit the
  same `core-metafields*` classes, so the styling you wrote for the product
  section already covers them; off the product the root also carries
  `core-metafields--collection` / `--post` / `--variant` for owner-specific
  rules. Definitions are found under the value's own `namespace.key` handle, or
  under the bare key for a map keyed that way.
- Style only: the section emits `core-metafields*` classes (`core-metafields`,
  `__field`, `__label`, `__value`, `__text`, `__link`, `__image`, `__pre`,
  `__list`, `__list-item`, `__entry-card`, `__entry-title`, `__entry-field`,
  `__entry-field-label`, `__entry-field-value`, `__entry-grid`);
  `DefaultMetaobjectPage` emits `core-metaobject-page*`. No kit CSS ships for
  these — style them in your theme.
- The `metaobjects` section block (`shared-blocks/metaobjects`,
  framework-owned) renders a merchant-picked type's entries when the page
  supplies its data; it emits `core-block-metaobjects` with `--grid`/`--list`
  modifiers, `core-block-metaobjects__list` with `--grid`/`--list` variants,
  plus `__title` and `__card-link`. Never re-implement it — style the classes.
- Optional entry pages: provide `pages.Metaobject: FC<MetaobjectPageProps>`
  (`entry` plus `definition { type; name; fields: [{ key; name; type }] }`).
  When absent, core `DefaultMetaobjectPage`
  (`components/default-metaobject-page`) is used.
- Dynamic sources (`$source` refs) resolve server-side; block data always
  reaches the theme as literals — nothing to handle.

## App blocks slot

Product pages render merchant-placed app blocks through the slot — never app
code:

```tsx
import { AppBlocks } from '@usequeek/theme-kit/apps';

export default function ProductPage({ product }: ProductPageProps) {
  return <AppBlocks target="product" productId={product.slug} />;
}
```

- MUST: place `<AppBlocks target="product" productId={...} />` on the
  product page. `target` is product-only: no other slot exists.
  `productId` scopes availability reads and deep links to the shown product;
  omit `vendorSlug` (the host resolves the store itself).
- The host registers its placement component once through `AppBlocksProvider`
  (`renderBlocks`); the slot renders whatever the host registered, or nothing
  when no provider is mounted — never an error, never a shifted layout.
- Empty and error states render nothing: a store with no placements ships no
  markup and fires no request; a slow or dead app collapses to its fallback
  and never breaks the page. No app HTML/JS ever reaches the theme — blocks
  are Queek-rendered primitives (date/time/select) plus a deep-link CTA.
- Style only: blocks emit `core-app-block` with `__title`, `__description`,
  `__box`, `__skeleton*`, `__fallback*`, `__field`, `__label`, `__input`,
  `__slots`/`__slot`, `__empty`, `__cta`, `__retry` and `__image` hooks. No
  kit CSS ships for these — style them in your theme.

## Attribution: Powered by Queek

Every theme footer renders the core-owned attribution link:

```tsx
import { PoweredByQueek } from '@usequeek/theme-kit/components/powered-by-queek';

export default function Footer() {
  return (
    <footer>
      {/* ... */}
      <PoweredByQueek />
    </footer>
  );
}
```

- MUST: place `<PoweredByQueek />` on every footer variant (`footers/*.tsx`,
  or `footer.tsx` where a theme has no `footers/` dir). The placement and
  spacing are the theme's — the component is the content, the footer owns
  where it sits. The `theme/footer-shows-powered-by` rule of `npm run check`
  ([checks reference](https://docs.usequeek.com/docs/themes/checks)) enforces
  this, so a theme cannot ship without it.
- Style only: the link emits `core-powered-by` with a
  `core-powered-by__brand` hook on the `Queek` wordmark; an optional
  `className` passthrough lets a footer position it (e.g.
  `<PoweredByQueek className="my-footer__powered" />`). It goes on the link
  itself and styles it; to position the credit in the footer row, style
  `.core-powered-by-group`, the one element `PoweredByQueek` renders (an
  inline-flex `span`), so a footer row keeps its child count. Style the
  `core-powered-by` classes in your theme.
- The same group holds the shopper's cookie preferences button
  (`core-consent-link`), shown only when the store uses analytics or an ad
  pixel, the shopper has chosen, and the browser does not send Global Privacy
  Control. It is how a shopper withdraws consent, so a footer cannot opt out of
  it. The kit ships a neutral style for the group and the button (no
  positioning, logical properties); restyle `core-consent-link` in your
  `theme.css` if the footer needs it. The label is the string
  `consent.preferences`.
- The href (`https://usequeek.com/business`), `target="_blank"` and
  `rel="noopener noreferrer"` are the contract — never re-implement the
  markup by hand. The href is tagged for attribution by `poweredByQueekUrl`
  (`utm_source=powered_by&utm_medium=storefront&utm_campaign=<store slug>`,
  campaign omitted when the store has no slug); the component reads the slug
  from the storefront context, so themes pass nothing.
- A merchant may hide the credit: the component hides itself when
  `config.display.show_powered_by` is `false` (on by default, so a store that
  never saved the setting shows it). A theme places `<PoweredByQueek />` and
  reads nothing. `hidden` (default false) is the same switch from a prop. Neither
  hides the cookie preferences button.

## Cookie consent

A store that uses Google Analytics or an ad pixel asks its shoppers for
consent, and the shopper can change their mind from the footer. The state and
the footer control live in the kit so every theme gets them:

- `ConsentPreferencesLink` (`@usequeek/theme-kit/apps/consent-preferences-link`)
  is the footer button. `PoweredByQueek` renders it, so a theme places nothing.
  It renders only when the store offers a consent category, the shopper has
  answered every question the store asks, and the browser does not send Global
  Privacy Control. A click forgets this store's choice and brings the banner
  back. It renders nothing on the server, without a provider, and for a store
  with no consent category. The label is `consent.preferences`.
- `useAnalyticsConsent(vendorId)` (`.../apps/use-analytics-consent`) returns
  `{ decision, marketing, gpc, decide, reset }`. `decision` (analytics) and
  `marketing` are `null` until the shopper has chosen, `gpc` is true when the
  browser sends Global Privacy Control (both decisions then read `false`).
  The record is kept in `localStorage` per store, so stores that share an origin
  never share a choice. `readStoredMarketingConsent(vendorId)` reads the stored
  marketing decision without React.
- `consentOffers(config)`, `buildConsentOffers(gaId, pixels)` and
  `consentPending(offers, decision, marketing)` (`.../apps/consent-offers`,
  pure and server-safe) say which categories the store uses and whether a
  question is still open. `resolveGaId` and `resolveAdPixelIds` validate the
  ids from `config.apps.analytics` (the patterns are exported too); an id that
  fails its pattern counts as not set.

`config.apps.consent_banner` (typed in `types/vendor.ts`) carries the store's own `message` (replaces the banner's lead sentence) and `show` (`required` or `everywhere`); the storefront reads them.

`ConsentRegimeProvider` (`.../apps/use-analytics-consent`) takes `required`. The storefront sets it per request (the
visitor's country, the store's own `show` setting). Without it every shopper must answer. With `required={false}` a shopper
with no stored answer reads as granted for both categories (nothing is written to the record), Global Privacy Control still
reads as declined, and `reset()` does not delete the stored answer: it marks the question reopened (`decision` and
`marketing` read `null`) until `decide()` runs. The footer link therefore shows in that region and reopens the banner.

Style the button through `core-consent-link`; the kit ships a neutral style.

## Locales

Customer-facing reads accept `?locale=<code>` and answer translated text
(unknown/unpublished locale → source text, no error). The kit forwards the
request locale on every catalogue/content transport, server and browser:

- Server: `createServerStoreClient().get()` reads the incoming request's
  `x-queek-locale` header (set by the storefront proxy for published
  non-primary locales only — absent on the primary), appends `locale=<code>`
  to the API URL, and suffixes every cache tag with `:locale:<code>` so
  locales never share a cache entry. `fetchShopPrefetch`, `fetchCollections`,
  `fetchCollection` and `fetchCollectionProducts` take the same behaviour plus
  an optional explicit override. No header → byte-identical requests and tags.
- Browser: `StorefrontProvider` takes an optional `locale` prop (the host
  passes its request header through) and `useStorefrontLocale()` exposes it.
  `useShop`, `useProducts`/`useProductBySlug`, `useRelatedProducts`,
  `useProductSections`, `useCategories`, `usePosts`, `useReviews`,
  `useProductQuestions` and `useProductDetail` send `?locale=` when it is set
  and key their client caches by it. No prop → unchanged.

What this means for themes: nothing to handle for the content itself. Never
read the header and never append `locale` yourself — locale routing and
`basePath` prefixing are core-owned in the storefront, and links built from
`basePath` keep their locale prefix with zero theme changes. To let shoppers
change language, place the kit's `LanguageSwitcher` (next section); do not
build your own URL logic.

## Language switcher

A store can serve several languages. Its default language lives at the store
root; every other language, English included when it is not the default, lives
under its bare lower-case code (`/fr`, `/en`, `/zh-cn`). Changing language
keeps the page, the query string and the hash.

```tsx
import { LanguageSwitcher } from '@usequeek/theme-kit/components/language-switcher';

<LanguageSwitcher variant="menu" />                  // button + popover (sheet on phones) — recommended
<LanguageSwitcher variant="menu" side="top" />       // a footer: opens upward
<LanguageSwitcher variant="inline-list" />           // every language as a link (footer, up to four)
<LanguageSwitcher />                                 // native <select> — legacy
```

Place it unconditionally, in the header or the footer: it renders nothing on a
single-language store, outside a storefront, and until the host passes the
store's languages.

| Prop | Default | |
| --- | --- | --- |
| `className` | | Extra class on the root, to position or restyle it. |
| `variant` | `'select'` | `'menu'`: a trigger button and a list of language links (below). `'inline-list'`: a link per language that wraps on narrow screens. `'select'`: one native dropdown, **legacy** — it works, but its open list is the operating system's menu and cannot be styled; prefer `menu`. |
| `side` | `'bottom'` | `menu` only. `'top'` opens above the trigger, for footers. Flips by itself when the preferred side does not fit. |
| `align` | `'end'` | `menu` only. Line the popover up with the trigger's inline `'end'` or `'start'` edge (mirrors in right-to-left). Flips and shifts to stay inside the viewport. |
| `showNativeName` | `true` | Label languages in their own language (`Français`) instead of English (`French`). |
| `showCode` | `false` | Show the language code (`FR`) next to the name. |
| `children` | | Render-prop `(state) => ReactNode`: replaces the default control entirely (never called on a single-language store). `state` is `useLocales()` plus `label`, `labelFor(locale)`, `displayName(locale)`, `open` and `setOpen`. |

### The `menu` variant

A real `<button>` opens a list of language **links** (`<a href>` built from the
current page, so open-in-new-tab and copy-link work). On screens wider than
640px it is a popover under the trigger; below 640px it becomes a bottom sheet
with a scrim, safe-area padding, and page scroll locked while it is open. The
wide/narrow layout switch is CSS only (one media query), so the markup is the
same on both and server and client agree; JavaScript only consults the media
query while the menu opens, to lock scroll and to place the popover.
With more than four languages in a footer, use `menu` with `side="top"` rather
than `inline-list`. 2 to 20 languages are fine: the list scrolls past about
eight rows, and a long list can use two columns on wide screens (below).

It is the *disclosure* pattern, not a listbox, because choosing an item
navigates: the button has `aria-expanded` and `aria-controls` and the name
"Language: English"; the list is a `<ul>` labelled by its title; the current
language's link has `aria-current="true"`; there are no `option` roles.

| Key | |
| --- | --- |
| Enter, Space, ArrowDown on the button | Open, focus on the current language |
| ArrowUp on the button | Open, focus on the last language |
| ArrowDown / ArrowUp in the list | Next / previous link (wraps) |
| Home / End | First / last link |
| Typing letters | Jump to the language whose name or code starts with them (500 ms buffer) |
| Enter on a link | Follow it (native); Space does the same |
| Escape | Close and return focus to the button |
| Tab | Close the menu |
| Click outside, scrim tap | Close |

Only the focused link is in the tab order (roving tabindex), so Tab leaves the
list and closes it. Choosing a language closes the menu, returns focus to the
button and navigates (a modified click — new tab, copy link — is left to the
browser). Motion respects `prefers-reduced-motion` (an 80 ms fade only).

**Styling surface.** Every part has a class and a `data-part` attribute; the
root also carries state attributes:

| Part | Class | `data-part` |
| --- | --- | --- |
| Root | `qn-lang qn-lang--menu` | `data-qn-language-switcher`, `data-variant="menu"` |
| Trigger button | `qn-lang__trigger` | `trigger` |
| Trigger name / code / chevron | `qn-lang__trigger-label` / `__trigger-code` / `__chevron` | `trigger-label` / `trigger-code` / `chevron` |
| Scrim (sheet) | `qn-lang__scrim` | `scrim` |
| Popover / sheet | `qn-lang__popover` | `popover` |
| Sheet grabber | `qn-lang__handle` | `handle` |
| Group label | `qn-lang__title` | `title` |
| List / item | `qn-lang__options` / `__item` | `list` / `item` |
| Link (current: `aria-current="true"`, `data-current="true"`) | `qn-lang__option` | `option` |
| Name / code / current marker | `qn-lang__name` / `__code` / `__mark` | `name` / `code` / `mark` |

Root attributes: `data-state="open|closed"`, `data-side="bottom|top"`,
`data-align="start|end"`, `data-mode="popover|sheet"` (while open),
`data-count="<n>"`, `data-many="true"` (more than ten languages),
`data-show-code="true"`. The code spans are always rendered and hidden by
default, so a theme can show a code-only trigger with
`.my-header [data-part='trigger-label'] { display: none }` plus
`.my-header [data-part='trigger-code'] { display: inline }`.

| Variable | Default | Controls |
| --- | --- | --- |
| `--qn-lang-surface` | `--qn-surface` | popover / sheet background |
| `--qn-lang-ink` | `--qn-text` | text colour |
| `--qn-lang-muted` | `--qn-text-muted` | title and code colour |
| `--qn-lang-border` | `--qn-border` | hairlines |
| `--qn-lang-radius` | `--qn-radius-md` (8px) | trigger / popover corners |
| `--qn-lang-item-radius` | `--qn-radius-sm` (6px) | link corners |
| `--qn-lang-item-hover` / `--qn-lang-current-bg` | 6% ink / none | hover and current-link backgrounds |
| `--qn-lang-accent` | `--qn-accent` | current marker colour |
| `--qn-lang-focus` | `--qn-focus` | focus ring |
| `--qn-lang-shadow` | subtle | popover shadow |
| `--qn-lang-row-height` / `--qn-lang-sheet-row-height` | 44px / 52px | link height (popover / sheet) |
| `--qn-lang-gap` / `--qn-lang-pad` | 0 / 4px | space between links / inside the popover |
| `--qn-lang-offset` | 8px | gap between trigger and popover |
| `--qn-lang-popover-width` | 240px | popover width |
| `--qn-lang-many-width` / `--qn-lang-many-columns` | popover width / 1 | width and columns when `data-many="true"` (set `--qn-lang-many-columns: 2` and a wider width for two columns) |
| `--qn-lang-list-max` | 8.5 rows | height at which the list scrolls |
| `--qn-lang-sheet-radius` | 16px | sheet top corners |
| `--qn-lang-scrim` | 40% black | scrim colour |
| `--qn-lang-z` | 50 | z-index |
| `--qn-lang-duration` / `--qn-lang-ease` | 160ms / ease-out curve | open motion |

Each variable falls back to the matching `--qn-*` token, then a neutral
value, and is never set by the kit itself — set it on the root, on an
ancestor, or on `:root`. The sheet breakpoint (640px) is fixed.

Restyling recipe — no override of internals needed:

```css
.site-header [data-qn-language-switcher] {
  --qn-lang-surface: #f3f0e9;
  --qn-lang-ink: #1b2029;
  --qn-lang-radius: 0;
  --qn-lang-item-radius: 0;
  --qn-lang-popover-width: 280px;
  --qn-lang-sheet-radius: 0;
  --qn-lang-duration: 120ms;
}
.site-header [data-part='trigger'] { border: 0; letter-spacing: 0.12em; text-transform: uppercase; }
.site-header [data-part='option'][aria-current='true'] { font-style: italic; }
```

**Tell the storefront the theme places it.** Set `languageSwitcher: 'theme'` in
the theme manifest. Without it the storefront keeps rendering its own floating
language control next to yours; with it the storefront renders none and the
shopper sees exactly one.

```ts
// in the theme module
manifest: { /* … */ languageSwitcher: 'theme' }   // ThemeManifest.languageSwitcher
```

**Fully custom markup.** `useLocales()` (from
`@usequeek/theme-kit/hooks/use-locales`) returns:

| Field | |
| --- | --- |
| `locales` | The store's languages, default first. One entry, or none, on a single-language store. |
| `active` | The language the page renders in. |
| `defaultLocale` | The language served at the store root. |
| `hasMultiple` | `locales.length > 1`. |
| `hrefFor(locale)` | The current page in another language (takes a row or a code), e.g. `/fr/shop?sort=new`. The first render carries no query string or hash, so server and client markup match; they are added right after mount. |
| `switchTo(locale)` | Navigate to it, reading the live query string and hash. Use it for `onClick`/`onChange`. |

Each language is `{ locale, name, native_name, is_primary, is_default,
path_prefix, hreflang, html_lang, dir }`. Use `lang={l.html_lang}` and
`dir={l.dir}` on a label written in that language. The pure URL rules are also
exported (`localeHref`, `normalizeStoreLocales`, `defaultStoreLocale`,
`resolveActiveLocale` from `@usequeek/theme-kit/utils/locale-switch`).

**Strings.** `language.label` ("Language") names the control and
`language.named` ("Language: {name}") names the select and the current
language. Both are kit core strings with English defaults; a theme can
override them in its manifest `strings`, and merchants and translators in
their locale packs.

**Styling.** The default control reads only these tokens, each with a neutral
fallback, and uses logical properties, so it mirrors in right-to-left
storefronts and sits in a header or footer unstyled:

| Token | Used for | Fallback |
| --- | --- | --- |
| `--qn-text` | text and icon colour | inherited |
| `--qn-border` | select border | 22% of the text colour |
| `--qn-border-strong` | select border on hover | the text colour |
| `--qn-surface` | select background | transparent |
| `--qn-radius-sm` | corner radius | `6px` |
| `--qn-focus` | focus ring | the text colour |

Class names for deeper overrides: `qn-lang`, `qn-lang--select`,
`qn-lang--inline-list`, `qn-lang__select`, `qn-lang__list`, `qn-lang__link`.
Targets are at least 44px. The root carries `data-qn-language-switcher`.

**Host side.** The host passes the store's languages to
`StorefrontProvider` as the optional `locales` prop (the rows as it already
holds them; extra fields are ignored, and a row without `is_default` falls
back to `is_primary`). `basePath` must already carry the active language
prefix, as in the Locales section. No prop, or one language: no switcher, and
everything behaves as before.

## Links and navigation

```ts
import { Link, useRouter, usePathname } from '@usequeek/theme-kit/navigation';
```

A theme links and navigates through these, never through `next/link` or
`next/navigation`. Which framework runs the storefront is Queek's decision, so
the kit is the one place that knows it, and a framework change is a kit
release, not an update to every theme. `Link` is an `<a>` that moves inside the
store without a full page load (`href`, `prefetch`, `replace`, plus any anchor
attribute); `useRouter()` gives `push`, `replace`, `back` and `refresh`;
`usePathname()` returns the current path. `npm run check` in the theme starter rejects a
theme that imports `next`.

## Boundary

The kit never imports a host app or any theme. The reverse rule holds for the
framework: the kit may import `next`, a theme may not.

## Develop

```bash
npm ci
npm run typecheck       # tsc --noEmit
npm test                # public-text check, then vitest run
npm run verify-package  # pack current source, typecheck a real theme against it
```

`verify-package` packs the current source and typechecks a real theme against
it from a sandbox, so a break that only external consumers would see (for
example a module relying on the global `JSX` namespace, which React 19 removed)
fails here instead of after publishing.

## Versioning

The kit is pre-1.0 (`0.x`). A change to the surface the barrels declare that can
break a theme ships in a minor version; patch versions are fixes and
additions. Pin a
minor version (`~0.1.23`) if a theme must not move on its own.

## Release

Publishing runs on tags via `.github/workflows/publish.yml`, through npm
trusted publishing (no stored token), with provenance:

```bash
# 1. Bump version in package.json, commit
# 2. Tag and push the tag. The workflow typechecks, tests, runs verify-package,
#    then `npm publish --provenance --access public`:
git tag vX.Y.Z
git push origin main --tags
```

## Contributing

Open an issue or a pull request at
[usequeek/theme-kit](https://github.com/usequeek/theme-kit). Run `npm run typecheck`
and `npm test` before you push; CI runs both plus `verify-package`. Keep a change
to the public surface small and documented with a JSDoc `@example`.

## Security

The kit holds no secrets and only calls the Queek API's `/client/*` routes (a
guard in `sdk/client.ts` refuses anything else). Customer tokens live in the
browser's `localStorage`. To report a vulnerability, use GitHub's private
vulnerability reporting on this repository rather than a public issue.

## License

MIT, copyright Queekx Technologies LTD. See [LICENSE](./LICENSE).
