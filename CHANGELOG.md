# Changelog

All notable changes to `@usequeek/theme-kit`. See the README for the versioning
policy. Versions before this file started are in the git tags.

## 0.6.0-liquid.18 - 2026-12-25 (prerelease, dist-tag `liquid`; builds on liquid.17)

### Added

- **`contact` slot in the checkout page layout** (`types/theme.ts`, `components/checkout/default-checkout-shell.tsx`): a storefront may put its own block at the top of the page, where the kit shows who is checking out. Without it nothing changes.

### Changed

- **Signing up asks for an email and nothing else** (`hooks/use-auth-flow.tsx`, `components/auth/auth-email-register-step.tsx`): a right email code on a new address makes the account at once, with no first-name step after it, and the password sign-up form asks for the email and the password only. An API that still needs a first name (before 25/12/26) shows the name step as before, for both ways to sign up.

## 0.6.0-liquid.17 - 2026-12-24 (prerelease, dist-tag `liquid`; builds on liquid.16)

### Changed

- **A product with no photo shows one small picture icon on a plain tile** (`utils/placeholder-resolver.ts`, `components/image.tsx`): the tile is a store-coloured gradient with one outline picture icon (lucide `image`, stroke 1.25) in the middle. The icon is a fixed 36px from a 100px box up, and 40% of the short side below 100px, so it never grows with the slot. The root `<svg>` has no `viewBox` (100% by 100%); a slot wider than 1.5 times its height keeps the labelled tile. The icon's opacity starts at 55 percent and steps up only as far as needed to reach a 3:1 contrast on the store's tile colours (teal 0.75, red/blue/orange 0.65, grey 0.8; light stores stay 0.55). The `<img>` of a placeholder always carries `width` and `height`. The Ruby renderer (`renderer/lib/queek_liquid/placeholder.rb`) mirrors it byte for byte (parity fixture). The blog author avatar and a related post with no image get the same tile (the `shopper-chrome-baseline.json` markup for `related.*` and `meta.*` records it).

## 0.6.0-liquid.15 - 2026-12-23 (prerelease, dist-tag `liquid`; builds on liquid.14)

### Changed

- **`setQuantity` never changes a booked line** (`stores/cart-store.ts`): a line carrying an app claim (`app.<ns>.claim`) holds the quantity its claim covers (the claim's signed `units`: a party of 3 is one line of 3), so a stepper asking for another number is ignored and the store is not written. Asking for zero or less still removes the line, and `removeItem` is unchanged. A line without a claim steps exactly as before. New `isClaimedLine(line)` in `utils/line-properties.ts` is the one test for "is this line a booking".

## 0.6.0-liquid.14 - 2026-12-19 (prerelease, dist-tag `liquid`; builds on liquid.13)

### Changed

- **A whole-page capture draws only its kept area** (`capture-adapter.ts`): snapdom is given `clip` (the page-coordinate window of the kept area) besides the liquid.13 filter, so it never clones, styles or paints what lies outside. Measured on a real 8562 px store home at scale 0.5: 1043–1726 ms whole, 653 ms clipped with the filter; the picture is the same 2000 px. Section captures are unchanged (no clip).

## 0.6.0-liquid.13 - 2026-12-19 (prerelease, dist-tag `liquid`; builds on liquid.12)

### Fixed

- **A page capture waits for, and draws, only the area it keeps** (`page:capture`, the store canvas). A long page (8027 px, 4000 px kept) took 11.4 to 12.2 s per capture on prod: `waitForImages` made every lazy image on the page eager and waited for all of them to load (4 s cap) and then to decode (another 4 s cap), though the 28 below the kept area were never drawn, and the whole page was then cloned and its images embedded before the cut. Now only the images that start within the kept area are made eager, awaited and decoded (`waitForImages(root, capMs, height)`; the others stay lazy), and an element wholly below the area (`outsideArea`, the highest of each branch) is drawn as an empty box of the same size without its subtree (the rasteriser's new `keep` option, snapdom's `filter` with `filterMode: 'hide'`, so nothing above it moves). The kept picture is pixel-identical. A section or page shorter than the cap leaves nothing out and rasterises exactly as before; the caps, the `timeout` / `too_large` / `origin` / `failed` answers and the shopper page never loading the library are unchanged.

## 0.6.0-liquid.12 - 2026-12-18 (prerelease, dist-tag `liquid`; builds on liquid.11)

Enquiry stores and Make an Offer on every theme (the storefront's enquire / offer islands read these).

### Added

- **`purchase_mode`, `negotiable`, `accepts_offers` and `price_per` on `Product` and `LegacyProductLike`**, carried by `normalizeProduct`. The backend always sent them (`Product::sellingFieldsOf`, and `accepts_offers` on single-store reads); the whitelist dropped them, so no theme could tell an enquiry listing from a purchase one. `purchase_mode` is `'enquire'` only for exactly `'enquire'` and `'buy'` for any other value once the key exists; `accepts_offers` is kept only as a boolean (explore and search send none: it stays absent); a payload without any of the keys keeps its exact shape.
- **`offer_submitted` and `enquiry_started` storefront events** (`apps/storefront-events.ts`). `offer_submitted` is Meta `Lead`, `enquiry_started` is Meta `Contact` (the storefront's pixel subscribers); both are GA4 `generate_lead` with currency and value only. Rebuilt from known keys like every event: no customer field reaches a subscriber or `dataLayer`.
- `lockedActionHref` accepts `'offer'` and `'enquire'` (the locked-pages store's confirmation pages for a shopper action started on a themed page).

### Fixed

- **The kit cart refuses a listing sold by enquiry** (`addItemWithAddons`): nothing is added, the shopper gets a toast ("<title> is sold by enquiry: contact the store to buy it.", unless the call is `silent`), and the result is `'enquiry_only'` (`CartAddResult`; `useAddAppBlockLines` reports it as `unavailable`). Until now the React add path put the line in the cart and only the server's checkout refused it.
- **`Toast.tone?: 'error'`** (a refusal is drawn with an alert mark, not the success checkmark); the enquiry refusal uses it. The cart page's "you may also like" row links an enquire listing to its page instead of offering an Add button.

## 0.6.0-liquid.11 - 2026-12-13 (prerelease, dist-tag `liquid`; builds on liquid.10)

### Added

- **Touch mode for the phone canvas** (`?edit=1&elements=1&touch=1`, `isTouchUrl()`). The frame is the phone's screen: no `page:size`, no `section:rects`, no `element:rect`, no wheel forwarding, no hover label, and no `html, body { overflow: hidden }` lock, so the frame scrolls under the finger; `html { touch-action: manipulation }` turns double-tap zoom off (the second tap edits). Select, the second-tap edit and the selected element's outline and tag are unchanged. Without `touch=1` the live frame behaves exactly as before.
- `ready` carries `touch: true` in touch mode (the capability the phone canvas waits for; an older kit's frame has no such key). Desktop `ready` is unchanged.
- **`perf:event {events: [{name, duration, interactionId}]}`** in touch mode: in-frame Event Timing (`PerformanceObserver` type `event`, `durationThreshold` 16) for taps and keys, so INP is measured where the taps land. The longest entry per interaction, at most 20 per message, at most one message per second and only after an interaction, to the listed editor origin only (`startEventTiming()`); nothing where the browser has no Event Timing.

### Fixed

- **A click on an editable element inside a link or a slider never navigates the frame.** The element layer prevented the click's default but let it propagate, so a theme's own delegated click listener that ignores `defaultPrevented` (glow's slider stage, `role="link"`, navigates to the current slide's link) ran on every click, desktop and touch alike; and a click inside the element being edited returned before `preventDefault`. A click on a marked element now stops at the layer (select, start editing, or a caret click inside the edited element), and the `block:click` / `region:click` its wrapper would have sent is posted by the layer instead, once, after `element:click` (same payload, same `'*'` transport; `ActiveBlock` and `ActiveRegion` now build it through the same function).
- **One outline per element: no stale blue box after a re-render.** The hover and the selection each kept their own copy of an element's outline. When a draft re-rendered the selected element, the pointer could reach the new node before the layer found it again: the hover's copy (blue) became the selection's, so the selected element lost its outline when the pointer left and kept a blue one for good once another element was selected. An element now keeps one copy of its own outline while the hover or the selection is on it, and gets it back only when neither is.
- **IME composition** (Gboard, iOS keyboard, CJK): Enter or Esc with `isComposing` or `keyCode 229` (Safari's Enter right after `compositionend`) is the IME's, never a commit or a cancel. Between `compositionstart` and `compositionend` inside the element being edited the kit changes nothing in the DOM: a blur's commit, an `element:deselect` and the tag's re-placement wait for `compositionend` (a blur's commit runs on the next turn if an IME never sends one).

## 0.6.0-liquid.10 - 2026-12-12 (prerelease, dist-tag `liquid`; builds on liquid.9)

### Added

- **Rich text edits in place on the store canvas, formatting kept.** A `richtext` element (a setting printed through `| markdown`, an FAQ answer) now edits after the second click like text does, and commits as markdown in the kit's own grammar (`utils/markdown.tsx` `htmlToMarkdown(root, 'block' | 'inline')`, the inverse of the HTML emitter: paragraphs, line breaks, bold, italic, code, links, lists, headings 1-3, quotes, rules; browser-typed `div`/`b`/`i`/`span`/`&nbsp;` normalise to it). The result is proven by parsing it again: anything that would not come back identical (a table, an image, nested formatting, text the grammar would read as markup, a value over 2000 characters) leaves the element select-only, and an edit that ends up not writable is put back, never cut. Enter starts a paragraph, Ctrl/Cmd+Enter or blur saves, Esc cancels; paste inserts plain text only. Text kinds are unchanged.
- **Theme-level values edit from the page** (footer heading, tagline, copyright, column headings and content; template page titles and subtitles). A mark carrying `data-queek-scope="theme"` on a whitelisted path (`THEME_FIELD_PATH`) is editable without a section index; `element:click` and `field:edit` carry `scope: "theme"` and `index: null` for it (section marks send no `scope`). A non-whitelisted theme path or an unknown scope is selectable only. A theme `field:edit` also carries `before` (the value when editing began) so the dashboard can refuse a stale target.
- A theme element marked `data-queek-unset="1"` shows a theme fallback, not a stored value: its `field:edit` carries `before: ''`, and leaving the text as the fallback sends nothing.
- The editor bridge no longer leaks: `startSectionRects` and `startPageSize` guard their scheduled callbacks against a gone document and `resetSectionRects` / `resetPageSize` now also remove their listeners and observers.
- Edge cases: clearing a field sends `''`; an unset element cleared sends nothing; inline rich text keeps its line breaks (Enter still saves); a multi-line plain paste becomes line breaks (never a silent restore); Chrome's empty `<p><br></p>` leftovers normalise away.
- **Rich text never loses content silently.** `renderMarkdownHtml(markdown, basePath?, { editor: true })` marks a link or image the shopper render refuses as `<span data-qk-refused="link|image">` (without the option the output is byte-identical to before); a field holding one is select-only. A rich element with no block child edits as one inline line (Enter saves). Styled `span`/`font` (bold or italic, as Chrome makes when merging blocks) are refused, not flattened. Drop inserts plain text like paste. A commit that cannot be written back (or is over 2000) restores and sends `field:refused {index, path, scope?, reason: 'unsupported'|'too_long'}`.

## 0.6.0-liquid.9 - 2026-12-11 (prerelease, dist-tag `liquid`; builds on the published liquid.8)

The store canvas release. In one list (details below): the editor bridge answers the dashboard's board (`page:capture`, `page:outline`,
`page:html`, `page:size`, `key`, `wheel`, `section:rects`); `?edit=1&elements=1` adds the element layer (hover and select with a blue
outline and type tag, plain-text editing in place after a second click, `element:click` / `element:rect` / `element:deselect`,
`field:edit`); themes and the framework's own blocks mark what a merchant may edit with `data-queek-field` / `data-queek-kind`
(kinds heading, text, richtext, image, button, link); `section:preview` shows a setting at once; `blocks:set` honours `changed` /
`editing` hints and never re-renders a section under the caret; the live frame is as tall as its page and never scrolls; `ready` goes
to the editor origin only. Includes everything of liquid.8 (the never-throwing storage door).

### Added

- **Instant setting preview** (`section:preview {index, vars, attrs}`, editor origin only): CSS variables (`--name`) and `data-*` attributes land on the section wrapper at once, before the real render; `{clear:true}` removes them, and they remove themselves when the section's markup is replaced. Names and values are allow-listed (no `data-qk-*`, no `url()`/`expression()`).
- `section:preview {index, path, value}`: the dashboard sends the setting itself (it cannot know a theme's variable names); the section wrapper gets `data-queek-setting-<path, dots as dashes>="<value>"` and, for colour, size, alignment, radius or spacing-like paths with a CSS-safe value, `--queek-<path>: <value>`. A theme that reads them shows the change at once; the rest waits for the real render. Settings accumulate until `clear` or the real render. `richtext` is a new element kind (the dashboard edits it as paragraphs); an image or rich-text click never follows the link around it.
- `element:click` carries the element's own `rect {top,left,width,height}` (document CSS px, like `section:rects`); the selected element's box is re-sent as `element:rect {index,path,rect}` (debounced 100 ms, only when it moved; `rect:null` when the element is gone) after a scroll, resize or re-render, so the dashboard can anchor its bar below it; `element:deselect` (editor origin) stops it. The element layer hides the section's raw type label (the storefront's `::after` on a hovered or selected section); the element's own label (Heading, Image...) is the single label.
- **Framework-drawn blocks are marked** (callout title and body, content/default markdown, quote text and cite, button text, image figure and caption, FAQ heading/questions/answers, table headers and cells, titles of reviews, product Q&A and metaobjects), so a section no theme file draws can be selected and edited element by element like a theme's own. `Markdown` takes an optional `field`. `tests/core-block-marks.test.tsx` fails when a framework block prints a merchant text outside its mark, or a new framework block type is not classified.
- **Select, then edit (the order other page builders use)**: the first click on a marked element SELECTS it (1.5 px solid `#3b82f6` outline with a square corner, a solid blue type tag with an icon on its top-left edge, `element:click`; no contenteditable, no text selected). A click on the already-selected element, or a double-click, starts editing: the caret at the pointer, or the word under it. Esc leaves editing, a second Esc deselects and posts `element:deselect` to the dashboard. While editing, `::selection` is a neutral `#b4d5fe` with the inherited text colour, never the theme's accent. A click on a marked element never follows its link.
- **Live frame as tall as its page**: in elements mode `page:size` reports what the body draws (the lowest edge of its non-fixed children, so a frame as tall as its page can shrink again) with no 4000 cap (the cap stays on `page:capture` pictures), again after every layout change (children resizing, DOM changes, late image loads, fonts); `html, body` get `overflow: hidden` so the frame's own document never shows a scrollbar. A theme's `100vh` wrapper inflates that height with the frame; a scroll-driven effect never fires in a page-tall frame (Deluxr's header keeps its top state).
- **Wheel handed up** (elements mode): the live frame's document never scrolls, so `wheel` is posted to the editor origin as `{type:'wheel', deltaX, deltaY, deltaMode, ctrlKey, metaKey, clientX, clientY}` (frame CSS px), the deltas of one animation frame summed into one message, a trackpad pinch (ctrlKey) included; the frame's own wheel default is prevented.
- **Review fixes**: (1) `blocks:set {blocks, changed?:number[], editing?:{index,path}}` is honoured: a section the dashboard did not list as changed, or the one being typed in, keeps its object, so nothing re-renders for it. (2) The words committed by Enter or blur drop the draft that was held back while typing (it carried the old text); Esc or an unchanged blur gives back the element's own children (`<br>`, `<em>`, accent spans), not flattened text. (3) `page:size`, `section:rects` and `element:rect` are debounced with a 500 ms ceiling, so a page animating its layout still reports. (4) `ready` goes to the listed editor origin(s), never `'*'`; only `host=native` (the mobile WebView) keeps `'*'`; a frame with no origin list yet waits and announces when it has one.
- A draft streamed (`blocks:set`) while a section is being typed in (`field:edit`) waits for the caret; the newest one applies when editing ends. Only sections whose signature changed are re-rendered (already the case in `DraftLiquidBlock`).
- **Store canvas bridge** (the merchant dashboard's board of every page). In an editor frame (`?edit=1`) the bridge now answers
  `page:capture` (a WebP of the page, the part in view, or one section, never above `maxBytes`: quality 0.8 → 0.6 → 0.45, then scaled
  down), `page:outline` (the page in words, at most 6 KB of JSON) and `page:html` (the markup, scripts removed), and announces
  `page:size` (its height and width, debounced 150 ms, when the height moved by more than 4 px). `ready` now also carries
  `canvas: boolean` and `protocol: 1`, and is sent on pages with no sections too.
- **Who may ask.** The new messages are answered to a listed parent origin only, and addressed to it, never `'*'`. The list is the
  host's: `<EditModeBridge editorOrigins={[...]}>` (the storefront passes the dashboard origin); `http(s)://localhost`, `127.0.0.1` and
  `[::1]` are listed outside production. Any other origin, an opaque (`'null'`) one included, gets no reply. The old messages
  (`block:select`, `tab:active`, `blocks:set`, `refresh`) and their `'*'` replies are unchanged (the mobile WebView depends on them).
- **`?edit=1&canvas=1`** (`useCanvasMode()` from `edit-mode`): the page holds still and is complete for a picture: animations and
  transitions run to their end, `content-visibility` is forced visible, every image is eager (also ones added later), an autoplaying
  video shows its poster, the editor's selection outlines are hidden. Hosts ask `useCanvasMode()` to keep their pop-ups, banners and
  embeds closed; the kit's cookie banner does (`consentBannerWanted(offers, decision, marketing)`: `consentPending` except on the
  canvas; the footer's preferences link keeps reading `consentPending`).
- **S8, edit on the canvas.** `section:rects` (frame to listed parent): every section's `{index, type, variant, top, left, width, height, editable}` in the frame's CSS px from the document top, plus `scrollY`, `viewport` and `editable`; sent on ready and again, debounced 150 ms and only when something moved (resize, scroll, a `blocks:set` render, a late image). A page drawn from the store's records (product, collection, cart, search, 404, blog index, policies) has no `data-qk-block-index`: its Liquid sections are listed with `index: null`, `editable: false`.
- **Elements on the page** (`?edit=1&elements=1` only, so the classic editor is unchanged): a theme marks what may be touched with `data-queek-field="<path in the section's data>"` and `data-queek-kind="heading|text|image|button|link"`. Hover shows a blue outline and a type label ("Heading", "Image"); a click posts `element:click {index, path, kind, editable}`; a marked heading, text, button or link in a section of the page's own blocks becomes `contenteditable` (plain text); Enter or blur posts `field:edit {index, path, value}` (control characters out, line breaks collapsed, at most 2000 characters, nothing posted when unchanged); Esc restores the words. Elements in a record-drawn section are selectable and never editable (`editable: false`).
- `ready` now carries `status`, the HTTP status the document was served with (navigation timing; null where the browser does not say), so an error page is never taken for a page.
- `data-qk-block-variant` on the editable section wrapper (the outline reads it).
- **Keys from inside the frame.** Keyboard focus in an editor frame swallowed the dashboard's shortcuts, so the bridge now posts `{type:'key', key, meta, ctrl, shift}` to the listed editor origin (never `'*'`) for Ctrl/Cmd+K, Escape, ArrowUp and ArrowDown, unless the target is an input, textarea, select or editable element, and the frame ignores the key it passed on.

### Changed

- The editor's section capture (`block:captured`, JPEG, long edge 1000 px) and the new page captures go through ONE rasteriser
  (`capture-adapter.ts`), now `@zumer/snapdom` 3.10.0 (MIT) instead of `html-to-image`: the same picture within 0.02 points of pixel
  difference from a browser screenshot, about 4x faster (median 114 ms against 465 to 522 on real editor frames), and it runs in Firefox,
  where `html-to-image` throws. Loaded by a dynamic import inside the edit-mode chunk only; a shopper's page downloads none of it.
  `html-to-image` is no longer a dependency.
- `waitForSectionSettled` and `CAPTURE_PENDING_CAP_MS` moved to `page-capture.ts` (still exported from `edit-mode-active`).

## 0.6.0-liquid.8 - 2026-12-10 (prerelease, dist-tag `liquid`; prepared, not published; builds on liquid.7)

### Fixed

- A browser that blocks site storage (third-party cookies off, the store inside an iframe, some privacy settings and extensions) throws a
  SecurityError on a bare read of `window.localStorage`, and the kit read it unguarded: the customer token (`getAccessToken`,
  `setAuthTokens`, the SDK's token adapter), the persisted cart and user stores (`platformScopedStorage`, the user store), the cookie
  answer (`useAnalyticsConsent`) and the follow card's dismissal. Any of them could take a whole page down. Every storage access now goes
  through one door, `utils/safe-storage.ts` (`localStore`, `sessionStore`): it never throws, and where the browser's storage is
  unreachable it keeps the value in memory for the page view, so a sign-in, a cart or a consent answer stays consistent until the page
  reloads. Nothing changes where storage works. Guarded by `tests/safe-storage-guard.test.ts` (no other file touches the globals) and
  `tests/safe-storage-blocked.test.tsx`.

## 0.6.0-liquid.7 - 2026-12-09 (prerelease, dist-tag `liquid`; prepared, not published; builds on liquid.6)

### Added

- `CartShellProps.freeDelivery` (`CartFreeDelivery`: `amount`, `currency`, `remaining`, `met`, optional `deliveryOnly`), the store's
  "free delivery over" progress for this cart, resolved by the host (absent when the store waives none, in a market, or on pickup).
  `DefaultCartShell` prints it in the minimum-order notice's slot, so the cart shows one notice, never two: below the store's
  minimum only the minimum's shortfall shows; otherwise "Add {amount} more for free delivery" (string `cart.freedelivery.add`), or
  "You've got free delivery" (`cart.freedelivery.free`) once `met`. `deliveryOnly` (the shopper has not chosen delivery or pickup yet)
  switches to the `addany` / `freeany` lines, which say "on delivery orders". `role="status"`, class
  `core-cart-page__freedelivery` (plus `is-free` once met). Display only: it never holds the checkout link.

## 0.6.0-liquid.6 - 2026-12-08 (prerelease, dist-tag `liquid`; prepared, not published)

### Added

- `CartShellProps.minimumOrder` (`CartMinimumOrder`: `amount`, `currency`, `remaining`, `met`), the store's minimum order as the cart read
  states it on a store channel (absent when the store sets none). `DefaultCartShell` says "Add {remaining} more to check out" (string
  `cart.minimum.remaining`, `role="status"`, class `core-cart-page__minimum`) while `met` is false and holds its checkout link:
  `aria-disabled` plus `aria-describedby` pointing at the notice, and the click is cancelled. With no minimum, or one that is met, the
  markup is unchanged. A shell that ignores the prop cannot check out below the minimum either: the server refuses the order
  (422 `order_minimum_not_met`).

## 0.6.0-liquid.5 - 2026-12-03 (prerelease, dist-tag `liquid`; prepared, not published)

### Changed

- A collection's or category's PRODUCT list (`/collections/{c}/products`, `/categories/{c}/products`) is also tagged
  `v:{slug}:products`, so every product write the API flushes refreshes the collection pages it sits on (it was tagged
  `collections` only: a product published, repriced, sold out or renamed left them stale until the TTL).
- The server store reads' TTLs live in one exported block, `STORE_READ_TTL_SECONDS`, and are long: products, collection product
  lists and product pages 1 h, `/bootstrap` 1 h, every other cached read 24 h. Every merchant write flushes its tags (pushed, and
  read from the API's flush feed by every storefront process), so the TTL is only the safety net. Ship only with a storefront that
  runs the flush feed.
- Each TTL is spread ±15% per entry (`jitteredTtl`, a stable hash of the store and the read): a cache refilled at once after a deploy
  no longer expires at once (the capacity rig saw a second p95 spike one TTL after a restart).

## 0.6.0-liquid.4 - 2026-12-02 (prerelease, dist-tag `liquid`)

### Fixed

- The button label reads on the button. `--brand-button-text` is the theme's `on_accent`, a label tuned for the ACCENT, but the button
  fill (`--brand-button-bg`) is the PRIMARY. Where that label fails 4.5:1 on the fill and the fill cannot be deepened under it (a
  label as dark as the fill, or a light label the bounded deepening cannot rescue), the label is now black or white, whichever reads
  better. It was left as is, so a theme whose primary and `on_accent` are the same dark colour (glow, deluxr default/kids/menswear,
  allure jewelry, a store's own colours) or close (roast: black on `#643A1D`, 2.16:1) painted an unreadable checkout button, checkout
  header and newsletter Subscribe button. `--brand-on-accent` keeps the theme's label for the accent.
- A legacy `config.colors.button` without `button_text` gets a label that reads on that button colour the same way.
- `shared-blocks/core-blocks.css`: the button block and the product Q&A buttons are filled with the ACCENT, so they take the accent's
  own label, `--brand-on-accent` (was `--brand-button-text`, which now follows the primary and would turn white on a gold accent).
- A merchant's own `config.colors.button_text` is never changed. Every colour set whose button pair already read emits byte-identical
  variables.

## 0.6.0-liquid.3 - 2026-12-02 (prerelease, dist-tag `liquid`)

### Changed

- The light tiers replace `wide` (0.6.0-liquid.1/.2, never served by the API): `w800`, `w1200` and `w1600` (WebP q85, the backend's
  new copies) on `ImageVariants` (optional; `LightTierName`) and in `resolveImageSources`. Each srcset ladder is card / w800 / w1200 /
  w1600 (card and modal stop at w800, `section` starts at w1200), and every `src` order prefers the light copy. At a width a light
  copy shares with `card2x` (q92) or `view` (q98), the light copy is the candidate. A map without them gets the legacy ladder
  unchanged. Measured per slot on production photos, graphics and packaging (backend config/media.php): JODIS phone hero 324 ->
  95 KB, kili-foods product image on a phone 188 -> 131 KB, no visible loss at normal size.

## 0.6.0-liquid.2 - 2026-12-02 (prerelease, dist-tag `liquid`)

### Fixed

- `resolveImageSources`: at a width `wide` and `view` share (an original of 1200 px or less), `view` (q98) is the candidate, never
  `wide` (q85). 0.6.0-liquid.1 kept the first writer there, so a small product photo would have lost its q98 copy.

## 0.6.0-liquid.1 - 2026-12-02 (prerelease, dist-tag `liquid`)

### Added

- The `wide` image tier (1200 px, WebP q85; the backend's new banner tier) on `ImageVariants` (optional: a map without it still
  works) and in `resolveImageSources`: the `card2x` and `hero` ladders are card / card2x / wide / view, and the `section` ladder
  starts at `wide` (wide / view / original). A phone hero that needed 900-1300 px took the q98 `view` (JODIS: 324 KB) and now takes
  `wide` (95 KB). At a width `wide` and `view` share (an original of 1200 px or less), `view` stays: a small photo keeps its q98 copy.

## 0.6.0-liquid.0 - 2026-11-30 (prerelease, dist-tag `liquid`)

### Added

- `cartStore`, `checkoutStore`, `toastStore`, `lineTextStore`, `userStore` and `authModalStore`: the cart, checkout, toast, line
  text, user and sign-in modal stores as `zustand/vanilla` stores, for code that runs without React. A bundle that uses only these
  and the SDK client (`sdk/queek-client`) holds no React.

### Changed

- `useCartStore`, `useCheckoutStore`, `useToastStore`, `useLineTextStore`, `useUserStore` and `useAuthModalStore` are the React
  hooks over those stores (`stores/bind-store.ts`, built the way zustand's `create` builds them): one store each, with the same
  state, `getState`/`setState`/`subscribe`/`persist` and storage keys. Every existing import keeps working unchanged.

## 0.5.21 - 2026-11-29

### Added

- Locked-pages stores (G7 S4/S6), used only by stores the storefront serves with locked pages:
  - `canActAsShopper()`: whether this page can act as the signed-in shopper (always on other stores; on a locked-pages store only a
    locked page that booted its token).
  - `lockedActionHref(action, params, returnTo?)` and `LockedPagesPaths.actions`: the store's locked page that confirms a shopper
    action started on a themed page (`follow`, `question`), with the way back.
  - `setLockedTokenRenewer(fn)` / `renewLockedToken()`: a locked page's 401 asks the server once for a fresh token (concurrent
    401s share one attempt) before the session is given up.

### Changed

- `resolveStoreBaseUrl`: on a loopback rewrite hop (a standalone server bound to `127.0.0.1` proxying its own rewrite, `Host:
  localhost:<port>`), the visitor's host comes from `x-forwarded-host`, so a store on its own host keeps an empty base path there
  too. The header is read only when the Host is loopback AND the server is bound to a loopback address (`HOSTNAME`), the
  storefront's own rewrite-hop rule. A public host is never replaced by the header; nothing changes for a server bound to `0.0.0.0`.
- Locked-pages stores only: the follow card and the product questions block start their action on the store's locked action page
  from a themed page (no follow status read, no follow or question call from a page that holds no token). The follow page's
  contact opt-in is never carried in its address: the shopper ticks it there. A 401 on a themed page
  never signs a known signed-in shopper out or sends them to sign in (the page holds no token by design). Stores without the flag
  behave as before.

## 0.5.20 - 2026-11-29

### Added

- `lookupStoreByHost`: a `store` answer carries the API's optional `redirect_to` (`{ kind: 'store', slug, redirect_to? }`). The
  API sets it only on a custom domain whose store's plan no longer serves custom domains: the store's Queek address (an
  origin, no path). A host app sends the visitor there, keeping the path and query. Absent (the key is not on the answer at all)
  for every other host, so nothing changes for a store that serves its own domain.
- `resolveVendorHost` hands the same `redirect_to` on its resolution (`{ slug, outcome: 'store', redirect_to? }`), so a host app
  that already resolves the store reads it without a second lookup.

## 0.5.19 - 2026-11-28

### Added

- `renderMarkdownHtml(markdown, basePath?)`: the same markdown as an HTML string, for server renderers that cannot run React.
  It shares one parser (`parseMarkdown`) with `renderMarkdown`, whose output is unchanged byte for byte. Links and images keep
  only http(s), mailto, tel and relative URLs.
- `useSharedVariantSelection(product)` and `useVariantSelectionStore`: one option choice per product for the whole page, so
  two pieces of UI for the same product (a picker and a separate add button) cannot disagree. `useVariantSelection` is unchanged.
- `makeItemId` lives in the non-client `utils/cart-line-id.ts` (server code can compute the browser's line id); `stores/cart-store`
  still exports it.
- `lookupMediaIndex` lives in the non-client `utils/media-index-lookup.ts` (server code can resolve image tiers);
  `media-index.tsx` still exports it.
- Section capture for the editor's AI chat waits while the section carries `data-qk-pending` (a draft still rendering), at most 2 s.

## 0.5.18 - 2026-11-28

### Added

- Locked-pages store mode (G7 S3), used only by stores the storefront serves with locked pages: the shopper's access token is
  held in memory on locked pages only, sign-in and sign-out are full-page navigations, sign-in steps post to the store's own
  session handler with the page's form token, and the user store holds only the server-rendered shopper (never storage).
  New: `isLockedPage()`, `LockedAwareLink` (full page load into and out of locked routes, URL-object hrefs formatted like
  Next), one `return_to` validator, locked-aware theme navigation. Stores without the flag behave as before.

## 0.5.17 - 2026-11-27

### Changed

- Google sign-in starts on the store's own `/auth/google` route (`<basePath>/auth/google?return_to=<this page>`, relative):
  `initiateGoogleAuth` navigates there instead of asking the sign-in service for a Google URL with the page's full address as
  the return. The storefront handler starts Google server-side, keeps the flow's state in an HttpOnly cookie, and Google returns
  the shopper to the store's `/auth/callback` landing, which redeems the one-time code on the server; no code reaches a themed
  page or its scripts any more (G7 S1). New export `googleSignInStartHref(basePath, location)`. Needs a storefront that serves
  `/auth/google`.

## 0.5.16 - 2026-11-26

### Changed

- `logoSrc` renders the smallest copy of the logo that still holds every pixel it can show: at least as tall as the upload or
  360 px (`LOGO_MAX_CSS_HEIGHT` 120 px x a 3x screen), whichever is less. A square 1024 px JPG logo (118 KB) now renders its
  480 px `card` copy (23 KB) where it rendered the upload whenever the logo had no `view` copy; a wide wordmark steps up to a
  taller copy, or keeps the upload, never softer. An upload the API did not measure keeps the `view` copy as before.
- `buildMediaFrames` marks every frame after the first `lazy: true` (new optional `MediaFrame.lazy`), and `ProductMediaFrame`
  renders those frames, thumbnails and avatar-sized frames with `loading="lazy"`: a gallery's later photos and slides hidden until
  their turn no longer download with the product photo. Whatever a page shows first stays eager: the first frame and any frame a
  theme builds itself (a selected variant's photo, a modal's hero). No `fetchPriority="high"`: measured, it made LCP later.
- `useProductSections({ enabled })`: with `enabled: false` (a search sheet that has not been opened) the hook reads nothing and
  returns no sections until it turns true; calling it with no argument behaves as before. A page no longer fetches the whole
  catalogue in the browser for a closed sheet.
- `useRelatedProducts(slug, limit?, { fallback }?)`: the `fallback` list (e.g. `{ sort: 'popular', limit: 9 }`) is read only when
  the related list came back empty, and the hook reports `usedFallback`. A product with related products no longer makes a second
  request. The list read itself is the new exported `fetchProductList`, shared with `useProducts` so both ask the API the same way.

### Added

- `SearchResultsLoading` (`components/search-loading`, exported from the client entry): shimmer rows for a search sheet's results
  area while the catalogue is still being read, so a sheet opens at once instead of showing an empty list or "no matches".

## 0.5.15 - 2026-11-24

### Fixed

- The gap between paragraphs of a formatted FAQ answer now shows on themes whose prose reset (`.content-stack :is(p, ul, ol)`)
  tied the 0.5.14 rule and loaded later (Beaurify). The rule is scoped under `.core-block-faq` to outrank it.

## 0.5.14 - 2026-11-24

### Changed

- FAQ answers render formatting: a blank line starts a new paragraph (with a clear gap between paragraphs), and `**bold**`,
  `_italic_`, links and lists render instead of showing their markdown characters. Never raw HTML. A plain answer renders exactly as
  before (same markup), so no existing FAQ changes unless it already carried formatting characters.

## 0.5.13 - 2026-11-24

### Changed

- The checkout page's back link ("Continue shopping") goes to the shop (`/shop`) instead of the store home, like the cart's continue link
  since 0.5.12. Same element, class and styling. Merchants can reword it through the `checkout.page.back` key.

## 0.5.12 - 2026-11-24

### Changed

- The cart's "Continue shopping" link and the empty cart's "Browse products" link go to the shop (`/shop`, all products) instead of the store home,
  the way Shopify's Dawn links its cart's continue link to the all-products collection. Same element, class and styling; only the target moves.
  Merchants can reword the link's text through the `cart.summary.continue` and `cart.empty.browse` keys.

## 0.5.11 - 2026-11-22

### Fixed

- Internal links in merchant markdown (footer columns, taglines, page content) move without a full page reload. `renderMarkdown` rendered every
  link as a plain `<a href>`, so a root-relative link such as `/about` reloaded the whole storefront; it now uses the kit's `Link`. External
  links keep `target="_blank" rel="noopener noreferrer"`; `mailto:`, `tel:`, `#anchor` and `//host` links stay plain anchors; `basePath` prefixing is unchanged.

## 0.5.10 - 2026-11-19

### Fixed

- Categories sections follow the store's collections-page settings (storefront mode): an empty collection no longer shows as a tile.
  `useCategories` asked `/collections` for `include_empty=1`, so a homepage categories section listed collections with no published
  products while `/shop` did not. It now sends `storefront=1`, the same request the shop filter uses; with `ids` pinned it sends `include_empty=0` instead (the ids are
  filtered here, and storefront mode could drop a hand-picked smart collection). The editor preview path and the
  `ids` / `limit` handling are unchanged.

## 0.5.9 - 2026-11-19

### Fixed

- The floating follow card (and the "Following" chip) no longer sits on the footer's links, at any screen width (a phone showed it
  worst). It is pinned to the viewport bottom, so scrolled to the end it covered the middle of the footer. It now steps aside (`core-follow-card--tucked`: transparent,
  `visibility: hidden`, not clickable, its box kept so the buttons stacked above it do not jump) while the page's own `<footer>` is on
  screen, and returns when the shopper scrolls back up. A `<footer>` inside `main`, an article, section, aside, nav or header is not
  the page footer. The dismiss is unchanged. A card the shopper has focus inside (the consent tick) stays visible, and a page that cannot
  scroll never hides it. On a phone the card's bottom offset also adds `env(safe-area-inset-bottom)`.

### Added

- `useFooterInView(active = true)` (`hooks/use-footer-in-view`, exported from the client barrel): true while the page's own `<footer>` is
  on screen and the page scrolls, with the footer rule `FollowCard` uses (a `<footer>` inside `main`, an article, section, aside, nav or
  header is ignored). A footer that mounts late or is replaced is picked up.
  A card pinned to the viewport bottom hides while it is true. `FollowCard` now uses it. The floating subscribe card can too: add
  `core-subscribe-floating--tucked` (transparent, `visibility: hidden`, not clickable, box kept; visible again while it holds focus) while
  it is true. The phone offsets of `.core-subscribe-floating` also add `env(safe-area-inset-bottom)`.

## 0.5.8 - 2026-11-18

### Fixed

- The footer's "Cookie preferences" link reads as one of the footer's small links, not a raw underlined button. `.core-consent-link` inherits
  size, weight, colour, letter-spacing and line-height, has no underline at rest, underlines on hover, and shows a `focus-visible` outline.
  A middle dot (silent for screen readers) separates it from "Powered by Queek". With the credit hidden the bare link has no dot.
  A theme that sizes or colours `.core-powered-by` must give `.core-consent-link` the same values in one selector list.

## 0.5.7 - 2026-11-18

### Added

- `CartItem.image_variants` and `StorefrontConfig.pages[slug].banner_variants`: the tier maps of a cart line's image and of a page banner
  (the API's `image_variants` contract; `banner_variants` is null for a banner that is not Media-backed). A theme passes them to `<Image>`
  with an intent sized to the box, so a cart thumbnail and a page banner render a small WebP copy, never the original upload.

- `mainImageVariants(src, media)` (`utils/product-media`): the `media.image_variants` to pass to `<Image variants>` only when `src` is the main
  image. A card that renders `thumbnail ?? image` must not pair the main photo's tier map with a merchant's own separate thumbnail file,
  because `<Image>` renders the variants' url ahead of `src`.

### Changed

- **The cart keeps the tier map of its line image.** A line's `image` is the product's thumbnail, which the API sets to the full image unless the
  merchant chose a separate thumbnail file. When the picked url is that image, `addProduct` stores `image_variants` beside it (a variant's own
  picture with its own map); a separate thumbnail file is small already and stores none. A line saved before this has no `image_variants` and
  renders as before. The default cart page renders its thumbnail through them (`card`, sized to the 84 px square, which crops a 16:9 photo to about 150 px wide).

## 0.5.6 - 2026-11-18

### Fixed

- `logoSrc()` keeps a WebP upload that is no wider than its `view` copy: the copy is the same picture re-encoded at q98 and
  can be heavier (a 1506 px, 8.3 KB wordmark's `view` is 9.6 KB). A JPG or PNG upload still gets its `view` WebP.

## 0.5.5 - 2026-11-18

### Changed

- `utils/image-srcset` (`resolveImageSources`, `ImageIntent`, `ResolvedImageSources`, `logoSrc`) is declared public in the
  `index.ts` barrel: themes call `logoSrc()` for the store logo (0.5.3) and must build only against declared modules.

## 0.5.4 - 2026-11-18

### Added

- **A store can hide "Powered by Queek".** `PoweredByQueek` renders nothing for the credit when
  `config.display.show_powered_by` is `false` (a new key of `StorefrontConfig.display`, default true: a store that never
  saved it, or a payload without it, shows the credit). The same hide the `hidden` prop already gave, so every footer of
  every theme follows the setting with no change. The shopper's cookie preferences link stays: it is not attribution.
  The `theme/footer-shows-powered-by` rule is unchanged, every footer still places the component.

## 0.5.3 - 2026-11-18

### Changed

- **Images below a page's opening blocks are lazy.** `PageRenderer` tells each block where it sits (`BlockPositionProvider`,
  `useBlockPosition()`; only blocks that render count, and a renderer nested in a block starts at that block's position).
  `<Image>` in the third rendered block or later is `loading="lazy"` and never `fetchPriority="high"`, whatever the call
  site passed. A slider marks its first slide eager and high priority because it may be the hero; reused lower on a page,
  that fetched (and React preloaded) those photos with the hero: on a Beaurify store 1.9 MB of a 3.5 MB phone page load.
  The first two blocks, and images outside `PageRenderer`, keep the call site's choice.

### Added

- `logoSrc(url, variants)` (`utils/image-srcset`): the url a store logo renders from, the `view` copy (WebP q98, at most
  1600 px) of `url` when the API sent one, else `url`. Never a smaller tier. `StorefrontConfig.header.logo_variants` (the
  tier map of `header.logo_url`, sent by the storefront theme payload) joins the config type.

## 0.5.2 - 2026-11-18

### Added

- `useProductCount()` (`provider`): returns `(count) => number | null`, the product count a theme may print ("6 products",
  a category tile's number, a facet tally), or `null` to print nothing. Counts are hidden unless the store turns them on.
  The setting is `config.display.show_product_counts`, now in the config type, off by default. A theme prints every product
  count through this hook and renders no element for `null`, so no empty span or gap is left.

## 0.5.1 - 2026-11-18

### Added

- `MediaIndexProvider`, `useMediaIndex()`, `lookupMediaIndex()` and `mediaIndexBackgroundUrl()` (`media-index`): hand a Page or Post's
  `media_index` (the API's url to image-tiers sidecar) to everything below. Nested providers merge, the inner one winning, so a
  render that combines several pages mounts one each. Without a provider nothing changes.
- Image intent `section` for a merchant's section photo that can run full-bleed: `sizes="100vw"`, `src` from `view`, and a srcset of `view` plus
  `original`, the original only when it is wider than `view`. A cropped tall hero is drawn wider than the viewport, so the small tiers
  would be too soft for it: a phone gets `view` (WebP, at most 1600 px, about five times lighter than a 2 MB PNG), and only a screen
  that needs more pixels than `view` holds picks the original, which is exactly what it is served today.
- `types/media` (`ImageVariants`, `MediaIndex`, the tier types) in the `index.ts` barrel: themes name these types.

### Changed

- **`<Image>` finds its own small copies.** When a call site passes no `variants` (undefined; `variants={null}` still means "none") and
  its string `src` is a key of the page's media index, the image uses that entry with the `section` intent, whatever intent the call site named (those
  were picked when the image rendered the original). An explicit `variants` keeps its own `intent`. Gallery and banner slides and the image block in a theme
  stop shipping the original upload (a 2 MB PNG) to a phone. A store whose page has no index renders byte-identical to 0.5.0.
- **Section background images.** A section's `bg_image` (a CSS background) uses the index's `view` copy only when it holds as many
  pixels as the original (`view.w` at least `original.w`), the raw url otherwise: a CSS background has no srcset to step up from.
- The follow card and the post byline pass the store's `logo_variants`
  (the follow card logo is now the kit `<Image>`), so they render small copies too.
- `Category` (the `useCategories` item) types `image_variants`, which `/collections` already sends.
- `RelatedPosts` passes the post's `cover_image_variants` with the `card2x` intent (its grid is one column on a phone), so each card renders a small copy and, like every card image, loads lazily.

## 0.5.0 - 2026-11-16

### Added

- `ConsentRegimeProvider` (`apps/use-analytics-consent`): the storefront tells the kit whether this visitor must answer the
  cookie question first. `required={false}` reads a shopper with no stored answer as granted for both categories (the record
  is only ever written by a click), Global Privacy Control still reads as declined, and "Cookie preferences" in the footer
  reopens the question so the shopper can decline. A reopened question reads unanswered while the earlier stored answer stays
  until the shopper decides again. Without a provider nothing changes: every visitor must answer.
- `config.apps.consent_banner` in the config type: `message` (the banner's lead sentence) and `show` (`required` | `everywhere`).
- `[data-overlay-held]`: an ancestor carrying it hides the floating follow and subscribe cards (not the compact "Following" chip) while
  another prompt is open. The storefront's overlay gate sets it, so at most one prompt is open at a time.

### Changed

Every store that uses the follow card, the subscribe form or the cookie banner sees these:

- **Follow card button.** The fill is now `--brand-accent-fill` (the accent, deepened only when it had to be) and the label
  `--brand-on-accent`, the pair the tokens keep at 4.5:1. Before, the fill came from `--brand-button` (never set, so the accent)
  and the label from `--brand-button-text`, and a theme's `button { color: inherit }` reset won over it: dark text on the accent
  fill (Beaurify).
- **Selector specificity (follow card button, subscribe button).** The two rules are now `div button.core-follow-card__btn` and
  `form button.core-subscribe__button` (one class and two elements). They beat a theme's blanket `button { color: inherit }` reset, which
  left the label in the card's text colour on its fill, and they still lose to a theme's own two-class rule such as
  `.theme-carat .core-follow-card__btn` or `.theme-allure .core-subscribe__button`, which is meant to restyle them. The banner's Accept is
  `.core-consent-banner .core-consent-banner__accept` as before. Fills and labels of the subscribe button and the banner Accept are unchanged
  (the primary, `--brand-on-primary`, else white).
- **Banner buttons on a phone (600px and under)** stack full width in one column, every label on one line, all the same size.
  The order is Accept, then "Accept analytics only", then Decline, in the markup too (the storefront renders them in that
  order on every screen), so focus order matches the visual order. On a wide screen they sit in one row in the same order.
- **Phones: one floating card at a time.** A full floating follow card hides the floating subscribe card; the compact
  "Following" chip lifts it above the chip.

## 0.4.1 - 2026-11-15

### Fixed

- A demo store's collections (`getCollections`, `getCollection`) carry the demo category's own `description`, and
  none when the demo gives none. Before, every collection said "<name> — curated picks from this collection.", copy no
  store wrote. `DemoCategory` gains an optional `description`.

## 0.4.0 - 2026-11-15

### Fixed

- The "Cookie preferences" control no longer floats over the page. It moves into the store footer, directly before
  "Powered by Queek", so it never covers a heading or a button on a phone. It also no longer shows to a shopper whose
  browser sends Global Privacy Control: that signal is already a decline, there is no banner to reopen, and the old
  button did nothing.
- The cookie banner's Accept and Decline buttons keep their own label colour and fill under a theme's blanket
  `button { color: inherit; background: none }` reset. Before, Accept could render as an unreadable block (the page's
  text colour on the primary fill, or on no fill) in themes with that reset.

### Changed

- **Breaking for a theme that positions the credit through `className`.** `PoweredByQueek` renders one
  `core-powered-by-group` element (an inline-flex `span`) holding the attribution link and, once the shopper has
  answered every cookie question the store asks, a `core-consent-link` button that reopens the banner. The `<a>` keeps
  its markup, `className` and href, but it is no longer the footer row's own flex or grid item: `className` now styles
  the link inside the group and no longer positions it within the footer row. A theme that put `margin-inline-start:auto`,
  `order`, `grid-column` or `justify-self` on that class must move the rule to `.core-powered-by-group`. Themes that
  only style the link (colour, size, spacing inside it) need no change, and every footer already places `PoweredByQueek`.
  `hidden` hides the attribution only, never the preferences link.
- `.core-consent-settings-link` (the floating button's style) is removed. The kit ships a neutral `.core-consent-link`
  and `.core-powered-by-group` style with no positioning; a theme can restyle `core-consent-link` in its own `theme.css`.
- Cookie-consent state now lives in the kit. New: `ConsentPreferencesLink` and `useAnalyticsConsent` (which also returns
  `gpc`), exported from the client barrel; `consentOffers`, `consentPending`, `buildConsentOffers`, `resolveGaId`,
  `resolveAdPixelIds` and the pixel-id patterns, exported from the index barrel. The kit default strings gain
  `consent.preferences` ("Cookie preferences").

## 0.3.2 - 2026-11-14

### Fixed

- Sign-up with email and password now proves the address first. The sign-up form sends the email code (the same code step
  as the email-code sign-in), and creates the account with the `verified_token` that code returns, because the API refuses
  a password sign-up for an address nobody proved (`POST /client/auth/email/register-password` requires `verified_token`).
  Against an API that does not require it yet, the extra field is ignored, so the new kit works before and after the API
  change. An address that already has an account is signed in with its code instead. The flow's public surface
  (`useAuthFlow()` state and actions, the step components) is unchanged; the shopper sees the code step between the form
  and the signed-in state.

## 0.3.1 - 2026-11-14

### Fixed

- Cookie consent banner on phones (600px wide or less): the stacked banner gave its text a 320px height (`flex: 1 1 20rem`
  turned into a height once the banner became a column), so the banner covered about half the screen with the buttons
  pinned to the bottom. The text now takes only the height of its lines.

## 0.3.0 - 2026-11-13

English dates, numbers and money no longer default to Nigeria. They read the way the store's own country writes them,
and fall back to neutral English in UTC.

### Changed (can change what a theme prints)

- `DISPLAY_LOCALE` / `ENGLISH_DISPLAY_LOCALE` are `en` (were `en-NG`); `DISPLAY_TIME_ZONE` is `UTC` (was `Africa/Lagos`).
- `resolveIntlLocale(locale, region?)`: English takes the region its code names (`en-US` stays `en-US`, was `en-NG`), else
  `region`, else `en`. A region English is not formatted in natively on both the server and the browser reads as `en`.
  A theme calling `formatShopperDate(d, useStorefrontLocale())` or `formatThemeDate(d, 'en')` now prints neutral English
  (`Feb 14, 2026`); pass `useStoreDisplayFormat()`'s `locale` and `timeZone` for the store's own order and calendar
  (`14 Feb 2026` for a Nigerian or British store).
- `formatDisplayDate` and `formatShopperDate` take a time zone (default `options.timeZone`, else UTC).
- Money prints in its currency's home region: a US store reads `$11.50` (was `US$11.50`), JPY `¥`, UGX `USh`. A reader
  whose locale names its own region still sees another country's currency disambiguated (`en-GB`: `US$5`).

### Added

- `useStoreDisplayFormat()` (provider, built once per provider) and `storeDisplayFormat(locale, store)`: the store's
  `{ locale, timeZone }` from its `country_code`, `currency` and `timezone`. Helpers `storeRegion`, `currencyRegion`,
  `storeTimeZone`, and `ENGLISH_REGIONS` (the regions English reads in natively on both server and browser; a reader
  region outside it falls through to the store's). `resolveSupportedLocale` takes a fallback tag.
- `VendorProfile` carries the optional `country_code` and `timezone` the store payload sends.
- The reviews and Q&A blocks, `PostMeta` and date metafields print in the store's region and zone (the date metafield is
  a client component, so the metafield renderers stay server-safe).

## 0.2.1 - 2026-11-13

### Fixed

- `formatMoney` and `formatWireMoney` printed a fractional amount with only the digits it had: `US$11.5`, `€1,234.5`.
  A whole amount still prints without decimals (`₦2,800`, `US$5`); any other amount now prints all of its currency's
  minor-unit digits (`US$11.50`, `€1,234.50`). The digit count comes from the currency, so `formatMoney` no longer
  rounds a three-digit currency to two (KWD `1.250`, `1.235`) and a zero-decimal currency (JPY) never shows decimals.
- `formatWireMoney` accepts a negative decimal string (`'-5.00'` prints `-₦5`) instead of returning an empty string,
  so the storefront prints refunds and adjustments through the kit.
- An amount that rounds to zero prints `₦0`, never `-₦0` (`formatMoney(-0)`, `formatWireMoney('-0.00')`).

## 0.2.0 - 2026-11-07

### Removed

- `useAddressAutocomplete` and `useResolveCoordinates` (`hooks/use-address-autocomplete`, `hooks/use-resolve-coordinates`)
  are gone from the public API. Address search is the storefront core's concern, not a theme's: it is a paid Places call
  and now runs under one session token per search, which only the core's checkout and account address fields do. A theme
  must not look up addresses; read the shopper's chosen delivery location from `useLocationStore` instead. The stores
  `useLocationStore` and `useAddressModalStore` are unchanged. (0.1.44's preview guard and `error` notice on these two hooks
  now live in the storefront's copies.)

## 0.1.44 - 2026-11-07

### Fixed

- Theme preview visitors previously saw failed subscription and sign-in requests for a store that does not exist. Subscribe now explains that nothing was sent and closes signup cards as usual; email and Google sign-in explain that signing in is unavailable.
- Following, asking product questions and looking up delivery addresses no longer send requests in a theme preview, including when a visitor has a saved sign-in. Follow and question forms show a preview notice; address hooks expose a translated notice for the address field.

## 0.1.43 - 2026-11-07

### Added

- `DESIGN_TOKEN_CHOICES` and `findInvalidDesignTokens` from `@usequeek/theme-kit/utils/brand` expose the kit's allowed design-token values and report invalid choices. Theme linters can validate partial tokens against the same choices the kit renders, without maintaining their own lists.

## 0.1.42 - 2026-11-07

### Added

- Variant deep links: a product link can name the variant it opens on, `?variant=<variant p_id>` (the `link` a product
  feed gives each variant). `seedVariantOptions(product, preferredVariantPId?)` seeds from the active variant with that
  `p_id`, even when it is sold out (the page shows the linked variant and its availability); an unknown or inactive
  `p_id` falls back to the unchanged rule (first in-stock variant, else the first). `useVariantSelection(product,
  preferredVariantPId?)` takes the same argument.
- `PreferredVariantProvider` (`productPId`, `variantPId`) / `useLinkedVariant(product)`: a server product page reads the param
  (`parsePreferredVariantPId(searchParams.variant)`, from `utils/match-variant`: server-safe, unlike the hook module), wraps the theme's product page in the provider with the page's product `p_id`, and the page's own
  `useVariantSelection` opens on the linked variant in the first HTML render (what crawlers read). A theme that
  already calls `useVariantSelection(product)` needs no change. An explicit argument beats the provider.
- Once the shopper picks another option on the page's own product, the address bar's `?variant=` moves to the matched
  variant's `p_id` (`history.replaceState(null, ...)`, the pattern Next documents so its router stays in sync: no
  navigation, no scroll, no history entry; other params are kept). Opening a page never adds the param, a selection that
  matches no variant leaves the URL as it was, and a picker for another product (a quick-view modal or inline buy box
  on the same page), one outside the provider, or one given only an explicit `preferredVariantPId`, never touches it.
  `syncVariantParam(pId)` is exported, and `findPreferredVariant(product, pId)` (`utils/match-variant`); a theme with
  its own picker, like nova, uses them with `useLinkedVariant`.

## 0.1.41 - 2026-11-06

### Fixed

- The subscribe popup (`subscribe` app, `modal` variant) rendered as a circle on any store whose corner style is
  `pill`: the card used `--radius-lg`, which `pill` sets to 9999px, so it clipped its own heading and close button.
  The card's corners are now capped at 28px (the `rounded` scale's largest); `sharp`, `soft` and `rounded` are
  unchanged.

## 0.1.40 - 2026-11-05

### Changed

- Shopping events now identify an item by the id an ad-platform catalog feed uses. Before, every event sent the
  product UUID and ignored the chosen variant, and the purchase event sent the order line's id. The rule, in one
  place (`catalogItemId`), and the same one the catalog feeds use:
  - a variant row is `"{product_p_id}_{variant_p_id}"`;
  - a product without variants is `"{product_p_id}"`;
  - the `product_group` id (`item_group_id`) is `"{product_p_id}"`.

  Product and variant `p_id`s come from separate sequences that both start at 1000, so a bare variant `p_id` can equal
  another product's: a variant is always the pair, and with a variant `p_id` but no product `p_id` the UUID is sent,
  never the bare variant `p_id`. With no `p_id` at all the product UUID is sent (a cart saved before this release, an
  API answer that predates the ids). GA4 `item_id`, Meta `content_ids` / `contents[].id`, TikTok
  `contents[].content_id` and Pinterest `product_id` all read `StorefrontEventItem.item_id`, which stays a string.
- **Id continuity:** a store that already has pixel or GA4 history keyed by UUID will see its item ids change at this
  release. Reports and audiences that join on the old UUID ids split at the release date; new events match the store's
  catalog feed. Lines with no `p_id` keep sending the UUID until they are replaced.

### Known limits

- **Mixed carts.** A product view sent before the variant is known carries the product `p_id` as a group id
  (`is_group`: Meta and TikTok `content_type: 'product_group'`). An event is a group event only when EVERY item in it
  is one, so a cart mixing a group-id line with other lines goes out as `content_type: 'product'` and the group-id
  line matches nothing in the catalog. Accepted: it only happens for lines whose variant `p_id` is not yet known.
- **Nova's product page** seeds its option picker from the first value of each option, where every other theme uses
  `useVariantSelection` (first in-stock variant). The product-view event reports the variant of the shared seed, so on
  nova it can name a different variant than the one the page opens on. Add-to-cart is unaffected: it reports the
  variant the shopper actually chose.
- **A deleted variant.** An order line whose variant was deleted arrives with a product `p_id` and no variant `p_id`.
  The purchase item is then the product `p_id`, flagged as a group id when the line still carries a `variant_id` or `variant_title`, never a guess.

### Added

- `catalogItemId`, `catalogItemIdForCartLine` and `toPId` (`utils/catalog-id`, re-exported from
  `apps/storefront-events`).
- `StorefrontEventItem.is_group`: set when the `item_id` is a product-group id (a product `p_id` for a product with
  variants, used when the variant is not known). Meta and TikTok take it as `content_type: 'product_group'`. It is
  never sent to GA4.
- `ProductVariant.p_id`, carried by `normalizeProduct` when the API sends it.
- `CartItem.product_p_id` / `variant_p_id`, written by `addItemWithAddons` when the product / variant has a `p_id`
  (the key is left off a line otherwise).
- `OrderItem.product_p_id` / `variant_id` / `variant_p_id` / `variant_title` (optional types of what an order line
  carries).

## 0.1.39 - 2026-11-05

### Added

- `utils/vendor-host`: `lookupStoreByHost(hostname)` reports what `resolve-by-host` said as one of three answers
  (`HostLookup`): `store` (with the slug), `not-store` (HTTP 200, `status: 'success'` and `data.slug: null` — the only
  way the API says "no store here") or `unknown` (404, 429, 5xx, any other status, a timeout, a network error, an
  unreadable or off-contract body, no API URL). Only `not-store` is a definite answer: an outage, or a wrong API URL
  answering 404, must never read as "no store here". `lookupStoreByHost(host, { cache: 'no-store' })` skips Next's Data
  Cache (no `revalidate`, no tags) for a caller that does its own caching; without it the fetch is revalidated every 5
  minutes and tagged `host:<hostname>` as before.
- `resolveVendorHost({ host, searchVendor, lookup? })` returns `{ slug, outcome }`, so a host app can answer 404 for a
  host that is definitely not a store. It checks a `{label}.<store domain>` host exists through the same lookup (a
  subdomain used to be trusted without a check), takes the slug the API returns, and keeps the label while the lookup is
  `unknown`. `lookup` lets the host app pass a cached lookup. One trailing root dot on the host is ignored
  (`acme.queek.app.` is `acme.queek.app`).
- `sdk/storefront-proxy-auth` (server-only, pure): `storefrontProxyHeaders({ shopperIp? })` builds the two headers a storefront
  server sends the API (S8-B): `X-Storefront-Proxy-Secret` (env `STOREFRONT_PROXY_SECRET`, the same value as on the API)
  and `X-Shopper-IP`. `STOREFRONT_PROXY_SECRET` unset or blank: nothing is sent, exactly as before. A missing or
  malformed shopper address is never sent (no `x-forwarded-for` / `x-real-ip` fallback).
- `getStorefrontApiHeaders({ cached })` in `sdk/server-store-client`: `cached: true` → the secret only (a per-shopper
  header would split Next's data cache, whose key includes request headers); `cached: false` → the secret plus the
  request's `cf-connecting-ip` when present. Call it outside a Next cache scope.
- `createServerStoreClient` sends them: cached GETs the secret only, `no-store` GETs and every POST both.
- `HostLookup` `unknown` carries `rateLimited: { retryAfterSeconds }` when the API answered 429 (still `unknown` for every other
  purpose), so a host app can tell a 429 from other outages (e.g. retry once without a shopper address).
- `lookupStoreByHost(host, { shopperIp })`: with `cache: 'no-store'` the lookup also names the shopper; every lookup
  carries the secret.

### Unchanged

- `resolveVendorSlug` and `resolveCustomDomainVendorSlugRemote` behave exactly as before (any non-OK answer is still
  `null`), so existing callers need no change.

## 0.1.38 - 2026-11-04

### Added

- `STOREFRONT_LEGACY_DOMAINS` (comma list): store domains that still resolve a store after `STOREFRONT_DOMAIN` moves.
  `resolveSubdomainVendorSlug` and `isPreviewSubdomain` accept the primary domain, every legacy domain and `.localhost`;
  the reserved-slug list is unchanged. New exports in `utils/vendor-host`: `getStorefrontDomain`,
  `getLegacyStorefrontDomains`, `getStoreDomains`, `legacyHostRedirectTarget` (the host a legacy-domain request belongs
  on, `null` everywhere else, so a host app can redirect without looping) and `toPrimaryStoreHost`.

### Changed

- `resolveStoreBaseUrl` names the primary store domain when the request arrived on a legacy one, so canonical URLs,
  sitemaps and structured data never carry the old address.
- With both variables unset nothing changes: the store domain is still `queek.com.ng`. An empty `STOREFRONT_DOMAIN` now
  counts as unset instead of producing a `.` suffix.

## 0.1.37 - 2026-11-02

### Added

- `market_coupon_unavailable` joins `MARKET_ERROR_CODES`: the 422 a fixed-price market answers when a discount code is on
  the cart, the quote or the order. `asMarketRefusal` now reads it, so a storefront can say "remove the code" in the
  shopper's language instead of showing the API's English sentence.

## 0.1.36 - 2026-10-28

### Changed

- The follow card no longer pre-ticks "share my contact": `shareContact` starts `false`, so following a store shares
  nothing unless the shopper ticks the box, and the label says what is shared and with whom (name, email and phone
  number, with the store). `POST /client/store/follow` now carries the choice as `contact_opt_in` (a boolean); the API
  reads only that key as consent and treats the older `share_contact` as not shared, so an old and a new storefront
  can both run against the same backend.
- The follow card shows once, where the merchant chose. The shell's `<FollowCard display="floating" />` renders only
  when the setting is `floating` (the retired `block` reads as `floating`); a theme footer's
  `<FollowCard display="inline" />` renders only when it is `footer`. A theme with no footer mount shows the floating
  card instead, so an enabled card is never missing and never doubled. `display` on the component now names the mount,
  no longer overrides the merchant's setting.
- A shopper who already follows no longer sees the card vanish: it shows a compact "Following · Unfollow" state (in
  the same place the merchant chose), so they can always withdraw. Dismissing the prompt does not hide it.
- The follower count is formatted in the shopper's locale (`useStorefrontLocale()`), and the dismiss button and the
  compact chip sit on the inline end (`inset-inline-end`), so right-to-left stores mirror them.
- Every word of the card is a theme string (`follow.*` in `locales/en.default.json`, with a CLDR plural for the
  follower count), so it translates with the rest of the storefront.

## 0.1.35 - 2026-10-28

### Fixed

- Signing in no longer signs the shopper straight back out when the store is open in another tab.
  `getQueekClient()` rebuilds its cached SDK client whenever the stored token pair changed since it was
  created (another tab signing in, out, or refreshing writes the same `localStorage` keys). Before, a tab
  whose client predated the sign-in kept sending requests without a token while the user store had already
  synced the signed-in user across tabs; the first such request (the follow card's status check) answered
  401, `triggerReauth` signed the shopper out, and that sign-out synced back to the tab they signed in on.

## 0.1.34 - 2026-10-28

### Fixed

- A merchant's own hero/slideshow slide shows exactly what they typed. `resolveHeroContent(slide, fallback)` no
  longer fills a blank slide title, subtitle or button label with the store name, the slogan or "Shop now": a blank
  field (empty, whitespace, or only zero-width/format characters) comes back as `title: ''`, `subtitle: null`,
  `ctaLabel: ''`, so a busy slide image can stay bare. The store name, slogan and "Shop now" still fill the
  zero-image placeholder hero (`slide` undefined). `ctaHref` and `slideHref` are unchanged. A theme renders the
  heading, subtitle and button only when each is non-empty.

## 0.1.33 - 2026-10-25

### Fixed

- Google Analytics events were never sent. `gtagPush` pushed a plain array onto `dataLayer`, and gtag.js only
  processes `arguments` objects (the shape of Google's own `function gtag(){dataLayer.push(arguments);}`), so every
  storefront event (`view_item`, `search`, `add_to_cart`, `begin_checkout`, `purchase`) and every Consent Mode
  `consent update` made through it was silently dropped. It now pushes the real `arguments` object, with typed
  overloads for `js`, `config`, `set`, `event` and `consent`, and still queues correctly before gtag.js loads.
  Verified in a real browser against the live gtag.js: a `gtagPush('event', 'add_to_cart', ...)` now reaches
  `google-analytics.com/g/collect` with `en=add_to_cart`.

## 0.1.32 - 2026-10-24

### Fixed

- A light button label that fails 4.5:1 on a mid-tone accent (the default theme's white on `#229879`) keeps its
  colour: the fill under it is deepened by the smallest step that reads (at most 25%) and emitted as
  `--brand-accent-fill`. `--brand-accent` is unchanged. A pale accent that would need more still gets a black
  label. Nothing is emitted when the pairing already reads, so existing markup is byte-identical.
- The same rule covers the primary button: `--brand-button-bg` (and its hover) deepens under a light label that
  fails 4.5:1.
- An explicit merchant `button_text` opts out of every deepening: the fill stays the plain accent under it.

## 0.1.31 - 2026-10-24

### Added

- Markets (a store's published countries-and-currency sets): `MarketSwitcher` (one select: the store's own
  currency plus each published market), `useMarkets()` and `useDisplayCurrency()`. The `StorefrontProvider`
  takes `markets` and `market` (the host resolves both) and renders nothing market-related when a store has no
  published market. The choice is explicit and stored in a per-store cookie; choosing reloads the page so every
  price is in the new currency.
- The browser transports (`createBrowserClient`, `getQueekClient`) send `?market=<id>` on priced store calls
  (reads, cart, quote, order), never on the in-store QR channel. `createServerStoreClient` does the same from the
  market cookie and takes those reads out of the shared data cache.
- `asMarketRefusal(error)` reads the market refusal codes (`market_rate_changed` with its fresh market block and
  quote, `market_unavailable`, `market_payment_unavailable`, `market_price_unusable`, ...).
- `ThemeManifest.marketSwitcher: 'theme'`, like `languageSwitcher`.
- `CartPanelController` hands `currency` as the shopper's display currency.

## 0.1.25 - 2026-10-14

### Packaging

- The customer SDK moved to the Queek scope: the peer dependency is now
  `@usequeek/client-sdk` `^0.4.0` (was `@queekai/client-sdk`, which is deprecated).
  Install `@usequeek/client-sdk` alongside the kit and remove `@queekai/client-sdk`.

## 0.1.24 - 2026-10-12

### Added

- `ApiRequestError` and `ApiTimeoutError` carry a stable `code` (`unauthenticated`,
  `forbidden`, `not_found`, `rate_limited`, `client_error`, `server_error`,
  `timeout`) and a `retryable` flag. `ApiRequestError` also carries `requestId`,
  `retryAfterSeconds` and `detail`. Their messages say what happened and what to do
  next, and never include the query string.
- The fetching hooks (`useProducts`, `useProductBySlug`, `useShop`, `usePosts`,
  `useReviews`, `useProductQuestions`, `useCategories`, `useRelatedProducts`,
  `useProductDetail`) return an `error` field (`Error | null`).
- One warning, in production builds only, when `QUEEK_API_URL` is not set.
- JSDoc with examples on the hooks, providers, clients, stores and the main
  components.

### Fixed

- `useProducts` and `useShop` no longer leave an unhandled promise rejection when
  the request fails.
- Slugs and ids are URL-encoded when they are placed in a request path
  (products, collections, related products, questions, orders).
- Google sign-in no longer logs the sign-in URL or the response body.
- Hook errors raised outside a provider name the missing provider and the fix.

### Packaging

- The published package no longer contains `tests/` or `scripts/`.
- Peer dependency `@queekai/client-sdk` is `^0.3.1 || ^0.4.0` (was `*`); `engines.node` is
  `>=22`; `bugs`, `homepage`, `author` and `keywords` are set; releases publish
  with npm provenance.
- The licence names the legal entity, Queekx Technology LTD.
