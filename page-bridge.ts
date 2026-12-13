import { MAX_WAIT_MS, debounceMax } from './debounce';
import { editorTargets, isEditorOrigin, notePeerOrigin } from './editor-origins';
import { captureQueued, type CaptureRequest, type CaptureScope } from './page-capture';
import { buildOutline, pageHtml } from './page-outline';

/**
 * The editor bridge's `page:*` messages (contract: queek-storefront docs/liquid-themes/contract.md §1e.4). They read the page, so
 * every one is answered to a listed editor origin only (editor-origins.ts), and the answer is addressed to that origin, never
 * to `'*'`. Anything else, an opaque (`null`) origin included, gets no reply at all.
 */

const MESSAGE_SOURCE = 'queek-storefront';
const SCOPES: readonly CaptureScope[] = ['page', 'viewport', 'section'];
/** The page's height is re-announced when it moved by more than this, after this long without another resize. */
export const SIZE_MOVE_PX = 4;
export const SIZE_DEBOUNCE_MS = 150;

type Payload = Record<string, unknown>;

function post(target: Window | null, origin: string, payload: Payload): void {
  target?.postMessage({ source: MESSAGE_SOURCE, ...payload }, origin);
}

const finite = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);

function captureRequest(data: Payload, id: string): CaptureRequest | null {
  const scope = SCOPES.find((candidate) => candidate === data.scope);
  if (!scope) return null;
  const index = finite(data.index);
  if (scope === 'section' && index === undefined) return null;
  return {
    id,
    scope,
    ...(index !== undefined ? { index } : {}),
    ...(finite(data.maxHeight) !== undefined ? { maxHeight: Math.min(Math.max(finite(data.maxHeight) as number, 100), 16_000) } : {}),
    ...(finite(data.pixelRatio) !== undefined ? { pixelRatio: Math.min(Math.max(finite(data.pixelRatio) as number, 0.1), 2) } : {}),
    ...(data.format === 'jpeg' || data.format === 'webp' ? { format: data.format } : {}),
    ...(finite(data.quality) !== undefined ? { quality: Math.min(Math.max(finite(data.quality) as number, 0.1), 1) } : {}),
    ...(finite(data.maxBytes) !== undefined ? { maxBytes: Math.max(finite(data.maxBytes) as number, 10_000) } : {}),
  };
}

/** Answers one `page:capture`, `page:outline` or `page:html`. Returns false for any other message type. */
export async function handlePageMessage(event: MessageEvent): Promise<boolean> {
  const data = event.data as Payload;
  const type = typeof data.type === 'string' ? data.type : '';
  if (type !== 'page:capture' && type !== 'page:outline' && type !== 'page:html') return false;
  if (!isEditorOrigin(event.origin)) return true;

  notePeerOrigin(event.origin);
  const id = typeof data.id === 'string' || typeof data.id === 'number' ? String(data.id) : '';
  const target = (event.source as Window | null) ?? window.parent;
  const reply = (payload: Payload): void => post(target, event.origin, { type: type === 'page:capture' ? 'page:captured' : type === 'page:outline' ? 'page:outlined' : 'page:html', id, ...payload });

  try {
    if (type === 'page:capture') {
      const request = captureRequest(data, id);
      reply(request ? await captureQueued(request) : { ok: false, error: 'failed' });
    } else if (type === 'page:outline') {
      const { outline, bytes } = buildOutline();
      reply({ ok: true, outline, bytes });
    } else {
      reply({ ok: true, html: pageHtml() });
    }
  } catch {
    reply(type === 'page:capture' ? { ok: false, error: 'failed' } : { ok: false });
  }
  return true;
}

let flushSize: (() => void) | null = null;
let stopSize: (() => void) | null = null;

/**
 * Tells the listed editor page how tall this page is: now, then again when it grows or shrinks by more than SIZE_MOVE_PX (or its
 * width changes), after a 150 ms lull. The board sizes a frame to its page with it.
 */
/**
 * The page's own height, never smaller than what it draws. In the store canvas's live frame (`content: true`) the frame is as tall as this
 * answer, so `scrollHeight` could never shrink again (it is at least the frame's height): the height is the lowest edge of what the
 * body draws instead (fixed and hidden things do not count).
 */
export function contentHeight(doc: Document = document): number {
  const win = doc.defaultView;
  const top = win?.scrollY ?? 0;
  let bottom = 0;
  for (const el of Array.from(doc.body?.children ?? [])) {
    const style = win?.getComputedStyle(el);
    if (!style || style.position === 'fixed' || style.display === 'none' || el.getAttribute('aria-hidden') === 'true') continue;
    const box = el.getBoundingClientRect();
    if (box.height === 0) continue;
    bottom = Math.max(bottom, box.bottom + top + (parseFloat(style.marginBottom) || 0));
  }
  return Math.ceil(bottom > 0 ? bottom : doc.documentElement.scrollHeight);
}

export function startPageSize(options: { content?: boolean } = {}): void {
  if (typeof window === 'undefined' || window.parent === window) return;
  // Already running: announce now (the storefront's origin list may have arrived after the first attempt found no one to tell).
  if (flushSize) return flushSize();
  let last = { height: -Infinity, width: -Infinity };
  const debounced = debounceMax(() => send(), SIZE_DEBOUNCE_MS, MAX_WAIT_MS);

  const send = (): void => {
    // A late observer or timer can fire after the page (or a test's DOM) is gone.
    if (typeof document === 'undefined') return;
    const height = options.content ? contentHeight() : document.documentElement.scrollHeight;
    const width = document.documentElement.clientWidth;
    if (Math.abs(height - last.height) <= SIZE_MOVE_PX && width === last.width) return;
    const targets = editorTargets();
    if (targets.length === 0) return;
    last = { height, width };
    for (const origin of targets) post(window.parent, origin, { type: 'page:size', height, width });
  };
  const soon = debounced.call;

  flushSize = send;
  send();
  const observers: Array<{ disconnect: () => void }> = [];
  const watch = (observer: { disconnect: () => void }, observe: () => void): void => {
    observers.push(observer);
    observe();
  };
  stopSize = () => {
    window.removeEventListener('resize', soon);
    document.removeEventListener('load', soon, true);
    observers.forEach((o) => o.disconnect());
    debounced.cancel();
  };
  if (typeof ResizeObserver !== 'undefined') {
    const root = new ResizeObserver(soon);
    watch(root, () => root.observe(document.documentElement));
  }
  window.addEventListener('resize', soon);
  if (options.content) {
    // A page that grows or shrinks without its root's box moving (an image or font arriving, a draft re-render, a preview): the body's
    // children, late loads and the font set all ask for a fresh measurement.
    if (typeof ResizeObserver !== 'undefined') {
      const children = new ResizeObserver(soon);
      watch(children, () => Array.from(document.body?.children ?? []).forEach((child) => children.observe(child)));
    }
    if (typeof MutationObserver !== 'undefined') {
      const mutations = new MutationObserver(soon);
      watch(mutations, () => mutations.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'src', 'srcset'] }));
    }
    document.addEventListener('load', soon, true);
    void document.fonts?.ready.then(soon, () => undefined);
  }
}

/** Test seam: also stops the listeners and observers `startPageSize` installed. */
export function resetPageSize(): void {
  stopSize?.();
  stopSize = null;
  flushSize = null;
}

const TYPING = 'input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]';
const FORWARDED_KEYS = new Set(['Escape', 'ArrowUp', 'ArrowDown']);

/**
 * Keyboard focus inside this frame leaves the dashboard's shortcuts (Ctrl/⌘K, Esc, the section arrows) deaf, because a framed document
 * swallows its keys. They are handed up as `{type:'key', key, meta, ctrl, shift}` to the listed editor page, never to `'*'`, and never
 * while the shopper-side field being typed in is an input. Returns true when the key was passed on (the frame then ignores it).
 */
export function forwardKey(event: KeyboardEvent): boolean {
  if (typeof window === 'undefined' || window.parent === window) return false;
  const target = event.target as Element | null;
  if (target?.closest?.(TYPING)) return false;
  const mod = event.metaKey || event.ctrlKey;
  const wanted = (mod && event.key.toLowerCase() === 'k') || (!mod && !event.altKey && FORWARDED_KEYS.has(event.key));
  if (!wanted) return false;
  const targets = editorTargets();
  if (targets.length === 0) return false;
  for (const origin of targets) post(window.parent, origin, { type: 'key', key: event.key, meta: event.metaKey, ctrl: event.ctrlKey, shift: event.shiftKey });
  event.preventDefault();
  return true;
}

/**
 * The live frame is as tall as its page and its own document never scrolls (`overflow: hidden`), so the wheel over it would do nothing:
 * it is handed up instead, `{type:'wheel', deltaX, deltaY, deltaMode, ctrlKey, metaKey, clientX, clientY}` (clientX/Y in the frame's CSS px),
 * to the listed editor origin only, and the dashboard pans its camera. Deltas arriving within one animation frame are summed into one
 * message (nothing lost, nothing flooding); a trackpad pinch (a wheel with `ctrlKey`) goes the same way. Returns the undo.
 */
export function startWheelForward(): () => void {
  if (typeof window === 'undefined' || window.parent === window) return () => undefined;
  let pending: { deltaX: number; deltaY: number; deltaMode: number; ctrlKey: boolean; metaKey: boolean; clientX: number; clientY: number } | null = null;
  let frame = 0;
  const flush = (): void => {
    frame = 0;
    const message = pending;
    pending = null;
    if (!message) return;
    for (const origin of editorTargets()) post(window.parent, origin, { type: 'wheel', ...message });
  };
  const onWheel = (event: WheelEvent): void => {
    if (editorTargets().length === 0) return;
    event.preventDefault();
    // A different unit or a pinch against a scroll is a different gesture: the pending sum goes first.
    if (pending && (pending.deltaMode !== event.deltaMode || pending.ctrlKey !== event.ctrlKey)) {
      cancelAnimationFrame(frame);
      flush();
    }
    pending = {
      deltaX: (pending?.deltaX ?? 0) + event.deltaX,
      deltaY: (pending?.deltaY ?? 0) + event.deltaY,
      deltaMode: event.deltaMode,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      clientX: event.clientX,
      clientY: event.clientY,
    };
    if (!frame) frame = requestAnimationFrame(flush);
  };
  document.addEventListener('wheel', onWheel, { passive: false, capture: true });
  return () => {
    document.removeEventListener('wheel', onWheel, { capture: true });
    if (frame) cancelAnimationFrame(frame);
    pending = null;
    frame = 0;
  };
}

export interface SectionRect {
  /** The section's index in the page's blocks; null for a section the theme draws from the store's records (product, cart, ...). */
  index: number | null;
  type: string;
  variant?: string;
  /** In the frame's CSS px, from the top-left of the DOCUMENT (add `scrollY` for the viewport). */
  top: number;
  left: number;
  width: number;
  height: number;
  /** False on a page drawn from records: its elements can be selected for Queek AI, never edited, no insert handles. */
  editable: boolean;
}

/** Every section's rect: the page's own blocks (editable) or, on a page drawn from records, its Liquid sections (not editable). */
export function collectSectionRects(doc: Document = document): SectionRect[] {
  const win = doc.defaultView;
  const scrollX = win?.scrollX ?? 0;
  const scrollY = win?.scrollY ?? 0;
  const blocks = Array.from(doc.querySelectorAll<HTMLElement>('[data-qk-block-index]'));
  const nodes = blocks.length > 0 ? blocks : Array.from(doc.querySelectorAll<HTMLElement>('main [data-qk-section], .qk-section[data-qk-section]'));
  return nodes.map((el) => {
    const rect = el.getBoundingClientRect();
    const isBlock = blocks.length > 0;
    const section = el.getAttribute('data-qk-section') ?? '';
    const [type, variant] = isBlock ? [el.getAttribute('data-qk-block-type') ?? '', el.getAttribute('data-qk-block-variant') ?? undefined] : section.split('--');
    return {
      index: isBlock ? Number(el.getAttribute('data-qk-block-index')) : null,
      type: type ?? '',
      ...(variant ? { variant } : {}),
      top: Math.round(rect.top + scrollY),
      left: Math.round(rect.left + scrollX),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      editable: isBlock,
    };
  });
}

export const RECTS_DEBOUNCE_MS = 150;
let flushRects: (() => void) | null = null;
let stopRects: (() => void) | null = null;

/**
 * `section:rects` {sections, scrollY, viewport:{width,height}, editable}: where every section is, so the dashboard can anchor its floating bar
 * and place its "+" handles. Sent to the listed editor origin on ready, and again (debounced 150 ms, only when something moved) after a resize,
 * a scroll, or the DOM changing (a `blocks:set` render, an image loading).
 */
export function startSectionRects(): void {
  if (typeof window === 'undefined' || window.parent === window) return;
  if (flushRects) return flushRects();
  let last = '';
  const debounced = debounceMax(() => send(), RECTS_DEBOUNCE_MS, MAX_WAIT_MS);
  const send = (): void => {
    // A late observer or timer can fire after the page (or a test's DOM) is gone.
    if (typeof document === 'undefined') return;
    const targets = editorTargets();
    if (targets.length === 0) return;
    const sections = collectSectionRects();
    const payload = { type: 'section:rects', sections, scrollY: Math.round(window.scrollY), viewport: { width: document.documentElement.clientWidth, height: window.innerHeight }, editable: sections.length > 0 && sections.every((s) => s.editable) };
    const key = JSON.stringify([sections, payload.viewport]);
    if (key === last) return;
    last = key;
    for (const origin of targets) post(window.parent, origin, payload);
  };
  const soon = debounced.call;
  flushRects = send;
  send();
  window.addEventListener('resize', soon);
  window.addEventListener('scroll', soon, { passive: true });
  const resizer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(soon) : null;
  resizer?.observe(document.documentElement);
  const mutations = typeof MutationObserver !== 'undefined' ? new MutationObserver(soon) : null;
  mutations?.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
  stopRects = () => {
    window.removeEventListener('resize', soon);
    window.removeEventListener('scroll', soon);
    resizer?.disconnect();
    mutations?.disconnect();
    debounced.cancel();
  };
}

/** Test seam: also stops the listeners and observers `startSectionRects` installed. */
export function resetSectionRects(): void {
  stopRects?.();
  stopRects = null;
  flushRects = null;
}

/** Event Timing entries at or over this long are observed (the API's floor; INP counts nothing shorter). */
export const EVENT_TIMING_THRESHOLD_MS = 16;
/** At most one `perf:event` per this long, and only after an interaction: nothing while the merchant does nothing. */
export const EVENT_TIMING_FLUSH_MS = 1000;
/** Interactions per message; a burst beyond it inside one window is dropped (INP needs the slow ones, not every one). */
export const EVENT_TIMING_MAX_EVENTS = 20;

/**
 * Touch mode: INP measured where the taps land. The dashboard's own INP never sees an interaction inside this frame, so the frame reports
 * its Event Timing entries for taps and keys (`interactionId` > 0) as `perf:event {events: [{name, duration, interactionId}]}`: the longest
 * entry per interaction, at most EVENT_TIMING_MAX_EVENTS per message, at most one message per EVENT_TIMING_FLUSH_MS, to the listed editor
 * origin only. Nothing where the browser has no Event Timing (Safari). Returns the undo.
 */
export function startEventTiming(): () => void {
  if (typeof window === 'undefined' || window.parent === window || typeof PerformanceObserver === 'undefined' || !PerformanceObserver.supportedEntryTypes?.includes('event')) return () => undefined;
  const pending = new Map<number, { name: string; duration: number }>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = (): void => {
    timer = null;
    const events = Array.from(pending, ([interactionId, entry]) => ({ name: entry.name, duration: entry.duration, interactionId }));
    pending.clear();
    if (events.length === 0) return;
    for (const origin of editorTargets()) post(window.parent, origin, { type: 'perf:event', events });
  };
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries() as Array<PerformanceEntry & { interactionId?: number }>) {
      const id = entry.interactionId ?? 0;
      if (id === 0) continue;
      const seen = pending.get(id);
      if (seen ? entry.duration <= seen.duration : pending.size >= EVENT_TIMING_MAX_EVENTS) continue;
      pending.set(id, { name: entry.name, duration: Math.round(entry.duration) });
    }
    if (pending.size > 0 && timer === null) timer = setTimeout(flush, EVENT_TIMING_FLUSH_MS);
  });
  observer.observe({ type: 'event', durationThreshold: EVENT_TIMING_THRESHOLD_MS } as PerformanceObserverInit);
  return () => {
    observer.disconnect();
    if (timer !== null) clearTimeout(timer);
    timer = null;
    pending.clear();
  };
}
