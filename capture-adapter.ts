/**
 * The ONE place the page-capture library is named. Everything that photographs the page (the section capture Queek AI reads, the
 * canvas's page and viewport pictures) asks for a canvas here and encodes it itself, so swapping the library is a change to this
 * file alone. The library is loaded with a dynamic import, and only the edit-mode chunk calls it: a shopper's page never
 * downloads a byte of it.
 *
 * Library: `@zumer/snapdom` (MIT), picked on 11/12/26 over `html-to-image` and `modern-screenshot` by measurement on real editor
 * frames (3 themes x Home, product, collection x 1280 and 390 wide): same picture quality to within 0.02 points of pixel
 * difference from a browser screenshot (best in 16 of 18 cells), 4x faster (median 114 ms against 465 to 522), and the only one
 * of the three that is fast in Firefox and WebKit (html-to-image does not run in Firefox at all). Pinned to an exact version: it
 * releases about weekly.
 */

export interface RasterOptions {
  /** Output pixels per CSS pixel. */
  pixelRatio: number;
  /** The area drawn, in CSS px from the element's top-left (default: the element's own size). Only the part inside it is kept. */
  width?: number;
  height?: number;
  /** Behind everything the page paints itself (the picture is never transparent). */
  backgroundColor?: string;
  /**
   * False for an element wholly outside the kept area: it is drawn as an empty box of the same size (nothing above it moves)
   * and its subtree is never cloned, styled or embedded. Absent: every element is drawn.
   */
  keep?: (el: Element) => boolean;
}

export type Rasteriser = (el: HTMLElement, options: RasterOptions) => Promise<HTMLCanvasElement>;

/** Draws `el` into a canvas of `pixelRatio` x its size, then keeps the first `width` x `height` CSS px of it. */
export const rasterise: Rasteriser = async (el, { pixelRatio, width, height, backgroundColor, keep }) => {
  const { snapdom } = await import('@zumer/snapdom');
  // snapdom's own width/height are the OUTPUT size and win over scale, so only the scale is asked for and the area is cut here.
  // `filterMode: 'hide'` clones a left-out element as a same-size spacer without its subtree ('remove' would reflow the page).
  // A whole page draws only its kept area: `clip` is a page-coordinate window (snapdom prunes what lies outside it). Measured
  // on a 8562 px store home at scale 0.5, 19/12/26: 1043-1726 ms whole, 653 ms clipped with the filter, same 2000 px picture.
  const page = el === el.ownerDocument?.documentElement;
  const whole = await snapdom.toCanvas(el, {
    scale: pixelRatio,
    dpr: 1,
    ...(backgroundColor ? { backgroundColor } : {}),
    ...(keep ? { filter: keep, filterMode: 'hide' as const } : {}),
    ...(page && width && height ? { clip: { x: 0, y: 0, width, height } } : {}),
  });
  const columns = Math.min(whole.width, width ? Math.round(width * pixelRatio) : whole.width);
  const rows = Math.min(whole.height, height ? Math.round(height * pixelRatio) : whole.height);
  if (columns === whole.width && rows === whole.height) return whole;
  const cut = document.createElement('canvas');
  cut.width = columns;
  cut.height = rows;
  cut.getContext('2d')?.drawImage(whole, 0, 0, columns, rows, 0, 0, columns, rows);
  return cut;
};
