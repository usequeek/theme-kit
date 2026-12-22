/**
 * Which parent pages may talk to the editor bridge. ONE list, provided by the storefront (the merchant dashboard's origin,
 * `<EditModeBridge editorOrigins>`), plus the local dev servers outside production.
 *
 * Every bridge message is taken from the editor only (`isFromEditor`). A message that reads the page (a picture, its text, its
 * HTML) is answered to a listed origin only, and the reply is addressed to that origin, never to `'*'`.
 */

const LOCAL_DEV = /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/;

let configured: string[] = [];
/** The origin of the last listed parent that spoke, so a later push (`page:size`) goes to exactly that page. */
let peer: string | null = null;

function normalise(origin: string): string | null {
  try {
    const parsed = new URL(origin);
    return parsed.origin === 'null' ? null : parsed.origin;
  } catch {
    return null;
  }
}

/** The storefront's list of editor origins (the dashboard). Replaces the previous list; unparsable entries are dropped. */
export function setEditorOrigins(origins: readonly string[] | undefined): void {
  configured = (origins ?? []).map(normalise).filter((origin): origin is string => origin !== null);
}

export function hasEditorOrigins(): boolean {
  return configured.length > 0;
}

function localDevAllowed(): boolean {
  return process.env.NODE_ENV !== 'production';
}

/** True for a listed origin. An opaque origin (`'null'`, a sandboxed or `srcdoc` parent) is never listed. */
export function isEditorOrigin(origin: string): boolean {
  if (!origin || origin === 'null') return false;
  return configured.includes(origin) || (localDevAllowed() && LOCAL_DEV.test(origin));
}

/**
 * True for a message from the editor: the page that frames this one, when its origin is listed, or this page itself, which is how
 * the Queek mobile app posts (its WebView runs the call inside the page).
 */
export function isFromEditor(event: MessageEvent): boolean {
  if (event.source === window) return event.origin === window.location.origin;
  return event.source === window.parent && isEditorOrigin(event.origin);
}

/** Remembers the listed parent that just spoke. */
export function notePeerOrigin(origin: string): void {
  peer = origin;
}

/**
 * Where a message the frame starts itself (`page:size`) may go: the parent that spoke, else the page that framed us
 * (`location.ancestorOrigins`, when the browser has it and it is listed), else every listed origin. The browser delivers a
 * message only to a window whose origin matches its target, so naming the rest delivers nothing.
 */
export function editorTargets(): string[] {
  if (peer) return [peer];
  const framer = typeof location !== 'undefined' ? location.ancestorOrigins?.[0] : undefined;
  if (framer && isEditorOrigin(framer)) return [framer];
  return configured;
}

/** Test seam. */
export function resetEditorOrigins(): void {
  configured = [];
  peer = null;
}
