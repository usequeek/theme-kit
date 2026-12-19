import { rasterise as defaultRasterise, type Rasteriser } from './capture-adapter';

/**
 * The editor bridge's `page:capture`: a picture of the whole page, what the viewer sees, or one section, as a WebP data URL that
 * fits `maxBytes`. The bridge (edit-mode-active.tsx) answers it to a listed editor origin only; this module does the work.
 */

export type CaptureScope = 'page' | 'viewport' | 'section';

export interface CaptureRequest {
  id: string;
  scope: CaptureScope;
  index?: number;
  maxHeight?: number;
  pixelRatio?: number;
  format?: 'webp' | 'jpeg';
  quality?: number;
  maxBytes?: number;
}

export type CaptureError = 'timeout' | 'too_large' | 'failed' | 'origin';

export type CaptureResult =
  | { id: string; ok: true; dataUrl: string; width: number; height: number; bytes: number; ms: number }
  | { id: string; ok: false; error: CaptureError };

export const CAPTURE_DEFAULTS = { maxHeight: 4000, pixelRatio: 0.5, format: 'webp', quality: 0.8, maxBytes: 400_000 } as const;
/** Quality steps tried (never above the requested one), then the picture is scaled down by these factors at the last step's quality. */
const QUALITY_STEPS = [0.6, 0.45] as const;
const SCALE_STEPS = [0.8, 0.64, 0.5] as const;
/** The whole capture, waits included. */
export const CAPTURE_TIMEOUT_MS = 25_000;
/** How long a capture waits for the images in range, and for the fonts. */
export const CAPTURE_IMAGES_CAP_MS = 4000;
export const CAPTURE_FONTS_CAP_MS = 3000;

/** A deliberate stop, so a timeout is told apart from a library failure. */
class CaptureFailure extends Error {
  constructor(readonly code: CaptureError) {
    super(code);
  }
}

function within<T>(work: Promise<T>, ms: number, code: CaptureError): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new CaptureFailure(code)), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

const capped = (promise: Promise<unknown>, ms: number): Promise<void> =>
  Promise.race([promise.then(() => undefined, () => undefined), new Promise<void>((resolve) => setTimeout(resolve, ms))]);

/** Bytes a data URL decodes to. */
export function dataUrlBytes(dataUrl: string): number {
  const comma = dataUrl.indexOf(',');
  const body = dataUrl.length - comma - 1;
  const padding = dataUrl.endsWith('==') ? 2 : dataUrl.endsWith('=') ? 1 : 0;
  return Math.floor((body * 3) / 4) - padding;
}

function encode(canvas: HTMLCanvasElement, format: 'webp' | 'jpeg', quality: number): { dataUrl: string; bytes: number } {
  const mime = format === 'jpeg' ? 'image/jpeg' : 'image/webp';
  let dataUrl = canvas.toDataURL(mime, quality);
  // A browser that cannot write WebP hands back a PNG: a JPEG is the smaller honest fallback.
  if (!dataUrl.startsWith(`data:${mime}`)) dataUrl = canvas.toDataURL('image/jpeg', quality);
  return { dataUrl, bytes: dataUrlBytes(dataUrl) };
}

function scaled(source: HTMLCanvasElement, factor: number): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(source.width * factor));
  out.height = Math.max(1, Math.round(source.height * factor));
  const context = out.getContext('2d');
  if (!context) throw new CaptureFailure('failed');
  context.drawImage(source, 0, 0, out.width, out.height);
  return out;
}

/** Encodes `canvas` to at most `maxBytes`: the asked quality, then 0.6, then 0.45, then smaller pictures at 0.45. Null when nothing fits. */
export function encodeWithin(
  canvas: HTMLCanvasElement,
  { format, quality, maxBytes }: { format: 'webp' | 'jpeg'; quality: number; maxBytes: number },
): { dataUrl: string; bytes: number; width: number; height: number } | null {
  const qualities = [quality, ...QUALITY_STEPS.filter((step) => step < quality)];
  for (const step of qualities) {
    const out = encode(canvas, format, step);
    if (out.bytes <= maxBytes) return { ...out, width: canvas.width, height: canvas.height };
  }
  const last = qualities[qualities.length - 1];
  for (const factor of SCALE_STEPS) {
    const smaller = scaled(canvas, factor);
    const out = encode(smaller, format, last);
    if (out.bytes <= maxBytes) return { ...out, width: smaller.width, height: smaller.height };
  }
  return null;
}

/**
 * Waits until the pictures in `root` that start within its first `height` CSS px are loaded and decoded: lazy ones are made
 * eager first. A picture starting lower is never in the kept area, so it is neither loaded nor waited for (a long page's
 * below-the-fold lazy images used to hold every capture to the cap). Capped, so a capture always happens.
 */
export async function waitForImages(root: HTMLElement, capMs = CAPTURE_IMAGES_CAP_MS, height = Infinity): Promise<void> {
  const rootTop = root.getBoundingClientRect().top;
  const images = Array.from(root.querySelectorAll('img')).filter((img) => img.getBoundingClientRect().top - rootTop < height);
  images.forEach((img) => {
    if (img.getAttribute('loading') === 'lazy' && !img.complete) img.setAttribute('loading', 'eager');
  });
  const pending = images
    .filter((img) => !img.complete)
    .map((img) => new Promise<void>((resolve) => {
      img.addEventListener('load', () => resolve(), { once: true });
      img.addEventListener('error', () => resolve(), { once: true });
    }));
  await capped(Promise.all(pending), capMs);
  await capped(Promise.all(images.map((img) => (img.decode ? img.decode() : Promise.resolve()))), capMs);
}

/**
 * The elements under `root` that lie wholly below its first `height` CSS px, only the highest of each branch (its subtree goes
 * with it): the capture keeps that area alone, so these are left out of the drawing. An element with no box of its own
 * (`display: contents`, a zero rect) is looked into, never left out on its rect.
 */
export function outsideArea(root: HTMLElement, height: number): Set<Element> {
  const rootTop = root.getBoundingClientRect().top;
  const outside = new Set<Element>();
  const walk = (parent: Element): void => {
    for (const child of Array.from(parent.children)) {
      const rect = child.getBoundingClientRect();
      if ((rect.width > 0 || rect.height > 0) && rect.top - rootTop >= height) outside.add(child);
      else walk(child);
    }
  };
  walk(root);
  return outside;
}

/** How long a capture waits for a section's in-flight draft render (`data-qk-pending`) before shooting anyway. */
export const CAPTURE_PENDING_CAP_MS = 2000;

/**
 * Resolves once the section has no in-flight draft render: neither it nor anything inside it carries
 * `data-qk-pending` (set by a Liquid section while the editor's latest draft is being rendered). Never waits longer
 * than `capMs`, so a capture always happens; a React theme's sections never carry the attribute and resolve at once.
 */
export function waitForSectionSettled(el: HTMLElement, capMs = CAPTURE_PENDING_CAP_MS): Promise<void> {
  const pending = (): boolean => el.hasAttribute('data-qk-pending') || el.querySelector('[data-qk-pending]') !== null;
  if (!pending()) return Promise.resolve();
  return new Promise((resolve) => {
    const observer = new MutationObserver(() => {
      if (!pending()) finish();
    });
    const timer = setTimeout(finish, capMs);
    function finish(): void {
      observer.disconnect();
      clearTimeout(timer);
      resolve();
    }
    observer.observe(el, { attributes: true, attributeFilter: ['data-qk-pending'], subtree: true, childList: true });
  });
}

async function settle(root: HTMLElement, height: number): Promise<void> {
  await capped(document.fonts?.ready ?? Promise.resolve(), CAPTURE_FONTS_CAP_MS);
  await waitForImages(root, CAPTURE_IMAGES_CAP_MS, height);
  await waitForSectionSettled(root);
}

interface Region {
  element: HTMLElement;
  /** Area to draw, CSS px, from the element's top-left. */
  width: number;
  height: number;
  /** Rows (CSS px) to cut off the top of the drawn area: the viewport scope draws from the page top and keeps the part in view. */
  cropTop: number;
  cropHeight: number | null;
}

function regionFor(request: CaptureRequest, maxHeight: number): Region {
  const doc = document.documentElement;
  if (request.scope === 'section') {
    const el = document.querySelector<HTMLElement>(`[data-qk-block-index="${Number(request.index)}"]`);
    if (!el || request.index === undefined) throw new CaptureFailure('failed');
    const rect = el.getBoundingClientRect();
    return { element: el, width: Math.round(rect.width), height: Math.min(Math.round(rect.height), maxHeight), cropTop: 0, cropHeight: null };
  }
  const width = doc.clientWidth;
  const full = Math.min(doc.scrollHeight, maxHeight);
  if (request.scope === 'viewport') {
    const view = Math.min(window.innerHeight, full);
    const top = Math.max(0, Math.min(Math.round(window.scrollY), full - view));
    return { element: doc, width, height: top + view, cropTop: top, cropHeight: view };
  }
  return { element: doc, width, height: full, cropTop: 0, cropHeight: null };
}

function crop(source: HTMLCanvasElement, ratio: number, top: number, height: number): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = source.width;
  out.height = Math.max(1, Math.round(height * ratio));
  const context = out.getContext('2d');
  if (!context) throw new CaptureFailure('failed');
  context.drawImage(source, 0, Math.round(top * ratio), source.width, out.height, 0, 0, out.width, out.height);
  return out;
}

/** The page's own background (body, else the root), white when it paints none: a picture is never transparent. */
export function pageBackground(): string {
  for (const el of [document.body, document.documentElement]) {
    const color = el ? getComputedStyle(el).backgroundColor : '';
    if (color && color !== 'transparent' && !/^rgba\(\s*0,\s*0,\s*0,\s*0\s*\)$/.test(color)) return color;
  }
  return '#ffffff';
}

export interface CaptureDeps {
  rasterise?: Rasteriser;
  now?: () => number;
}

/** Takes the picture a `page:capture` message asked for. Never throws: a refusal is a result. */
export async function capturePage(request: CaptureRequest, deps: CaptureDeps = {}): Promise<CaptureResult> {
  const { id } = request;
  const now = deps.now ?? (() => performance.now());
  const started = now();
  const options = {
    maxHeight: request.maxHeight ?? CAPTURE_DEFAULTS.maxHeight,
    pixelRatio: request.pixelRatio ?? CAPTURE_DEFAULTS.pixelRatio,
    format: request.format === 'jpeg' ? ('jpeg' as const) : ('webp' as const),
    quality: request.quality ?? CAPTURE_DEFAULTS.quality,
    maxBytes: request.maxBytes ?? CAPTURE_DEFAULTS.maxBytes,
  };
  try {
    const picture = await within(
      (async () => {
        const region = regionFor(request, options.maxHeight);
        await settle(region.element, region.height);
        // Measured after the images in the area settled, so the cut matches the layout that is drawn.
        const outside = outsideArea(region.element, region.height);
        let canvas = await (deps.rasterise ?? defaultRasterise)(region.element, {
          pixelRatio: options.pixelRatio,
          width: region.width,
          height: region.height,
          backgroundColor: pageBackground(),
          ...(outside.size > 0 ? { keep: (el: Element) => !outside.has(el) } : {}),
        });
        if (region.cropHeight !== null) canvas = crop(canvas, options.pixelRatio, region.cropTop, region.cropHeight);
        return encodeWithin(canvas, options);
      })(),
      CAPTURE_TIMEOUT_MS,
      'timeout',
    );
    if (!picture) return { id, ok: false, error: 'too_large' };
    return { id, ok: true, dataUrl: picture.dataUrl, width: picture.width, height: picture.height, bytes: picture.bytes, ms: Math.round(now() - started) };
  } catch (error) {
    if (error instanceof CaptureFailure) return { id, ok: false, error: error.code };
    // A canvas the page's own images tainted refuses to be read: the browser says SecurityError.
    if (error instanceof DOMException && error.name === 'SecurityError') return { id, ok: false, error: 'origin' };
    return { id, ok: false, error: 'failed' };
  }
}

/** One capture at a time: two full-page rasterisations at once would each be slower and could drop the page. */
let queue: Promise<unknown> = Promise.resolve();

export function captureQueued(request: CaptureRequest, deps?: CaptureDeps): Promise<CaptureResult> {
  const run = queue.then(() => capturePage(request, deps));
  queue = run.catch(() => undefined);
  return run;
}
