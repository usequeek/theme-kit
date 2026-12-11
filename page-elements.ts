/**
 * Elements inside a section, on the page itself (store canvas S8): the hover label, the click that selects one, and plain-text editing
 * in place. A theme marks what the merchant may touch with `data-queek-field="<path in the section's data>"` and
 * `data-queek-kind="heading|text|image|button|link"` (our own themes print them statically: a few bytes, inert for a shopper); nothing is ever
 * guessed from the words on the page. Only on `?edit=1&elements=1` (the store canvas's live frame): the classic editor is unchanged.
 *
 * Sections a theme draws from the store's records (product, collection, cart, search, 404, blog index, policies) have no `data-qk-block-index`:
 * their elements can be selected (for Queek AI's context) but never edited (`editable: false`).
 */
import { editorTargets } from './editor-origins';
import { useEditPreviewStore } from './stores/edit-preview-store';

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

export function kindLabel(kind: string | null): string {
  return (kind && KIND_LABELS[kind]) || 'Element';
}

/** What the merchant typed, as plain text: control characters out, line breaks and runs of spaces collapsed, cut at FIELD_VALUE_MAX. */
export function sanitiseFieldValue(raw: string): string {
  // eslint-disable-next-line no-control-regex
  return raw.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, FIELD_VALUE_MAX);
}

function send(payload: Record<string, unknown>): void {
  if (typeof window === 'undefined' || window.parent === window) return;
  for (const origin of editorTargets()) window.parent.postMessage({ source: MESSAGE_SOURCE, ...payload }, origin);
}

interface Target {
  el: HTMLElement;
  index: number | null;
  path: string;
  kind: string | null;
  editable: boolean;
}

/** The marked element under `node`, with the section it sits in. A section drawn from records (no block index) is not editable. */
export function targetOf(node: EventTarget | null): Target | null {
  const el = (node as Element | null)?.closest?.<HTMLElement>(FIELD) ?? null;
  if (!el) return null;
  const path = el.getAttribute('data-queek-field') ?? '';
  if (!path) return null;
  const section = el.closest<HTMLElement>(SECTION);
  const index = section ? Number(section.getAttribute('data-qk-block-index')) : null;
  return { el, index, path, kind: el.getAttribute('data-queek-kind'), editable: index !== null && Number.isInteger(index) };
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

let label: HTMLElement | null = null;
let selected: { index: number | null; path: string; last: string } | null = null;
let rectTimer: ReturnType<typeof setTimeout> | undefined;
export const ELEMENT_RECT_DEBOUNCE_MS = 100;

/** The marked element for the selection, found again after a re-render replaced the node. */
function selectedElement(): HTMLElement | null {
  if (!selected) return null;
  const root = selected.index === null ? document : document.querySelector<HTMLElement>(`[data-qk-block-index="${selected.index}"]`);
  if (!root) return null;
  return Array.from(root.querySelectorAll<HTMLElement>(FIELD)).find((el) => el.getAttribute('data-queek-field') === selected!.path) ?? null;
}

/** `element:rect {index, path, rect}` for the selected element, only when it moved (rect is null when the element is gone). */
function sendSelectedRect(force = false): void {
  if (!selected) return;
  const el = selectedElement();
  const rect = el ? rectOf(el) : null;
  const key = JSON.stringify(rect);
  if (!force && key === selected.last) return;
  selected.last = key;
  send({ type: 'element:rect', index: selected.index, path: selected.path, rect });
}

function soonRect(): void {
  if (!selected) return;
  clearTimeout(rectTimer);
  rectTimer = setTimeout(() => sendSelectedRect(), ELEMENT_RECT_DEBOUNCE_MS);
}

/** The dashboard let go of the element (`element:deselect`), or another thing was selected. */
export function clearSelectedElement(): void {
  selected = null;
  clearTimeout(rectTimer);
}

const SECTION_LABEL_CSS = `.qk-editable-block::after, .qk-editable-block[data-qk-selected="1"]::after { display: none !important; }`;
let outlined: HTMLElement | null = null;
let editing: { el: HTMLElement; before: string; target: Target } | null = null;

function hideLabel(): void {
  label?.remove();
  label = null;
  if (outlined) outlined.style.outline = outlined.dataset.qkWas ?? '';
  outlined = null;
}

function showLabel(target: Target): void {
  if (outlined === target.el) return;
  hideLabel();
  outlined = target.el;
  target.el.dataset.qkWas = target.el.style.outline;
  target.el.style.outline = '2px solid rgba(59, 130, 246, 0.9)';
  label = document.createElement('div');
  label.setAttribute('data-qk-element-label', '');
  label.textContent = kindLabel(target.kind);
  const rect = target.el.getBoundingClientRect();
  label.style.cssText = `position:fixed;z-index:2147483000;pointer-events:none;left:${Math.max(0, rect.left)}px;top:${Math.max(0, rect.top - 20)}px;background:rgba(59,130,246,.95);color:#fff;font:600 11px/1 ui-sans-serif,system-ui,sans-serif;padding:4px 6px;border-radius:4px`;
  document.body.appendChild(label);
}

function commit(): void {
  if (!editing) return;
  const { el, before, target } = editing;
  editing = null;
  useEditPreviewStore.getState().setEditingIndex(null);
  el.removeAttribute('contenteditable');
  const value = sanitiseFieldValue(el.innerText ?? el.textContent ?? '');
  if (value === sanitiseFieldValue(before)) {
    el.textContent = before;
    return;
  }
  el.textContent = value;
  send({ type: 'field:edit', index: target.index, path: target.path, value });
}

function cancel(): void {
  if (!editing) return;
  const { el, before } = editing;
  editing = null;
  useEditPreviewStore.getState().setEditingIndex(null);
  el.removeAttribute('contenteditable');
  el.textContent = before;
}

function startEditing(target: Target): void {
  if (editing?.el === target.el) return;
  commit();
  hideLabel();
  const el = target.el;
  editing = { el, before: el.textContent ?? '', target };
  useEditPreviewStore.getState().setEditingIndex(target.index);
  el.setAttribute('contenteditable', 'plaintext-only');
  if (el.contentEditable !== 'plaintext-only') el.setAttribute('contenteditable', 'true');
  el.focus();
  const range = document.createRange();
  range.selectNodeContents(el);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

/** Installs the element layer; returns the undo. */
export function installElementLayer(): () => void {
  const onOver = (e: MouseEvent): void => {
    if (editing) return;
    const target = targetOf(e.target);
    if (target) showLabel(target);
    else hideLabel();
  };
  const onClick = (e: MouseEvent): void => {
    const target = targetOf(e.target);
    if (!target) return;
    if (editing?.el === target.el) return;
    selected = { index: target.index, path: target.path, last: JSON.stringify(rectOf(target.el)) };
    send({ type: 'element:click', index: target.index, path: target.path, kind: target.kind, editable: target.editable, rect: rectOf(target.el) });
    // An image or rich text opens the dashboard's own control (a media picker, paragraphs): the page never follows the link it sits in.
    if (target.kind === 'image' || target.kind === 'richtext') e.preventDefault();
    else if (target.editable && (target.kind === 'heading' || target.kind === 'text' || target.kind === 'button' || target.kind === 'link')) {
      e.preventDefault();
      startEditing(target);
    }
  };
  const onKey = (e: KeyboardEvent): void => {
    if (!editing) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      commit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      cancel();
    }
  };
  const onFocusOut = (e: FocusEvent): void => {
    if (editing && e.target === editing.el) commit();
  };
  // The page's own element label ("Heading") is the only label: the section's raw type name (the storefront's `::after` on a hovered or
  // selected section) is hidden while the element layer runs.
  const style = document.createElement('style');
  style.setAttribute('data-qk-element-style', '');
  style.textContent = SECTION_LABEL_CSS;
  document.head.appendChild(style);
  window.addEventListener('scroll', soonRect, { passive: true });
  window.addEventListener('resize', soonRect);
  const resizer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(soonRect) : null;
  resizer?.observe(document.documentElement);
  const mutations = typeof MutationObserver !== 'undefined' ? new MutationObserver(soonRect) : null;
  mutations?.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
  document.addEventListener('mouseover', onOver);
  document.addEventListener('click', onClick, true);
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('focusout', onFocusOut);
  return () => {
    document.removeEventListener('mouseover', onOver);
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('focusout', onFocusOut);
    cancel();
    hideLabel();
    style.remove();
    window.removeEventListener('scroll', soonRect);
    window.removeEventListener('resize', soonRect);
    resizer?.disconnect();
    mutations?.disconnect();
    clearSelectedElement();
  };
}

/** Whether an element is being edited in place (the shortcut forwarder stays out of the way then). */
export function isEditingInPlace(): boolean {
  return editing !== null;
}
