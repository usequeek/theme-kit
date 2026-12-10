/**
 * What the editor bridge says about the page in words (`page:outline`) and the page's own markup (`page:html`). The outline is
 * what Queek AI reads next to a picture, so it is small (6 KB of JSON at most) and built from what the shopper sees: it never
 * reads a form field's value, a script, or a style.
 */

export const OUTLINE_MAX_BYTES = 6 * 1024;
const TEXT_CUT = 160;
const HEADING_CUT = 120;
const BUTTON_CUT = 40;
const BUTTONS_PER_SECTION = 4;
const CHROME_CUT = 160;

export interface OutlineSection {
  index: number;
  type: string;
  variant?: string;
  heading?: string;
  text?: string;
  images: number;
  buttons?: string[];
  products?: number;
}

export interface PageOutline {
  path: string;
  title: string;
  height: number;
  sections: OutlineSection[];
  chrome: { header: { present: boolean; text: string }; footer: { present: boolean; text: string } };
  truncated?: true;
}

/** Elements whose text is never page copy. */
const SKIPPED = 'script, style, noscript, template, [hidden], [aria-hidden="true"], .qk-editable-add, .qk-editable-capture, .qk-editable-delete, .qk-editable-editsection';
const BUTTONS = 'a[class*="button" i], a[class*="btn" i], button:not([class*="qk-editable"]), [role="button"]';

const collapse = (text: string): string => text.replace(/\s+/g, ' ').trim();

function cut(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** The text a shopper reads in `root`, collapsed; stops reading once `limit` characters are in. */
function visibleText(root: Element, limit: number): string {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let text = '';
  for (let node = walker.nextNode(); node && text.length < limit; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!parent || parent.closest(SKIPPED)) continue;
    const piece = collapse(node.textContent ?? '');
    if (piece) text = `${text} ${piece}`;
  }
  return text.trim();
}

function describeSection(el: HTMLElement): OutlineSection {
  const heading = el.querySelector('h1, h2, h3');
  const headingText = heading && !heading.closest(SKIPPED) ? cut(collapse(heading.textContent ?? ''), HEADING_CUT) : '';
  const all = visibleText(el, TEXT_CUT * 4);
  const text = cut(headingText ? collapse(all.replace(heading?.textContent ? collapse(heading.textContent) : '', '')) : all, TEXT_CUT);
  const buttons = [...new Set(Array.from(el.querySelectorAll(BUTTONS))
    .filter((node) => !node.closest(SKIPPED))
    .map((node) => cut(collapse(node.textContent ?? ''), BUTTON_CUT))
    .filter(Boolean))].slice(0, BUTTONS_PER_SECTION);
  const products = new Set(Array.from(el.querySelectorAll('a[href*="/products/"]')).map((a) => a.getAttribute('href'))).size;
  const variant = el.getAttribute('data-qk-block-variant');

  return {
    index: Number(el.getAttribute('data-qk-block-index')),
    type: el.getAttribute('data-qk-block-type') ?? '',
    ...(variant ? { variant } : {}),
    ...(headingText ? { heading: headingText } : {}),
    ...(text ? { text } : {}),
    images: el.querySelectorAll('img').length,
    ...(buttons.length > 0 ? { buttons } : {}),
    ...(products > 0 ? { products } : {}),
  };
}

function describeRegion(doc: Document, region: 'header' | 'footer'): { present: boolean; text: string } {
  const el = doc.querySelector(`[data-qk-region="${region}"]`);
  const target = el?.firstElementChild ?? el;
  return { present: target !== null && target !== undefined, text: target ? cut(visibleText(target, CHROME_CUT * 2), CHROME_CUT) : '' };
}

const byteLength = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).length;

/** The page in words. Sections are dropped from the END until the JSON fits `maxBytes` (then `truncated: true`). */
export function buildOutline(doc: Document = document, maxBytes: number = OUTLINE_MAX_BYTES): { outline: PageOutline; bytes: number } {
  const sections = Array.from(doc.querySelectorAll<HTMLElement>('[data-qk-block-index]'))
    .map(describeSection)
    .sort((a, b) => a.index - b.index);
  const outline: PageOutline = {
    path: doc.location?.pathname ?? '/',
    title: cut(collapse(doc.title ?? ''), HEADING_CUT),
    height: doc.documentElement.scrollHeight,
    sections,
    chrome: { header: describeRegion(doc, 'header'), footer: describeRegion(doc, 'footer') },
  };

  let bytes = byteLength(outline);
  if (bytes > maxBytes) {
    outline.truncated = true;
    while (outline.sections.length > 0 && bytes > maxBytes) {
      outline.sections.pop();
      bytes = byteLength(outline);
    }
    if (bytes > maxBytes) {
      outline.chrome = { header: { present: outline.chrome.header.present, text: '' }, footer: { present: outline.chrome.footer.present, text: '' } };
      outline.title = cut(outline.title, 40);
      bytes = byteLength(outline);
    }
  }

  return { outline, bytes };
}

const EDITOR_ONLY = 'script, link[rel="modulepreload"], link[rel="preload"][as="script"], #qk-canvas-mode, .qk-editable-capture, .qk-editable-add, .qk-editable-delete, .qk-editable-editsection, next-route-announcer';

/** The page's markup, for "Save as HTML": no scripts, none of the editor's own controls, relative URLs kept working by a `<base>`. */
export function pageHtml(doc: Document = document): string {
  const clone = doc.documentElement.cloneNode(true) as HTMLElement;
  clone.querySelectorAll(EDITOR_ONLY).forEach((node) => node.remove());
  clone.querySelectorAll('*').forEach((node) => {
    for (const attribute of Array.from(node.attributes)) {
      if (attribute.name.startsWith('on')) node.removeAttribute(attribute.name);
    }
  });
  clone.removeAttribute('data-qk-canvas');
  const head = clone.querySelector('head');
  if (head && !head.querySelector('base') && doc.location) {
    const base = doc.createElement('base');
    base.setAttribute('href', `${doc.location.origin}/`);
    head.prepend(base);
  }
  return `<!DOCTYPE html>\n${clone.outerHTML}`;
}
