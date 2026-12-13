/**
 * Elements inside a section, on the page itself (store canvas S8): the hover label, the click that selects one, and plain-text editing
 * in place. A theme marks what the merchant may touch with `data-queek-field="<path in the section's data>"` and
 * `data-queek-kind="heading|text|image|button|link"` (our own themes print them statically: a few bytes, inert for a shopper); nothing is ever
 * guessed from the words on the page. Only on `?edit=1&elements=1` (the store canvas's live frame): the classic editor is unchanged.
 *
 * Sections a theme draws from the store's records (product, collection, cart, search, 404, blog index, policies) have no `data-qk-block-index`:
 * their elements can be selected (for Queek AI's context) but never edited (`editable: false`).
 */
import { MAX_WAIT_MS, debounceMax } from './debounce';
import { editorTargets } from './editor-origins';
import { useEditPreviewStore } from './stores/edit-preview-store';
import { htmlToMarkdown } from './utils/markdown';

const MESSAGE_SOURCE = 'queek-storefront';
const FIELD = '[data-queek-field]';
const SECTION = '[data-qk-block-index]';
const KIND_LABELS: Record<string, string> = { heading: 'Heading', text: 'Text', richtext: 'Text', image: 'Image', button: 'Button', link: 'Link' };
/** A plain-text value over this is cut, never posted whole. */
export const FIELD_VALUE_MAX = 2000;

export function isElementsUrl(search: string = typeof window === 'undefined' ? '' : window.location.search): boolean {
  const query = new URLSearchParams(search);
  return query.get('edit') === '1' && query.get('elements') === '1';
}

/** `touch=1` alongside `edit=1&elements=1`: the phone canvas frame (no hover, no streams, the frame scrolls itself). */
export function isTouchUrl(search: string = typeof window === 'undefined' ? '' : window.location.search): boolean {
  return isElementsUrl(search) && new URLSearchParams(search).get('touch') === '1';
}

export function kindLabel(kind: string | null): string {
  return (kind && KIND_LABELS[kind]) || 'Element';
}

/** What the merchant typed, as plain text: control characters out, line breaks and runs of spaces collapsed, cut at FIELD_VALUE_MAX. */
export function sanitiseFieldValue(raw: string): string {
  // eslint-disable-next-line no-control-regex
  return raw.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, FIELD_VALUE_MAX);
}

/** Rich text written back as markdown: control characters out, trailing spaces per line gone, 3+ newlines become one blank line. Never cut: the caller refuses a value over FIELD_VALUE_MAX. */
export function sanitiseMarkdownValue(raw: string): string {
  // eslint-disable-next-line no-control-regex
  return raw.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/[^\S\n]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
}

/** The markdown a rich-text element holds now, or null when it cannot be written back whole (then it is only selectable). */
function richMarkdown(el: HTMLElement, inline = false): string | null {
  return richResult(el, inline).value;
}

function richResult(el: HTMLElement, inline: boolean): { value: string | null; reason?: 'unsupported' | 'too_long' } {
  const markdown = htmlToMarkdown(el, inline ? 'inline' : 'block');
  if (markdown === null) return { value: null, reason: 'unsupported' };
  const value = sanitiseMarkdownValue(markdown);
  return value.length <= FIELD_VALUE_MAX ? { value } : { value: null, reason: 'too_long' };
}

/** Rich text with no block-level child is one line of inline markdown: Enter saves instead of starting a paragraph. */
function isInlineRich(el: HTMLElement): boolean {
  return !el.querySelector('p,ul,ol,h1,h2,h3,h4,h5,h6,blockquote,hr,div');
}

function send(payload: Record<string, unknown>): void {
  if (typeof window === 'undefined' || window.parent === window) return;
  for (const origin of editorTargets()) window.parent.postMessage({ source: MESSAGE_SOURCE, ...payload }, origin);
}

/** The theme-level values a merchant may edit from the page (footer, template page titles): one list, the same one the dashboard checks. */
export const THEME_FIELD_PATH = /^(?:footer\.(?:heading|tagline|copyright|columns\.\d+\.(?:heading|content))|pages\.(?:shop|collections|blog)\.(?:title|subtitle))$/;

interface Target {
  el: HTMLElement;
  index: number | null;
  path: string;
  kind: string | null;
  editable: boolean;
  /** `'theme'` for a theme-level value (no section index); absent for a section's own setting. */
  scope?: 'theme';
  /** A theme fallback is showing, nothing is stored: the edit's `before` is the stored empty value, not the words on the page. */
  unset?: boolean;
}

/** The marked element under `node`, with the section it sits in. A section drawn from records (no block index) is not editable. */
export function targetOf(node: EventTarget | null): Target | null {
  const el = (node as Element | null)?.closest?.<HTMLElement>(FIELD) ?? null;
  if (!el) return null;
  const path = el.getAttribute('data-queek-field') ?? '';
  if (!path) return null;
  const section = el.closest<HTMLElement>(SECTION);
  const index = section ? Number(section.getAttribute('data-qk-block-index')) : null;
  const kind = el.getAttribute('data-queek-kind');
  // An unknown scope is a mark this kit does not understand: selectable, never editable.
  if (el.hasAttribute('data-queek-scope')) {
    const theme = el.getAttribute('data-queek-scope') === 'theme';
    return { el, index: null, path, kind, editable: theme && THEME_FIELD_PATH.test(path), ...(theme ? { scope: 'theme' as const } : {}), ...(el.getAttribute('data-queek-unset') === '1' ? { unset: true } : {}) };
  }
  return { el, index, path, kind, editable: index !== null && Number.isInteger(index) };
}

/** The element's own box in document CSS px (like `section:rects`), so the dashboard can anchor its floating bar below it. */
export interface ElementRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export function rectOf(el: Element): ElementRect {
  const box = el.getBoundingClientRect();
  return { top: Math.round(box.top + window.scrollY), left: Math.round(box.left + window.scrollX), width: Math.round(box.width), height: Math.round(box.height) };
}

/** The frame's one element blue (outline and tag): a cornflower blue, 1.5 px, square corners. */
export const ELEMENT_BLUE = '#3b82f6';
const OUTLINE = `1.5px solid ${ELEMENT_BLUE}`;
const TEXT_ICON = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M5 6V4h14v2M12 4v16M9 20h6"/></svg>';
const IMAGE_ICON = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-8 9"/></svg>';
const TAG_STYLE = `z-index:2147483000;pointer-events:none;display:inline-flex;align-items:center;gap:4px;background:${ELEMENT_BLUE};color:#fff;font:500 12px/1 ui-sans-serif,system-ui,sans-serif;height:20px;padding:0 6px;border-radius:4px`;

function tagHtml(kind: string | null): string {
  return `${kind === 'image' ? IMAGE_ICON : TEXT_ICON}<span>${kindLabel(kind)}</span>`;
}

let label: HTMLElement | null = null;
let selected: { index: number | null; scope?: 'theme'; path: string; last: string; el: HTMLElement | null; tag: HTMLElement | null; kind: string | null } | null = null;
export const ELEMENT_RECT_DEBOUNCE_MS = 100;
/** The phone canvas frame (`touch=1`), set by `installElementLayer`. */
let touch = false;
/** An IME is composing a word (Gboard, iOS, CJK): the kit changes nothing in the DOM until it ends; what came up meanwhile runs then. */
let composing = false;
const afterComposition = { commit: false, clear: false };

/** The marked element for the selection, found again after a re-render replaced the node. */
function selectedElement(): HTMLElement | null {
  if (!selected) return null;
  const root = selected.index === null ? document : document.querySelector<HTMLElement>(`[data-qk-block-index="${selected.index}"]`);
  if (!root) return null;
  return Array.from(root.querySelectorAll<HTMLElement>(FIELD)).find((el) => el.getAttribute('data-queek-field') === selected!.path && (el.getAttribute('data-queek-scope') === 'theme') === (selected!.scope === 'theme')) ?? null;
}

/** `element:rect {index, path, rect}` for the selected element, only when it moved (rect is null when the element is gone). Never in touch mode. */
function sendSelectedRect(force = false): void {
  if (!selected || touch) return;
  const el = selectedElement();
  const rect = el ? rectOf(el) : null;
  const key = JSON.stringify(rect);
  if (!force && key === selected.last) return;
  selected.last = key;
  send({ type: 'element:rect', index: selected.index, path: selected.path, rect });
}

const rectDebounce = debounceMax(() => {
  placeSelectedTag();
  sendSelectedRect();
}, ELEMENT_RECT_DEBOUNCE_MS, MAX_WAIT_MS);

function soonRect(): void {
  if (!selected || composing) return;
  rectDebounce.call();
}

/** The dashboard let go of the element (`element:deselect`), or another thing was selected. Mid-composition it waits for the word. */
export function clearSelectedElement(): void {
  if (composing) {
    afterComposition.clear = true;
    return;
  }
  const el = selected?.el;
  selected?.tag?.remove();
  selected = null;
  releaseOutline(el);
  rectDebounce.cancel();
}

/** Selects an element on the page: the 1.5 px blue outline and the type tag on its top-left edge (no text is selected, nothing is editable yet). */
function selectElement(target: Target): void {
  clearSelectedElement();
  hideLabel();
  const el = target.el;
  setOutline(el);
  const tag = document.createElement('div');
  tag.setAttribute('data-qk-selected-tag', '');
  tag.innerHTML = tagHtml(target.kind);
  document.body.appendChild(tag);
  selected = { index: target.index, scope: target.scope, path: target.path, last: JSON.stringify(rectOf(el)), el, tag, kind: target.kind };
  placeSelectedTag();
}

/** The tag sits on the element's top-left edge, in document coordinates (it scrolls with the page). */
function placeSelectedTag(): void {
  if (!selected?.tag) return;
  const el = selectedElement();
  if (!el) return;
  // A re-render replaced the node: the new one wears the outline.
  if (el !== selected.el) {
    const old = selected.el;
    selected.el = el;
    setOutline(el);
    releaseOutline(old);
  }
  const box = rectOf(el);
  selected.tag.style.cssText = `position:absolute;left:${Math.max(0, box.left)}px;top:${Math.max(0, box.top - 20)}px;${TAG_STYLE}`;
}

// The live frame is as tall as its page and the camera pans it: the frame's own document never scrolls, not even while its height catches up.
const FRAME_LOCK_CSS = 'html, body { overflow: hidden !important; }\n';
// Touch mode: the frame is the phone's screen and scrolls itself; a double tap never zooms (the second tap edits).
const TOUCH_CSS = 'html { touch-action: manipulation; }\n';
const SECTION_LABEL_CSS = `.qk-editable-block::after, .qk-editable-block[data-qk-selected="1"]::after { display: none !important; }
[data-queek-field][contenteditable], [data-queek-field][contenteditable] * { caret-color: auto !important; }
[data-queek-field][contenteditable]::selection, [data-queek-field][contenteditable] *::selection { background: #b4d5fe !important; color: inherit !important; text-shadow: none !important; }`;
let outlined: HTMLElement | null = null;
let editing: { el: HTMLElement; before: string; nodes: Node[]; target: Target; rich: boolean; inline: boolean } | null = null;

/**
 * The hover and the selection draw the same outline, so an element keeps ONE copy of its own outline while either is on
 * it, and gets it back only when neither is (a re-render can put the hover on the selected element's new node first).
 */
function setOutline(el: HTMLElement): void {
  if (el.dataset.qkOutline === undefined) el.dataset.qkOutline = el.style.outline;
  el.style.outline = OUTLINE;
}

function releaseOutline(el: HTMLElement | null | undefined): void {
  if (!el || el === outlined || el === selected?.el || el.dataset.qkOutline === undefined) return;
  el.style.outline = el.dataset.qkOutline;
  delete el.dataset.qkOutline;
}

function hideLabel(): void {
  label?.remove();
  label = null;
  const was = outlined;
  outlined = null;
  releaseOutline(was);
}

function showLabel(target: Target): void {
  if (outlined === target.el) return;
  hideLabel();
  outlined = target.el;
  setOutline(target.el);
  label = document.createElement('div');
  label.setAttribute('data-qk-element-label', '');
  const rect = target.el.getBoundingClientRect();
  label.innerHTML = tagHtml(target.kind);
  label.style.cssText = `position:fixed;left:${Math.max(0, rect.left)}px;top:${Math.max(0, rect.top - 20)}px;${TAG_STYLE}`;
  document.body.appendChild(label);
}

/** Puts the element's own children back (its `<br>`, `<em>`, accent spans), not their flattened text. */
function restore(el: HTMLElement, nodes: Node[]): void {
  el.replaceChildren(...nodes.map((node) => node.cloneNode(true)));
}

function commit(): void {
  if (!editing) return;
  const { el, before, nodes, target, rich, inline } = editing;
  editing = null;
  el.removeAttribute('contenteditable');
  // Rich text keeps its formatting as markdown; what cannot be written back whole (or is too long) is put back, never cut.
  const result = rich ? richResult(el, inline) : { value: sanitiseFieldValue(el.innerText ?? el.textContent ?? '') };
  const value = result.value;
  // An unset element cleared to nothing still stores nothing: no change.
  const unchanged = value === (rich ? before : sanitiseFieldValue(before)) || (target.unset === true && value === '');
  if (value === null || unchanged) {
    restore(el, nodes);
    useEditPreviewStore.getState().setEditingIndex(null);
    if (value === null && 'reason' in result) send({ type: 'field:refused', index: target.index, path: target.path, ...(target.scope ? { scope: target.scope } : {}), reason: result.reason });
    return;
  }
  // Rich text keeps the edited nodes (the next blocks:set re-renders them); writing the markdown into them would flash its source.
  if (!rich) el.textContent = value;
  // The draft held back while typing is older than what was typed: it is dropped, not shown. The dashboard's next blocks:set carries the new words.
  useEditPreviewStore.getState().setEditingIndex(null, { committed: true });
  send({ type: 'field:edit', index: target.index, path: target.path, value, ...(target.scope ? { scope: target.scope, before: target.unset ? '' : rich ? before : sanitiseFieldValue(before) } : {}) });
}

function cancel(): void {
  if (!editing) return;
  const { el, nodes } = editing;
  editing = null;
  useEditPreviewStore.getState().setEditingIndex(null);
  el.removeAttribute('contenteditable');
  restore(el, nodes);
}

/** The caret at the pointer (a click inside the element) or, for a double-click, the word under it: what the browser does in any editable text. */
function placeCaret(el: HTMLElement, at: { x: number; y: number } | null, word: boolean): void {
  const selection = window.getSelection();
  if (!selection) return;
  let range: Range | null = null;
  if (at) {
    const doc = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null; caretRangeFromPoint?: (x: number, y: number) => Range | null };
    const position = doc.caretPositionFromPoint?.(at.x, at.y);
    if (position && el.contains(position.offsetNode)) {
      range = document.createRange();
      range.setStart(position.offsetNode, position.offset);
    } else {
      const found = doc.caretRangeFromPoint?.(at.x, at.y) ?? null;
      if (found && el.contains(found.startContainer)) range = found;
    }
  }
  if (!range) {
    range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
  }
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
  const modifiable = selection as Selection & { modify?: (alter: string, direction: string, granularity: string) => void };
  if (word && modifiable.modify) {
    modifiable.modify('move', 'backward', 'word');
    modifiable.modify('extend', 'forward', 'word');
  }
}

function startEditing(target: Target, at: { x: number; y: number } | null = null, word = false): void {
  if (editing?.el === target.el) return;
  commit();
  hideLabel();
  const el = target.el;
  const rich = target.kind === 'richtext';
  const inline = rich && isInlineRich(el);
  editing = { el, before: rich ? (richMarkdown(el, inline) ?? '') : (el.textContent ?? ''), inline, nodes: Array.from(el.childNodes).map((node) => node.cloneNode(true)), target, rich };
  useEditPreviewStore.getState().setEditingIndex(target.index);
  el.setAttribute('contenteditable', rich ? 'true' : 'plaintext-only');
  if (!rich && el.contentEditable !== 'plaintext-only') el.setAttribute('contenteditable', 'true');
  el.focus();
  placeCaret(el, at, word);
}

const EDITABLE_KINDS = new Set(['heading', 'text', 'button', 'link']);

function canEdit(target: Target): boolean {
  if (!target.editable) return false;
  return target.kind === 'richtext' ? richMarkdown(target.el) !== null : EDITABLE_KINDS.has(target.kind ?? '');
}

/** Pasting into rich text inserts its plain text only: no foreign markup reaches the value. */
function insertPlainText(text: string): void {
  if (document.execCommand?.('insertText', false, text)) return;
  const selection = window.getSelection();
  if (!selection?.rangeCount) return;
  const range = selection.getRangeAt(0);
  range.deleteContents();
  // Line breaks become <br>: a raw newline in a text node cannot be written back.
  const node = document.createDocumentFragment();
  text.replace(/\r\n?/g, '\n').split('\n').forEach((line, i) => {
    if (i > 0) node.appendChild(document.createElement('br'));
    if (line) node.appendChild(document.createTextNode(line));
  });
  const last = node.lastChild;
  range.insertNode(node);
  if (last) range.setStartAfter(last);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
}

export interface ElementLayerOptions {
  /** The phone canvas frame (`touch=1`): no hover label, no `element:rect`, no scroll lock, no double-tap zoom. */
  touch?: boolean;
  /** The section or region click a stopped click meant (the wrapper's own handler never sees it): called once per click on a marked element. */
  onSectionClick?: (node: Element) => void;
}

/** Installs the element layer; returns the undo. */
export function installElementLayer({ touch: touchMode = false, onSectionClick }: ElementLayerOptions = {}): () => void {
  touch = touchMode;
  const onOver = (e: MouseEvent): void => {
    if (editing) return;
    const target = targetOf(e.target);
    // The selected element already wears its outline and tag.
    if (target && target.el !== selected?.el) showLabel(target);
    else hideLabel();
  };
  // The first click SELECTS (outline, type tag, element:click; no text selected, nothing editable); a click on the selected element,
  // or a double-click, starts editing there: the caret at the pointer, or the word under it; a click inside the element being edited
  // only moves the caret (the browser's).
  const onClick = (e: MouseEvent): void => {
    const target = targetOf(e.target);
    if (!target) {
      if (!editing) clearSelectedElement();
      return;
    }
    // Nothing on a marked element follows its link or runs its handler in the editor: not the link's default, and not a theme's own
    // delegated listener that never asks `defaultPrevented` (a slider stage that navigates to its slide's link). The click stops here;
    // the section or region click its wrapper would have sent is handed on after this layer's own message.
    e.preventDefault();
    e.stopPropagation();
    if (editing?.el !== target.el) {
      if (selected?.el === target.el && canEdit(target)) startEditing(target, { x: e.clientX, y: e.clientY }, e.detail >= 2);
      else {
        selectElement(target);
        send({ type: 'element:click', index: target.index, path: target.path, kind: target.kind, editable: target.editable, ...(target.scope ? { scope: target.scope } : {}), rect: rectOf(target.el) });
      }
    }
    if (e.target instanceof Element) onSectionClick?.(e.target);
  };
  const onKey = (e: KeyboardEvent): void => {
    // A key inside an IME composition (and Safari's Enter right after it, keyCode 229) is the IME's: never a commit or a cancel.
    if (e.isComposing || e.keyCode === 229) return;
    if (!editing) {
      // Esc leaves editing first; a second Esc lets go of the element.
      if (e.key === 'Escape' && selected) {
        clearSelectedElement();
        send({ type: 'element:deselect' });
      }
      return;
    }
    // In block rich text Enter starts a paragraph (Shift+Enter a line break); ⌘/Ctrl+Enter saves. Inline rich text is one line: Enter saves.
    if (e.key === 'Enter' && !e.shiftKey && (!editing.rich || editing.inline || e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      e.stopPropagation();
      commit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      cancel();
    }
  };
  const onPaste = (e: ClipboardEvent): void => {
    if (!editing?.rich || !editing.el.contains(e.target as Node)) return;
    e.preventDefault();
    insertPlainText(e.clipboardData?.getData('text/plain') ?? '');
  };
  const onDrop = (e: DragEvent): void => {
    if (!editing?.rich || !editing.el.contains(e.target as Node)) return;
    e.preventDefault();
    insertPlainText(e.dataTransfer?.getData('text/plain') ?? '');
  };
  const onFocusOut = (e: FocusEvent): void => {
    if (!editing || e.target !== editing.el) return;
    if (!composing) {
      commit();
      return;
    }
    // A blur ends the composition (its compositionend follows in the same turn); an IME that never sends one still gets its commit.
    afterComposition.commit = true;
    setTimeout(onCompositionEnd, 0);
  };
  const onCompositionStart = (e: CompositionEvent): void => {
    if (editing?.el.contains(e.target as Node)) composing = true;
  };
  const onCompositionEnd = (): void => {
    if (!composing) return;
    composing = false;
    const { commit: commitNow, clear } = afterComposition;
    afterComposition.commit = false;
    afterComposition.clear = false;
    if (commitNow) commit();
    if (clear) clearSelectedElement();
    soonRect();
  };
  // The page's own element label ("Heading") is the only label: the section's raw type name (the storefront's `::after` on a hovered or
  // selected section) is hidden while the element layer runs.
  const style = document.createElement('style');
  style.setAttribute('data-qk-element-style', '');
  style.textContent = (touch ? TOUCH_CSS : FRAME_LOCK_CSS) + SECTION_LABEL_CSS;
  document.head.appendChild(style);
  // The scroll only ever moved the box the dashboard is told about (the tag scrolls with the page): touch mode tells nobody.
  if (!touch) window.addEventListener('scroll', soonRect, { passive: true });
  window.addEventListener('resize', soonRect);
  const resizer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(soonRect) : null;
  resizer?.observe(document.documentElement);
  const mutations = typeof MutationObserver !== 'undefined' ? new MutationObserver(soonRect) : null;
  mutations?.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
  // A finger has no hover: no label in touch mode.
  if (!touch) document.addEventListener('mouseover', onOver);
  document.addEventListener('click', onClick, true);
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('focusout', onFocusOut);
  document.addEventListener('paste', onPaste, true);
  document.addEventListener('drop', onDrop, true);
  document.addEventListener('compositionstart', onCompositionStart, true);
  document.addEventListener('compositionend', onCompositionEnd, true);
  return () => {
    document.removeEventListener('mouseover', onOver);
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('focusout', onFocusOut);
    document.removeEventListener('paste', onPaste, true);
    document.removeEventListener('drop', onDrop, true);
    document.removeEventListener('compositionstart', onCompositionStart, true);
    document.removeEventListener('compositionend', onCompositionEnd, true);
    composing = false;
    afterComposition.commit = false;
    afterComposition.clear = false;
    cancel();
    hideLabel();
    style.remove();
    window.removeEventListener('scroll', soonRect);
    window.removeEventListener('resize', soonRect);
    resizer?.disconnect();
    mutations?.disconnect();
    clearSelectedElement();
    touch = false;
  };
}

/** Whether an element is being edited in place (the shortcut forwarder stays out of the way then). */
export function isEditingInPlace(): boolean {
  return editing !== null;
}
