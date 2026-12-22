/**
 * Which parent pages may talk to the editor bridge. ONE list, provided by the storefront (the merchant dashboard's origin,
 * `<EditModeBridge editorOrigins>`), plus the local dev servers outside production.
 *
 * Every bridge message is taken from the editor only (`isFromEditor`).
 */

const LOCAL_DEV = /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/;

let configured: string[] = [];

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
