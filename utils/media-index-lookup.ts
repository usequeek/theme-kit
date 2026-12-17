import type { ImageVariants, MediaIndex } from '../types/media';

/**
 * The tier map for a raw url, or null when there is no index, the url is not a
 * key of it, or the API sent null for it (an off-host image, an SVG, a legacy
 * upload) — the caller then keeps rendering the raw url.
 *
 * Not a client module: server code calls it too (a function exported from a
 * 'use client' module is only a client reference on the server, and calling it
 * throws in a production build). `media-index.tsx` re-exports it.
 */
export function lookupMediaIndex(index: MediaIndex | null | undefined, url: unknown): ImageVariants | null {
  if (!index || typeof url !== 'string' || !Object.prototype.hasOwnProperty.call(index, url)) {
    return null;
  }
  return index[url] ?? null;
}
