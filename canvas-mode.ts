/**
 * `?edit=1&canvas=1`: the store canvas draws and photographs this page (a tile on the board, a picture for Queek AI), so it must
 * hold still and be complete the moment it is ready: nothing slides, fades or autoplays, every image is loaded, and nothing
 * floats over it (pop-ups, cookie banner and app embeds stay out through their own gates, which ask `useCanvasMode`).
 *
 * Plain DOM, no React: the edit-mode chunk applies it once, and a capture relies on it.
 */

const CANVAS_FLAG = 'canvas';
const EDIT_FLAG = 'edit';
const STYLE_ID = 'qk-canvas-mode';

/** True when the URL asks for canvas mode. It rides on the editor flag: a shopper's `?canvas=1` does nothing. */
export function isCanvasUrl(search: string = typeof window === 'undefined' ? '' : window.location.search): boolean {
  const query = new URLSearchParams(search);
  return query.get(EDIT_FLAG) === '1' && query.get(CANVAS_FLAG) === '1';
}

/*
 * Animations and transitions jump to their end instead of being switched off: a section that fades in from `opacity: 0` must end
 * up visible, which `animation: none` would not give it.
 */
const CANVAS_CSS = `
*, *::before, *::after { animation-duration: 0.001s !important; animation-delay: 0s !important; animation-iteration-count: 1 !important; animation-fill-mode: forwards !important; transition-duration: 0s !important; transition-delay: 0s !important; scroll-behavior: auto !important; content-visibility: visible !important; caret-color: transparent !important; }
html[data-qk-canvas] .qk-editable-block, html[data-qk-canvas] .qk-editable-region > * { outline-color: transparent !important; }
html[data-qk-canvas] .qk-editable-block::after { display: none !important; }
`;

function freezeImage(img: HTMLImageElement): void {
  if (img.getAttribute('loading') !== 'eager') img.setAttribute('loading', 'eager');
  if (img.getAttribute('decoding') === 'async') img.setAttribute('decoding', 'sync');
  if (img.getAttribute('fetchpriority') === 'low') img.removeAttribute('fetchpriority');
}

/** An autoplaying video shows its poster instead: paused at the start, nothing preloaded beyond the first frame. */
function freezeVideo(video: HTMLVideoElement): void {
  video.removeAttribute('autoplay');
  video.removeAttribute('loop');
  video.setAttribute('preload', 'metadata');
  if (!video.paused) {
    // Already playing: back to the start, which shows the poster again.
    video.pause();
    video.load();
  }
}

function freeze(node: ParentNode): void {
  node.querySelectorAll('img').forEach(freezeImage);
  node.querySelectorAll('video').forEach(freezeVideo);
}

/** Puts the page into canvas mode (once; a second call is a no-op) and returns the undo. */
export function applyCanvasMode(doc: Document = document): () => void {
  if (doc.getElementById(STYLE_ID)) return () => undefined;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CANVAS_CSS;
  doc.head.appendChild(style);
  doc.documentElement.setAttribute('data-qk-canvas', '1');
  freeze(doc);

  // Sections the Liquid renderer swaps in later, a lazy image a theme mounts on scroll: frozen the moment they appear.
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      record.addedNodes.forEach((node) => {
        if (node instanceof HTMLImageElement) freezeImage(node);
        else if (node instanceof HTMLVideoElement) freezeVideo(node);
        else if (node instanceof Element) freeze(node);
      });
      if (record.type === 'attributes' && record.target instanceof HTMLImageElement) freezeImage(record.target);
    }
  });
  observer.observe(doc.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['loading'] });

  return () => {
    observer.disconnect();
    style.remove();
    doc.documentElement.removeAttribute('data-qk-canvas');
  };
}
