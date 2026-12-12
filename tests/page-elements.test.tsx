// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const nav = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: nav.refresh }) }));

import { resetEditorOrigins, setEditorOrigins } from '../editor-origins';
import { collectSectionRects, contentHeight, resetPageSize, resetSectionRects, RECTS_DEBOUNCE_MS, SIZE_DEBOUNCE_MS, startPageSize, startSectionRects, startWheelForward } from '../page-bridge';
import { ELEMENT_RECT_DEBOUNCE_MS, clearSelectedElement, installElementLayer, isElementsUrl, kindLabel, sanitiseFieldValue, targetOf, THEME_FIELD_PATH } from '../page-elements';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DASHBOARD = 'https://dashboard.usequeek.com';
const parent = { postMessage: vi.fn() };

function frameInside(): void {
  Object.defineProperty(window, 'parent', { configurable: true, value: parent });
}

const PAGE = `
<header data-qk-region="header">Menu</header>
<main>
  <div data-qk-block-index="0" data-qk-block-type="gallery" data-qk-block-variant="banner"><h2 id="h" data-queek-field="images.0.title" data-queek-kind="heading">A store worth a look</h2><img id="i" data-queek-field="images.0.url" data-queek-kind="image" alt=""><a id="b" href="/shop" data-queek-field="images.0.cta_label" data-queek-kind="button">Shop</a></div>
  <div data-qk-block-index="1" data-qk-block-type="content"><p id="p" data-queek-field="markdown" data-queek-kind="text">Words</p></div>
</main>`;

const DYNAMIC = `<main><section class="qk-section" data-qk-section="products--grid"><h1 id="dh" data-queek-field="title" data-queek-kind="heading">Rice</h1></section></main>`;

function rectOf(top: number, height: number): DOMRect {
  return { top, left: 0, width: 1000, height, right: 1000, bottom: top + height, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
}

beforeEach(() => {
  resetEditorOrigins();
  resetSectionRects();
  parent.postMessage.mockClear();
  document.body.innerHTML = PAGE;
  setEditorOrigins([DASHBOARD]);
  frameInside();
  vi.useFakeTimers();
});

afterEach(() => {
  resetSectionRects();
  resetPageSize();
  vi.useRealTimers();
  Object.defineProperty(window, 'parent', { configurable: true, value: window });
  window.history.replaceState({}, '', '/');
});

describe('the element layer is opt-in', () => {
  it('only with edit=1&elements=1', () => {
    expect(isElementsUrl('?edit=1&elements=1')).toBe(true);
    expect(isElementsUrl('?elements=1')).toBe(false);
    expect(isElementsUrl('?edit=1')).toBe(false);
  });

  it('labels and plain-text cleaning', () => {
    expect(kindLabel('heading')).toBe('Heading');
    expect(kindLabel('image')).toBe('Image');
    expect(kindLabel('richtext')).toBe('Text');
    expect(kindLabel(null)).toBe('Element');
    expect(sanitiseFieldValue('  A\u0000 line\n\nbreak   here ')).toBe('A line break here');
    expect(sanitiseFieldValue('x'.repeat(5000))).toHaveLength(2000);
  });
});

describe('section:rects', () => {
  it('lists each section of the page with type, variant and rect; editable on a page of blocks', () => {
    const nodes = document.querySelectorAll<HTMLElement>('[data-qk-block-index]');
    nodes[0].getBoundingClientRect = () => rectOf(100, 400);
    nodes[1].getBoundingClientRect = () => rectOf(500, 200);
    const rects = collectSectionRects();
    expect(rects).toEqual([
      { index: 0, type: 'gallery', variant: 'banner', top: 100, left: 0, width: 1000, height: 400, editable: true },
      { index: 1, type: 'content', top: 500, left: 0, width: 1000, height: 200, editable: true },
    ]);
  });

  it('a page drawn from the store\'s records: its sections, editable false, no index', () => {
    document.body.innerHTML = DYNAMIC;
    const rects = collectSectionRects();
    expect(rects).toHaveLength(1);
    expect(rects[0]).toMatchObject({ index: null, type: 'products', variant: 'grid', editable: false });
  });

  it('is posted to the listed origin on ready, then once per lull when something moved', () => {
    startSectionRects();
    const first = parent.postMessage.mock.calls.filter(([m]) => m.type === 'section:rects');
    expect(first).toHaveLength(1);
    expect(first[0][1]).toBe(DASHBOARD);
    expect(first[0][0]).toMatchObject({ source: 'queek-storefront', type: 'section:rects', editable: true });
    expect(first[0][0].sections).toHaveLength(2);

    window.dispatchEvent(new Event('resize')); // nothing moved: nothing sent
    vi.advanceTimersByTime(RECTS_DEBOUNCE_MS + 10);
    expect(parent.postMessage).toHaveBeenCalledTimes(1);

    document.querySelectorAll<HTMLElement>('[data-qk-block-index]')[0].getBoundingClientRect = () => rectOf(0, 900);
    for (let i = 0; i < 4; i += 1) window.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(RECTS_DEBOUNCE_MS + 10);
    expect(parent.postMessage).toHaveBeenCalledTimes(2);
    expect(parent.postMessage.mock.calls[1][0].sections[0].height).toBe(900);
  });

  it('tells no one without a listed origin', () => {
    resetEditorOrigins();
    startSectionRects();
    expect(parent.postMessage).not.toHaveBeenCalled();
  });
});

describe('element hover, select and plain-text editing', () => {
  let undo: () => void;
  beforeEach(() => {
    undo = installElementLayer();
  });
  afterEach(() => undo());

  const click = (el: Element, detail = 1): void => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail }));
  };
  /** The first click selects; the second, on the selected element, starts editing (the usual order). */
  const edit = (el: Element): void => {
    click(el);
    click(el);
  };
  const posted = (type: string) => parent.postMessage.mock.calls.filter(([m]) => m.type === type);

  it('targetOf: a marked element knows its section; a record-drawn section is not editable', () => {
    expect(targetOf(document.getElementById('h'))).toMatchObject({ index: 0, path: 'images.0.title', kind: 'heading', editable: true });
    expect(targetOf(document.querySelector('main'))).toBeNull();
    document.body.innerHTML = DYNAMIC;
    expect(targetOf(document.getElementById('dh'))).toMatchObject({ index: null, kind: 'heading', editable: false });
  });

  it('hover shows a type label ("Heading") and an outline, and takes both away', () => {
    document.getElementById('h')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(document.querySelector('[data-qk-element-label]')?.textContent).toBe('Heading');
    expect(document.getElementById('h')!.style.outline).toBe('1.5px solid #3b82f6');
    document.getElementById('i')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(document.querySelector('[data-qk-element-label]')?.textContent).toBe('Image');
    document.body.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(document.querySelector('[data-qk-element-label]')).toBeNull();
  });

  it('click posts element:click, then the text is editable; Enter commits field:edit with plain text', () => {
    const h = document.getElementById('h')!;
    click(h);
    expect(posted('element:click')[0][0]).toMatchObject({ index: 0, path: 'images.0.title', kind: 'heading', editable: true });
    // The first click only selects: no contenteditable, no text selected, a 1.5 px blue outline and the type tag.
    expect(h.hasAttribute('contenteditable')).toBe(false);
    expect(window.getSelection()?.toString() ?? '').toBe('');
    expect(h.style.outline).toBe('1.5px solid #3b82f6');
    expect(document.querySelector('[data-qk-selected-tag]')?.textContent).toBe('Heading');
    click(h);
    expect(posted('element:click')).toHaveLength(1);
    expect(h.getAttribute('contenteditable')).toMatch(/true|plaintext-only/);
    h.textContent = '  New <b>headline</b>\n here ';
    h.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(h.hasAttribute('contenteditable')).toBe(false);
    expect(posted('field:edit')).toHaveLength(1);
    expect(posted('field:edit')[0][0]).toMatchObject({ source: 'queek-storefront', type: 'field:edit', index: 0, path: 'images.0.title', value: 'New <b>headline</b> here' });
    expect(posted('field:edit')[0][1]).toBe(DASHBOARD);
    expect(h.textContent).toBe('New <b>headline</b> here');
  });

  it('Esc restores the words and posts no edit; an unchanged blur posts none either', () => {
    const h = document.getElementById('h')!;
    edit(h);
    h.textContent = 'Changed';
    h.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(h.textContent).toBe('A store worth a look');
    expect(posted('field:edit')).toHaveLength(0);
    edit(h);
    h.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(posted('field:edit')).toHaveLength(0);
  });

  it('blur commits a change', () => {
    const p = document.getElementById('p')!;
    edit(p);
    p.textContent = 'Fresh words';
    p.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(posted('field:edit')[0][0]).toMatchObject({ index: 1, path: 'markdown', value: 'Fresh words' });
  });

  it('a double-click on the selected element selects the word under the pointer; Esc leaves editing, a second Esc deselects', () => {
    const h = document.getElementById('h')!;
    click(h);
    click(h, 2);
    expect(h.getAttribute('contenteditable')).toMatch(/true|plaintext-only/);
    h.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(h.hasAttribute('contenteditable')).toBe(false);
    expect(h.style.outline).toBe('1.5px solid #3b82f6');
    expect(posted('element:deselect')).toHaveLength(0);
    h.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(h.style.outline).toBe('');
    expect(document.querySelector('[data-qk-selected-tag]')).toBeNull();
    expect(posted('element:deselect')).toHaveLength(1);
  });

  it('clicking another element moves the selection; clicking off any element lets it go', () => {
    const h = document.getElementById('h')!;
    const p = document.getElementById('p')!;
    click(h);
    click(p);
    expect(h.style.outline).toBe('');
    expect(p.style.outline).toBe('1.5px solid #3b82f6');
    expect(h.hasAttribute('contenteditable')).toBe(false);
    click(document.querySelector('main')!);
    expect(p.style.outline).toBe('');
  });

  it('while editing, the highlight is the system one, never the theme\'s accent', () => {
    expect(document.querySelector('style[data-qk-element-style]')?.textContent).toMatch(/\[contenteditable\][^}]*::selection[^}]*#b4d5fe[^}]*color: inherit/);
  });

  it('an image is selected, never made editable; a record-drawn section posts editable:false and edits nothing', () => {
    click(document.getElementById('i')!);
    expect(posted('element:click')[0][0]).toMatchObject({ kind: 'image', editable: true });
    expect(document.getElementById('i')!.hasAttribute('contenteditable')).toBe(false);
    parent.postMessage.mockClear();
    document.body.innerHTML = DYNAMIC;
    const dh = document.getElementById('dh')!;
    click(dh);
    expect(posted('element:click')[0][0]).toMatchObject({ index: null, kind: 'heading', editable: false });
    expect(dh.hasAttribute('contenteditable')).toBe(false);
  });
});

describe('the selected element\'s box follows it, and the section type label is gone', () => {
  let undo: () => void;
  beforeEach(() => {
    vi.useFakeTimers();
    undo = installElementLayer();
  });
  afterEach(() => undo());
  const posted = (type: string) => parent.postMessage.mock.calls.filter(([m]) => m.type === type);
  const box = (top: number): DOMRect => ({ top, left: 10, width: 200, height: 40, right: 210, bottom: top + 40, x: 10, y: top, toJSON: () => ({}) }) as DOMRect;

  it('element:click carries rect in document px; a scroll or re-render sends element:rect once, debounced, only when it moved', () => {
    const h = document.getElementById('h')!;
    let top = 100;
    h.getBoundingClientRect = () => box(top);
    Object.defineProperty(window, 'scrollY', { value: 50, configurable: true });
    h.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(posted('element:click')[0][0].rect).toEqual({ top: 150, left: 10, width: 200, height: 40 });
    window.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(ELEMENT_RECT_DEBOUNCE_MS + 10);
    expect(posted('element:rect')).toHaveLength(0);
    top = 300;
    for (let i = 0; i < 3; i += 1) window.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(ELEMENT_RECT_DEBOUNCE_MS + 10);
    expect(posted('element:rect')).toHaveLength(1);
    expect(posted('element:rect')[0][0]).toMatchObject({ index: 0, path: 'images.0.title', rect: { top: 350 } });
    expect(posted('element:rect')[0][1]).toBe(DASHBOARD);
    clearSelectedElement();
    top = 500;
    window.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(ELEMENT_RECT_DEBOUNCE_MS + 10);
    expect(posted('element:rect')).toHaveLength(1);
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
  });

  it('while the layer runs the section\'s own type label is hidden; the undo brings it back', () => {
    expect(document.querySelector('style[data-qk-element-style]')?.textContent).toContain('.qk-editable-block::after');
    undo();
    expect(document.querySelector('style[data-qk-element-style]')).toBeNull();
    undo = installElementLayer();
  });
});

describe('page:size in the live frame: the whole page, never a scroll box', () => {
  const sizes = () => parent.postMessage.mock.calls.filter(([m]) => m.type === 'page:size').map(([m]) => m.height);
  const setHeights = (scrollHeight: number, blocks: Array<[number, number]>): void => {
    Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: scrollHeight });
    [...document.body.children].forEach((el, i) => {
      const [top, height] = blocks[i] ?? [0, 0];
      el.getBoundingClientRect = () => rectOf(top, height);
    });
  };

  beforeEach(() => resetPageSize());

  it('reports the full height with no 4000 cap, and again after a layout change', async () => {
    setHeights(6200, [[0, 80], [80, 6120]]);
    startPageSize({ content: true });
    expect(sizes()).toEqual([6200]);
    setHeights(7400, [[0, 80], [80, 7320]]);
    document.body.appendChild(document.createElement('div'));
    await vi.advanceTimersByTimeAsync(SIZE_DEBOUNCE_MS + 10);
    expect(sizes().at(-1)).toBe(7400);
  });

  it('the height is what the body draws, so a frame as tall as its page can shrink again', () => {
    // scrollHeight is at least the frame's own height (7400); the content now ends at 5000.
    setHeights(7400, [[0, 80], [80, 4920]]);
    expect(contentHeight()).toBe(5000);
    // A fixed layer (a bar, a pop-up) does not stretch the page.
    const fixed = document.createElement('div');
    fixed.style.position = 'fixed';
    fixed.getBoundingClientRect = () => rectOf(0, 9000);
    document.body.appendChild(fixed);
    expect(contentHeight()).toBe(5000);
  });

  it('a late image or font asks for a fresh measurement', () => {
    setHeights(3000, [[0, 80], [80, 2920]]);
    startPageSize({ content: true });
    setHeights(3600, [[0, 80], [80, 3520]]);
    document.body.dispatchEvent(new Event('load'));
    vi.advanceTimersByTime(SIZE_DEBOUNCE_MS + 10);
    expect(sizes().at(-1)).toBe(3600);
  });

  it('the element layer keeps the frame\'s own document from ever scrolling', () => {
    const undo = installElementLayer();
    expect(document.querySelector('style[data-qk-element-style]')?.textContent).toContain('html, body { overflow: hidden !important; }');
    undo();
    expect(document.querySelector('style[data-qk-element-style]')).toBeNull();
  });
});

describe('wheel over the live frame is handed up to the dashboard', () => {
  const wheel = (init: WheelEventInit): WheelEvent => {
    const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init });
    document.body.dispatchEvent(event);
    return event;
  };
  const sent = () => parent.postMessage.mock.calls.filter(([m]) => m.type === 'wheel');
  let undo: () => void;
  beforeEach(() => {
    undo = startWheelForward();
  });
  afterEach(() => undo());

  it('sums the deltas of one animation frame into one message to the editor origin, and the frame does not scroll', async () => {
    const first = wheel({ deltaX: 2, deltaY: 30, clientX: 10, clientY: 20 });
    wheel({ deltaX: 3, deltaY: 40, clientX: 12, clientY: 25 });
    wheel({ deltaX: 0, deltaY: -10, clientX: 14, clientY: 26 });
    expect(first.defaultPrevented).toBe(true);
    expect(sent()).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(40);
    expect(sent()).toHaveLength(1);
    expect(sent()[0][0]).toMatchObject({ source: 'queek-storefront', type: 'wheel', deltaX: 5, deltaY: 60, deltaMode: 0, ctrlKey: false, metaKey: false, clientX: 14, clientY: 26 });
    expect(sent()[0][1]).toBe(DASHBOARD);
    wheel({ deltaY: 5 });
    await vi.advanceTimersByTimeAsync(40);
    expect(sent()).toHaveLength(2);
  });

  it('a trackpad pinch (ctrlKey) is its own gesture and is forwarded with the flag', async () => {
    wheel({ deltaY: 12 });
    wheel({ deltaY: -4, ctrlKey: true, clientX: 300, clientY: 200 });
    await vi.advanceTimersByTimeAsync(40);
    expect(sent().map(([m]) => [m.deltaY, m.ctrlKey])).toEqual([[12, false], [-4, true]]);
  });

  it('with no listed editor origin nothing is sent and the wheel is left alone', async () => {
    resetEditorOrigins();
    const event = wheel({ deltaY: 30 });
    await vi.advanceTimersByTimeAsync(40);
    expect(sent()).toHaveLength(0);
    expect(event.defaultPrevented).toBe(false);
  });

  it('is installed only on the element layer\'s URL, never in a classic editor frame or a canvas tile', () => {
    const source = readFileSync(join(__dirname, '..', 'edit-mode-active.tsx'), 'utf8');
    expect(source).toMatch(/isElementsUrl\(\) \? startWheelForward\(\)/);
  });

  it('the undo takes the listener away', async () => {
    undo();
    const event = wheel({ deltaY: 30 });
    await vi.advanceTimersByTimeAsync(40);
    expect(sent()).toHaveLength(0);
    expect(event.defaultPrevented).toBe(false);
    undo = startWheelForward();
  });
});

describe('ready carries the HTTP status', () => {
  it('status from navigation timing (an error page is told apart), null where unknown', async () => {
    vi.useRealTimers();
    vi.resetModules();
    window.history.replaceState({}, '', '/?edit=1');
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ responseStatus: 404 }] as never);
    const { ActiveBridge } = await import('../edit-mode-active');
    const root = createRoot(document.createElement('div'));
    await act(async () => root.render(<ActiveBridge editorOrigins={[DASHBOARD]} />));
    const ready = parent.postMessage.mock.calls.find(([m]) => m.type === 'ready');
    expect(ready?.[0]).toMatchObject({ type: 'ready', status: 404, protocol: 1 });
    await act(async () => root.unmount());
    vi.restoreAllMocks();
  });
});

describe('section:preview applies a setting at once', () => {
  beforeEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = PAGE;
  });

  it('CSS variables and data attributes land on the section wrapper; bad names and values are dropped', async () => {
    const { applySectionPreview, clearSectionPreview } = await import('../page-preview');
    const el = document.querySelector<HTMLElement>('[data-qk-block-index="0"]')!;
    const taken = applySectionPreview(0, { '--bg': '#112233', '--pad': '24px', 'color': 'red', '--evil': 'url(http://x)', '--semi': 'a;b' }, { 'data-align': 'center', 'data-qk-block-index': '9', onclick: 'x()', 'data-ok': 'a<b' });
    expect(taken).toBe(3);
    expect(el.style.getPropertyValue('--bg')).toBe('#112233');
    expect(el.style.getPropertyValue('--pad')).toBe('24px');
    expect(el.style.getPropertyValue('--evil')).toBe('');
    expect(el.getAttribute('data-align')).toBe('center');
    expect(el.getAttribute('data-qk-block-index')).toBe('0');
    expect(el.hasAttribute('onclick')).toBe(false);
    clearSectionPreview(0);
    expect(el.style.getPropertyValue('--bg')).toBe('');
    expect(el.hasAttribute('data-align')).toBe(false);
    expect(applySectionPreview(7, { '--x': '1' })).toBe(0);
  });

  it('goes away by itself when the section\'s own markup is replaced by the real render', async () => {
    const { applySectionPreview } = await import('../page-preview');
    const el = document.querySelector<HTMLElement>('[data-qk-block-index]')!;
    applySectionPreview(0, { '--bg': 'red' }, { 'data-tone': 'dark' });
    el.setAttribute('class', 'x'); // an attribute change is not a render
    await Promise.resolve();
    expect(el.style.getPropertyValue('--bg')).toBe('red');
    el.appendChild(document.createElement('p'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(el.style.getPropertyValue('--bg')).toBe('');
    expect(el.hasAttribute('data-tone')).toBe(false);
  });
});

describe('section:preview {index, path, value} sets what a theme can read', () => {
  beforeEach(() => {
    document.body.innerHTML = PAGE;
  });

  it('a look-like path gets a data attribute and a custom property; an enum gets the attribute only; settings accumulate', async () => {
    const { applySettingPreview, clearSectionPreview } = await import('../page-preview');
    const el = document.querySelector<HTMLElement>('[data-qk-block-index="0"]')!;
    expect(applySettingPreview(0, 'background_color', '#112233')).toBe(2);
    expect(el.getAttribute('data-queek-setting-background-color')).toBe('#112233');
    expect(el.style.getPropertyValue('--queek-background-color')).toBe('#112233');
    expect(applySettingPreview(0, 'layout', 'split')).toBe(1);
    expect(el.getAttribute('data-queek-setting-layout')).toBe('split');
    expect(el.style.getPropertyValue('--queek-layout')).toBe('');
    expect(applySettingPreview(0, 'image.radius', '12px')).toBe(2);
    expect(el.style.getPropertyValue('--queek-image-radius')).toBe('12px');
    expect(el.getAttribute('data-queek-setting-background-color')).toBe('#112233');
    clearSectionPreview(0);
    expect(el.hasAttribute('data-queek-setting-layout')).toBe(false);
    expect(el.style.getPropertyValue('--queek-background-color')).toBe('');
  });

  it('refuses odd paths, values with markup or url(), unknown sections', async () => {
    const { applySettingPreview } = await import('../page-preview');
    const el = document.querySelector<HTMLElement>('[data-qk-block-index="0"]')!;
    expect(applySettingPreview(0, 'Bad Path', 'x')).toBe(0);
    expect(applySettingPreview(0, 'a.b.c.d.e', 'x')).toBe(0);
    expect(applySettingPreview(0, 'background', 'url(http://x)')).toBe(0);
    expect(applySettingPreview(0, 'title', '<b>x</b>')).toBe(0);
    expect(applySettingPreview(0, 'size', 'a;b')).toBe(0);
    expect(applySettingPreview(9, 'color', 'red')).toBe(0);
    expect(el.getAttributeNames().filter((n) => n.startsWith('data-queek-setting'))).toEqual([]);
  });
});

describe('blocks:set hints and the typed-in section', () => {
  const blk = (type: string, text = ''): never => ({ type, data: { text } }) as never;

  it('`changed` keeps the other sections\' objects (nothing re-renders for them); a new length takes the whole draft', async () => {
    const { applyHint } = await import('../stores/edit-preview-store');
    const prev = [blk('a'), blk('b'), blk('c')];
    const next = [blk('a'), blk('b', 'new'), blk('c')];
    const out = applyHint(prev, next, { changed: [1] });
    expect(out[0]).toBe(prev[0]);
    expect(out[1]).toBe(next[1]);
    expect(out[2]).toBe(prev[2]);
    expect(applyHint(prev, [...next, blk('d')], { changed: [1] })).toHaveLength(4);
    expect(applyHint(null, next, { changed: [1] })).toBe(next);
    expect(applyHint(prev, next, undefined)).toBe(next);
    expect(applyHint(prev, next, { changed: ['x' as never] })[1]).toBe(prev[1]);
  });

  it('`editing` keeps the section being typed in as it is', async () => {
    const { applyHint } = await import('../stores/edit-preview-store');
    const prev = [blk('a'), blk('b', 'typed'), blk('c')];
    const next = [blk('a'), blk('b', 'echo'), blk('c', 'other')];
    const out = applyHint(prev, next, { editing: { index: 1, path: 'text' } });
    expect(out[1]).toBe(prev[1]);
    expect(out[2]).toBe(next[2]);
  });

  it('a draft held back while typing is DROPPED when the words were committed (never re-rendered old), but applied after a cancel', async () => {
    const { useEditPreviewStore } = await import('../stores/edit-preview-store');
    const state = () => useEditPreviewStore.getState();
    state().setBlocks([blk('a', 'old')]);
    state().setEditingIndex(0);
    state().setBlocks([blk('a', 'older draft')]);
    state().setEditingIndex(null, { committed: true });
    expect(state().blocks).toEqual([blk('a', 'old')]);
    expect(state().deferred).toBeNull();
    state().setEditingIndex(0);
    state().setBlocks([blk('a', 'draft')]);
    state().setEditingIndex(null);
    expect(state().blocks).toEqual([blk('a', 'draft')]);
  });
});

describe('Esc and an unchanged blur give back the element\'s own children, not flattened text', () => {
  let undo: () => void;
  beforeEach(() => {
    undo = installElementLayer();
  });
  afterEach(() => undo());

  it('keeps <br>, <em> and accent spans', () => {
    document.body.innerHTML = '<main><div data-qk-block-index="0" data-qk-block-type="x"><h2 id="rich" data-queek-field="title" data-queek-kind="heading">Good <em class="accent">food</em><br>for Lagos</h2></div></main>';
    const h = document.getElementById('rich')!;
    h.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    h.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    h.textContent = 'Changed';
    h.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(h.innerHTML).toBe('Good <em class="accent">food</em><br>for Lagos');
    // An unchanged blur restores them too.
    h.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    h.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(h.innerHTML).toBe('Good <em class="accent">food</em><br>for Lagos');
  });
});

describe('a burst of layout changes cannot starve the reports (max wait)', () => {
  it('debounceMax runs at the ceiling even when calls keep coming', async () => {
    const { debounceMax, MAX_WAIT_MS } = await import('../debounce');
    const fn = vi.fn();
    const d = debounceMax(fn, 150, MAX_WAIT_MS);
    for (let t = 0; t < 2000; t += 50) {
      d.call();
      await vi.advanceTimersByTimeAsync(50);
    }
    // Plain trailing debounce would have run once, at the very end; the ceiling makes it run about every 500 ms.
    expect(fn.mock.calls.length).toBeGreaterThanOrEqual(3);
    d.cancel();
  });

  it('page:size is still reported while the layout changes every 100 ms', async () => {
    resetPageSize();
    let height = 3000;
    Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, get: () => height });
    startPageSize();
    parent.postMessage.mockClear();
    for (let i = 0; i < 25; i += 1) {
      height += 40;
      document.dispatchEvent(new Event('load'));
      window.dispatchEvent(new Event('resize'));
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(parent.postMessage.mock.calls.filter(([m]) => m.type === 'page:size').length).toBeGreaterThanOrEqual(3);
  });
});

describe('a draft streamed while a section is typed in waits for the caret', () => {
  it('holds the newest draft until the editing ends, then applies it', async () => {
    const { useEditPreviewStore } = await import('../stores/edit-preview-store');
    const state = () => useEditPreviewStore.getState();
    state().setBlocks([{ type: 'a' }] as never);
    state().setEditingIndex(2);
    state().setBlocks([{ type: 'b' }] as never);
    state().setBlocks([{ type: 'c' }] as never);
    expect(state().blocks).toEqual([{ type: 'a' }]);
    state().setEditingIndex(null);
    expect(state().blocks).toEqual([{ type: 'c' }]);
    state().setBlocks([{ type: 'd' }] as never);
    expect(state().blocks).toEqual([{ type: 'd' }]);
  });
});

describe('rich text editing in place', () => {
  let undo: () => void;
  const RICH = '<p>Good <strong>food</strong>, see <a href="/menu">the menu</a>.</p><p>Second paragraph</p>';
  const mount = (inner: string): HTMLElement => {
    document.body.innerHTML = `<main><div data-qk-block-index="0" data-qk-block-type="content"><div id="r" data-queek-field="body" data-queek-kind="richtext">${inner}</div></div></main>`;
    return document.getElementById('r')!;
  };
  const click = (el: Element): void => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  };
  const posted = (type: string) => parent.postMessage.mock.calls.filter(([m]) => m.type === type);
  beforeEach(() => {
    undo = installElementLayer();
  });
  afterEach(() => undo());

  it('a second click edits with formatting kept; blur sends the markdown', () => {
    const r = mount(RICH);
    click(r);
    expect(r.hasAttribute('contenteditable')).toBe(false);
    click(r);
    expect(r.getAttribute('contenteditable')).toBe('true');
    r.querySelector('strong')!.textContent = 'meals';
    r.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(posted('field:edit')).toHaveLength(1);
    expect(posted('field:edit')[0][0]).toMatchObject({ index: 0, path: 'body', value: 'Good **meals**, see [the menu](/menu).\n\nSecond paragraph' });
    expect(r.hasAttribute('contenteditable')).toBe(false);
    // The edited nodes stay (the next blocks:set re-renders them); no markdown source flashes.
    expect(r.querySelector('strong')?.textContent).toBe('meals');
  });

  it('an unchanged edit sends nothing and leaves the markup alone', () => {
    const r = mount(RICH);
    click(r);
    click(r);
    r.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(posted('field:edit')).toHaveLength(0);
    expect(r.innerHTML).toBe(RICH);
  });

  it('Enter makes a paragraph (no commit); Ctrl+Enter saves; Esc restores', () => {
    const r = mount(RICH);
    click(r);
    click(r);
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    r.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(false);
    expect(r.getAttribute('contenteditable')).toBe('true');
    r.lastElementChild!.textContent = 'Changed';
    r.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(posted('field:edit')[0][0]).toMatchObject({ value: expect.stringContaining('\n\nChanged') });
    click(r);
    click(r);
    r.lastElementChild!.textContent = 'Again';
    r.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(r.lastElementChild!.textContent).toBe('Changed');
  });

  it('paste inserts plain text only', () => {
    const r = mount('<p>Hello</p>');
    click(r);
    click(r);
    r.querySelector('p')!.firstChild && window.getSelection()!.setPosition(r.querySelector('p')!.firstChild, 5);
    const paste = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(paste, 'clipboardData', { value: { getData: (type: string) => (type === 'text/plain' ? ' <b>world</b>' : '<b>html</b>') } });
    r.dispatchEvent(paste);
    expect(paste.defaultPrevented).toBe(true);
    expect(r.querySelector('b')).toBeNull();
    expect(r.textContent).toBe('Hello <b>world</b>');
  });

  it('a table, an image or a value over the limit stays select-only', () => {
    for (const inner of ['<table><tr><td>a</td></tr></table>', '<p><img src="/a.jpg" alt=""></p>', `<p>${'word '.repeat(500)}</p>`]) {
      const r = mount(inner);
      click(r);
      click(r);
      expect(r.hasAttribute('contenteditable')).toBe(false);
      expect(posted('element:click').length).toBeGreaterThan(0);
    }
    expect(posted('field:edit')).toHaveLength(0);
  });

  it('text that grows past the limit while editing is put back, never cut', () => {
    const r = mount('<p>Short</p>');
    click(r);
    click(r);
    r.querySelector('p')!.textContent = 'x'.repeat(2500);
    r.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(posted('field:edit')).toHaveLength(0);
    expect(r.innerHTML).toBe('<p>Short</p>');
  });
});

describe('theme-scoped elements (footer, template page titles)', () => {
  let undo: () => void;
  const mount = (html: string): void => {
    document.body.innerHTML = `<footer>${html}</footer>`;
  };
  const click = (el: Element): void => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  };
  const posted = (type: string) => parent.postMessage.mock.calls.filter(([m]) => m.type === type);
  beforeEach(() => {
    undo = installElementLayer();
  });
  afterEach(() => undo());

  it('a theme heading selects, then edits with no section index; field:edit and element:click carry scope theme', () => {
    mount('<h3 id="t" data-queek-field="footer.heading" data-queek-kind="heading" data-queek-scope="theme">Shop</h3>');
    const t = document.getElementById('t')!;
    click(t);
    expect(posted('element:click')[0][0]).toMatchObject({ index: null, path: 'footer.heading', scope: 'theme', editable: true });
    click(t);
    expect(t.getAttribute('contenteditable')).toMatch(/true|plaintext-only/);
    t.textContent = 'Visit us';
    t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(posted('field:edit')[0][0]).toMatchObject({ type: 'field:edit', scope: 'theme', index: null, path: 'footer.heading', value: 'Visit us' });
  });

  it('a theme richtext column keeps its markdown', () => {
    mount('<div id="c" data-queek-field="footer.columns.1.content" data-queek-kind="richtext" data-queek-scope="theme"><p>Open <strong>daily</strong></p></div>');
    const c = document.getElementById('c')!;
    click(c);
    click(c);
    c.querySelector('strong')!.textContent = 'always';
    c.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(posted('field:edit')[0][0]).toMatchObject({ scope: 'theme', index: null, path: 'footer.columns.1.content', value: 'Open **always**' });
  });

  it('a path outside the whitelist, or an unknown scope, stays select-only', () => {
    mount('<h3 id="a" data-queek-field="footer.secret" data-queek-kind="heading" data-queek-scope="theme">A</h3><h3 id="b" data-queek-field="footer.heading" data-queek-kind="heading" data-queek-scope="shop">B</h3>');
    for (const id of ['a', 'b']) {
      const el = document.getElementById(id)!;
      click(el);
      click(el);
      expect(el.hasAttribute('contenteditable')).toBe(false);
    }
    const clicks = posted('element:click').map(([m]) => m);
    expect(clicks.every((m) => m.editable === false)).toBe(true);
    expect(clicks[0]).toMatchObject({ scope: 'theme' });
    expect(clicks[clicks.length - 1]).not.toHaveProperty('scope');
  });

  it('the whitelist', () => {
    for (const ok of ['footer.heading', 'footer.tagline', 'footer.copyright', 'footer.columns.0.heading', 'footer.columns.12.content', 'pages.shop.title', 'pages.blog.subtitle', 'pages.collections.title']) expect(THEME_FIELD_PATH.test(ok)).toBe(true);
    for (const no of ['footer', 'footer.columns.x.heading', 'footer.columns.1.links', 'pages.cart.title', 'shop.name', 'footer.heading.x']) expect(THEME_FIELD_PATH.test(no)).toBe(false);
  });

  it('a section element sends no scope key', () => {
    document.body.innerHTML = PAGE;
    const h = document.getElementById('h')!;
    click(h);
    expect(posted('element:click')[0][0]).not.toHaveProperty('scope');
  });
});

describe('rich text: inline mode, drop, refusal feedback, stale-target guard', () => {
  let undo: () => void;
  const click = (el: Element): void => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  };
  const posted = (type: string) => parent.postMessage.mock.calls.filter(([m]) => m.type === type);
  const mount = (inner: string, attrs = ''): HTMLElement => {
    document.body.innerHTML = `<main><div data-qk-block-index="0" data-qk-block-type="content"><div id="r" data-queek-field="body" data-queek-kind="richtext" ${attrs}>${inner}</div></div></main>`;
    return document.getElementById('r')!;
  };
  beforeEach(() => {
    undo = installElementLayer();
  });
  afterEach(() => undo());

  it('inline rich text (no block child): Enter saves, value is one line', () => {
    const r = mount('Fast <strong>delivery</strong>');
    click(r);
    click(r);
    r.querySelector('strong')!.textContent = 'free delivery';
    r.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(posted('field:edit')[0][0]).toMatchObject({ value: 'Fast **free delivery**' });
    expect(r.hasAttribute('contenteditable')).toBe(false);
  });

  it('drop inserts plain text only', () => {
    const r = mount('<p>Hello</p>');
    click(r);
    click(r);
    window.getSelection()!.setPosition(r.querySelector('p')!.firstChild, 5);
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(drop, 'dataTransfer', { value: { getData: (t: string) => (t === 'text/plain' ? ' there' : '<i>x</i>') } });
    r.querySelector('p')!.dispatchEvent(drop);
    expect(drop.defaultPrevented).toBe(true);
    expect(r.querySelector('i')).toBeNull();
    expect(r.textContent).toBe('Hello there');
  });

  it('a commit that cannot be written back sends field:refused and restores', () => {
    const r = mount('<p>Short</p>');
    click(r);
    click(r);
    r.innerHTML = '<table><tr><td>x</td></tr></table>';
    r.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(posted('field:refused')[0][0]).toMatchObject({ type: 'field:refused', index: 0, path: 'body', reason: 'unsupported' });
    expect(r.innerHTML).toBe('<p>Short</p>');
    click(r);
    click(r);
    r.querySelector('p')!.textContent = 'x'.repeat(2500);
    r.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(posted('field:refused')[1][0]).toMatchObject({ reason: 'too_long' });
    expect(posted('field:edit')).toHaveLength(0);
  });

  it('field:edit carries before for a theme target only', () => {
    document.body.innerHTML = '<footer><h3 id="t" data-queek-field="footer.heading" data-queek-kind="heading" data-queek-scope="theme">Shop</h3></footer>';
    const t = document.getElementById('t')!;
    click(t);
    click(t);
    t.textContent = 'Visit';
    t.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(posted('field:edit')[0][0]).toMatchObject({ scope: 'theme', before: 'Shop', value: 'Visit' });
    const r = mount('<p>Old</p>');
    click(r);
    click(r);
    r.querySelector('p')!.textContent = 'New';
    r.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(posted('field:edit')[1][0]).not.toHaveProperty('before');
    document.body.innerHTML = '<footer><div id="c" data-queek-field="footer.tagline" data-queek-kind="richtext" data-queek-scope="theme"><p>Old</p></div></footer>';
    const c = document.getElementById('c')!;
    click(c);
    click(c);
    c.querySelector('p')!.textContent = 'New';
    c.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(posted('field:edit')[2][0]).toMatchObject({ scope: 'theme', before: 'Old', value: 'New' });
  });

  it('an unset theme element (fallback showing) sends before "" and nothing when the text is left as the fallback', () => {
    document.body.innerHTML = '<footer><h3 id="t" data-queek-field="footer.heading" data-queek-kind="heading" data-queek-scope="theme" data-queek-unset="1">Quick links</h3></footer>';
    const t = document.getElementById('t')!;
    click(t);
    click(t);
    t.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(posted('field:edit')).toHaveLength(0);
    click(t);
    click(t);
    t.textContent = 'Explore';
    t.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(posted('field:edit')[0][0]).toMatchObject({ scope: 'theme', before: '', value: 'Explore' });
  });

  it('clearing all the text sends an empty value (rich and plain)', () => {
    const r = mount('<p>Words</p>');
    click(r);
    click(r);
    r.innerHTML = '';
    r.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(posted('field:edit')[0][0]).toMatchObject({ path: 'body', value: '' });
    document.body.innerHTML = '<main><div data-qk-block-index="0" data-qk-block-type="x"><h2 id="h" data-queek-field="title" data-queek-kind="heading">Title</h2></div></main>';
    const h = document.getElementById('h')!;
    click(h);
    click(h);
    h.textContent = '';
    h.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(posted('field:edit')[1][0]).toMatchObject({ path: 'title', value: '' });
  });

  it('exactly 2000 characters is accepted, 2001 is refused as too long', () => {
    const r = mount('<p>Short</p>');
    click(r);
    click(r);
    r.querySelector('p')!.textContent = 'x'.repeat(2000);
    r.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(posted('field:edit')[0][0].value).toHaveLength(2000);
    click(r);
    click(r);
    r.querySelector('p')!.textContent = 'y'.repeat(2001);
    r.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(posted('field:refused')[0][0]).toMatchObject({ reason: 'too_long' });
  });

  it('a multi-line plain paste ends in a field:edit with line breaks, never a silent restore', () => {
    const r = mount('<p>Hello</p>');
    click(r);
    click(r);
    window.getSelection()!.setPosition(r.querySelector('p')!.firstChild, 5);
    const paste = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(paste, 'clipboardData', { value: { getData: () => '\na\r\nb' } });
    r.dispatchEvent(paste);
    r.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(posted('field:edit')[0][0]).toMatchObject({ value: 'Hello\na\nb' });
  });

  it('an unset element cleared to nothing sends nothing', () => {
    document.body.innerHTML = '<footer><h3 id="t" data-queek-field="footer.heading" data-queek-kind="heading" data-queek-scope="theme" data-queek-unset="1">Quick links</h3></footer>';
    const t = document.getElementById('t')!;
    click(t);
    click(t);
    t.textContent = '';
    t.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(posted('field:edit')).toHaveLength(0);
  });

  it('an inline rich value with a <br> stays inline: Enter saves, no paragraph', () => {
    const r = mount('Fast<br>free');
    click(r);
    click(r);
    r.appendChild(document.createTextNode('!'));
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    r.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
    expect(posted('field:edit')[0][0]).toMatchObject({ value: 'Fast\nfree!' });
  });

  it('field:refused from a theme element carries scope theme', () => {
    document.body.innerHTML = '<footer><div id="c" data-queek-field="footer.tagline" data-queek-kind="richtext" data-queek-scope="theme"><p>Old</p></div></footer>';
    const c = document.getElementById('c')!;
    click(c);
    click(c);
    c.innerHTML = '<p>a <u>b</u></p>';
    c.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(posted('field:refused')[0][0]).toMatchObject({ scope: 'theme', index: null, path: 'footer.tagline', reason: 'unsupported' });
  });
});
