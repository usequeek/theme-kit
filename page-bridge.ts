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

/**
 * Tells the listed editor page how tall this page is: now, then again when it grows or shrinks by more than SIZE_MOVE_PX (or its
 * width changes), after a 150 ms lull. The board sizes a frame to its page with it.
 */
export function startPageSize(): void {
  if (typeof window === 'undefined' || window.parent === window) return;
  // Already running: announce now (the storefront's origin list may have arrived after the first attempt found no one to tell).
  if (flushSize) return flushSize();
  let last = { height: -Infinity, width: -Infinity };
  let timer: ReturnType<typeof setTimeout> | undefined;

  const send = (): void => {
    const height = document.documentElement.scrollHeight;
    const width = document.documentElement.clientWidth;
    if (Math.abs(height - last.height) <= SIZE_MOVE_PX && width === last.width) return;
    const targets = editorTargets();
    if (targets.length === 0) return;
    last = { height, width };
    for (const origin of targets) post(window.parent, origin, { type: 'page:size', height, width });
  };
  const soon = (): void => {
    clearTimeout(timer);
    timer = setTimeout(send, SIZE_DEBOUNCE_MS);
  };

  flushSize = send;
  send();
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(soon).observe(document.documentElement);
  window.addEventListener('resize', soon);
}

/** Test seam. */
export function resetPageSize(): void {
  flushSize = null;
}

const TYPING = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]';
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
