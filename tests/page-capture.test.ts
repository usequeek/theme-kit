// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CAPTURE_TIMEOUT_MS, capturePage, dataUrlBytes, encodeWithin, type CaptureRequest } from '../page-capture';
import { buildOutline, OUTLINE_MAX_BYTES, pageHtml } from '../page-outline';

/** A canvas whose encoded size follows its pixels and quality, so the step-down is observable without a real rasteriser. */
function fakeCanvas(width: number, height: number): HTMLCanvasElement {
  return { width, height, toDataURL: (mime: string, quality: number) => sizedUrl(mime, Math.round(width * height * quality * 0.01)) } as unknown as HTMLCanvasElement;
}

function sizedUrl(mime: string, bytes: number): string {
  return `data:${mime};base64,${'A'.repeat(Math.ceil((bytes * 4) / 3))}`;
}

function setPage(width: number, height: number): void {
  Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: width });
  Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: height });
}

const page = (over: Partial<CaptureRequest> = {}): CaptureRequest => ({ id: 'c1', scope: 'page', ...over });

beforeEach(() => {
  document.body.innerHTML = '';
  setPage(1280, 3000);
  // `scaled()` draws into a second canvas: jsdom has no 2d context, so the scaled canvas is a fake with the same size rule.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(function (this: HTMLCanvasElement, mime = 'image/png', quality = 1) {
    return sizedUrl(mime, Math.round(this.width * this.height * Number(quality) * 0.01));
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('encodeWithin: WebP within maxBytes', () => {
  it('keeps the asked quality when it fits', () => {
    const out = encodeWithin(fakeCanvas(640, 1500), { format: 'webp', quality: 0.8, maxBytes: 400_000 });
    expect(out?.dataUrl.startsWith('data:image/webp')).toBe(true);
    expect(out?.width).toBe(640);
  });

  it('steps the quality 0.8 -> 0.6 -> 0.45, then scales down', () => {
    const qualities: number[] = [];
    const canvas = { width: 1000, height: 1000, toDataURL: (mime: string, q: number) => { qualities.push(q); return sizedUrl(mime, 1_000_000 * q); } } as unknown as HTMLCanvasElement;
    expect(encodeWithin(canvas, { format: 'webp', quality: 0.8, maxBytes: 460_000 })?.width).toBe(1000);
    expect(qualities).toEqual([0.8, 0.6, 0.45]);

    const big = fakeCanvas(2000, 2000);
    const out = encodeWithin(big, { format: 'webp', quality: 0.8, maxBytes: 10_000 });
    expect(out).not.toBeNull();
    expect(out?.bytes).toBeLessThanOrEqual(10_000);
    expect(out?.width).toBeLessThan(2000);
  });

  it('gives up (null) when even the smallest picture is too big', () => {
    expect(encodeWithin(fakeCanvas(4000, 4000), { format: 'webp', quality: 0.8, maxBytes: 10_000 })).toBeNull();
  });

  it('falls back to JPEG when the browser cannot write WebP', () => {
    const png = { width: 10, height: 10, toDataURL: (mime: string) => (mime === 'image/webp' ? sizedUrl('image/png', 100) : sizedUrl('image/jpeg', 80)) } as unknown as HTMLCanvasElement;
    expect(encodeWithin(png, { format: 'webp', quality: 0.8, maxBytes: 1000 })?.dataUrl.startsWith('data:image/jpeg')).toBe(true);
  });

  it('counts the decoded bytes of a data URL', () => {
    expect(dataUrlBytes('data:image/webp;base64,QUJD')).toBe(3);
    expect(dataUrlBytes('data:image/webp;base64,QUI=')).toBe(2);
  });
});

describe('capturePage (capture library mocked)', () => {
  it('page scope: ok with the page size capped at maxHeight, WebP under maxBytes', async () => {
    const rasterise = vi.fn(async () => fakeCanvas(640, 2000));
    const result = await capturePage(page(), { rasterise });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.id).toBe('c1');
    expect(result.dataUrl.startsWith('data:image/webp')).toBe(true);
    expect(result.bytes).toBeLessThanOrEqual(400_000);
    expect(typeof result.ms).toBe('number');
    expect(rasterise).toHaveBeenCalledWith(document.documentElement, { pixelRatio: 0.5, width: 1280, height: 3000, backgroundColor: '#ffffff' });
    await capturePage(page({ maxHeight: 1500, pixelRatio: 1 }), { rasterise });
    expect(rasterise).toHaveBeenLastCalledWith(document.documentElement, { pixelRatio: 1, width: 1280, height: 1500, backgroundColor: '#ffffff' });
  });

  it('too_large: steps quality, then scale, then says so', async () => {
    const rasterise = vi.fn(async () => fakeCanvas(4000, 4000));
    const result = await capturePage(page({ maxBytes: 10_000 }), { rasterise });
    expect(result).toEqual({ id: 'c1', ok: false, error: 'too_large' });
  });

  it('too_large picture is delivered once a step makes it fit', async () => {
    const rasterise = vi.fn(async () => fakeCanvas(2000, 2000));
    const result = await capturePage(page({ maxBytes: 20_000 }), { rasterise });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.bytes).toBeLessThanOrEqual(20_000);
  });

  it('timeout: a capture that never finishes answers `timeout`', async () => {
    vi.useFakeTimers();
    const pending = capturePage(page(), { rasterise: () => new Promise<HTMLCanvasElement>(() => undefined) });
    await vi.advanceTimersByTimeAsync(CAPTURE_TIMEOUT_MS + 10);
    await expect(pending).resolves.toEqual({ id: 'c1', ok: false, error: 'timeout' });
  });

  it('failed: the library throws; origin: a tainted canvas', async () => {
    expect(await capturePage(page(), { rasterise: async () => { throw new Error('boom'); } })).toEqual({ id: 'c1', ok: false, error: 'failed' });
    const tainted = async (): Promise<HTMLCanvasElement> => { throw new DOMException('tainted', 'SecurityError'); };
    expect(await capturePage(page(), { rasterise: tainted })).toEqual({ id: 'c1', ok: false, error: 'origin' });
  });

  it('section scope: captures that section, as WebP within maxBytes', async () => {
    document.body.innerHTML = '<div data-qk-block-index="0"></div><div data-qk-block-index="2" id="s2"></div>';
    const section = document.getElementById('s2') as HTMLElement;
    section.getBoundingClientRect = () => ({ width: 900, height: 5000 }) as DOMRect;
    const rasterise = vi.fn(async () => fakeCanvas(450, 2000));
    const result = await capturePage({ id: 's', scope: 'section', index: 2 }, { rasterise });
    expect(result.ok).toBe(true);
    expect(rasterise).toHaveBeenCalledWith(section, { pixelRatio: 0.5, width: 900, height: 4000, backgroundColor: '#ffffff' });
    if (result.ok) expect(result.dataUrl.startsWith('data:image/webp')).toBe(true);
    expect(await capturePage({ id: 's', scope: 'section', index: 9 }, { rasterise })).toEqual({ id: 's', ok: false, error: 'failed' });
  });

  it('section scope steps down too (the old JPEG-only path had no byte limit)', async () => {
    document.body.innerHTML = '<div data-qk-block-index="0"></div>';
    (document.querySelector('[data-qk-block-index]') as HTMLElement).getBoundingClientRect = () => ({ width: 1000, height: 1000 }) as DOMRect;
    const result = await capturePage({ id: 's', scope: 'section', index: 0, maxBytes: 20_000 }, { rasterise: async () => fakeCanvas(2000, 2000) });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.bytes).toBeLessThanOrEqual(20_000);
  });

  it('viewport scope: draws the page down to the viewport bottom and keeps the part in view', async () => {
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 1000 });
    const rasterise = vi.fn(async () => fakeCanvas(640, 900));
    const result = await capturePage({ id: 'v', scope: 'viewport' }, { rasterise });
    expect(rasterise).toHaveBeenCalledWith(document.documentElement, { pixelRatio: 0.5, width: 1280, height: 1800, backgroundColor: '#ffffff' });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.height).toBe(400);
  });

  it('waits for the images in range (lazy ones are made eager) before shooting, capped', async () => {
    document.body.innerHTML = '<img id="a" loading="lazy" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">';
    const img = document.getElementById('a') as HTMLImageElement;
    Object.defineProperty(img, 'complete', { value: false });
    vi.useFakeTimers();
    const rasterise = vi.fn(async () => fakeCanvas(10, 10));
    const pending = capturePage(page(), { rasterise });
    await vi.advanceTimersByTimeAsync(100);
    expect(img.getAttribute('loading')).toBe('eager');
    expect(rasterise).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(4500);
    expect((await pending).ok).toBe(true);
    expect(rasterise).toHaveBeenCalledOnce();
  });
});

describe('outline (page:outline) and html (page:html)', () => {
  const section = (i: number, copy: string): string => `<div data-qk-block-index="${i}" data-qk-block-type="hero" data-qk-block-variant="split">
    <h2>Heading ${i}</h2><p>${copy}</p><img src="x.jpg"><img src="y.jpg"><a class="btn btn-primary" href="/shop">Shop now</a>
    <a href="/products/a">A</a><a href="/products/b">B</a><button class="qk-editable-add">+</button><script>var secret = 1</script></div>`;

  it('reads sections: type, variant, heading, 160-char text, images, buttons, products; never scripts or editor buttons', () => {
    document.title = 'Home | Acme';
    document.body.innerHTML = `<div data-qk-region="header"><nav>Menu Shop Cart</nav></div>${section(0, 'x'.repeat(400))}<div data-qk-region="footer"><footer>Contact us</footer></div>`;
    const { outline, bytes } = buildOutline();
    expect(outline.title).toBe('Home | Acme');
    expect(outline.sections).toHaveLength(1);
    const first = outline.sections[0];
    expect(first).toMatchObject({ index: 0, type: 'hero', variant: 'split', heading: 'Heading 0', images: 2, products: 2 });
    expect(first.text?.length).toBeLessThanOrEqual(160);
    expect(first.text).not.toContain('secret');
    expect(first.text).not.toContain('+');
    expect(first.buttons).toContain('Shop now');
    expect(outline.chrome.header).toEqual({ present: true, text: 'Menu Shop Cart' });
    expect(outline.chrome.footer.text).toBe('Contact us');
    expect(bytes).toBeLessThanOrEqual(OUTLINE_MAX_BYTES);
    expect(outline.truncated).toBeUndefined();
  });

  it('is at most 6 KB: sections are dropped from the end and truncated is set', () => {
    document.body.innerHTML = Array.from({ length: 80 }, (_, i) => section(i, `Copy for section ${i}. `.repeat(20))).join('');
    const { outline, bytes } = buildOutline();
    expect(bytes).toBeLessThanOrEqual(OUTLINE_MAX_BYTES);
    expect(new TextEncoder().encode(JSON.stringify(outline)).length).toBe(bytes);
    expect(outline.truncated).toBe(true);
    expect(outline.sections.length).toBeGreaterThan(0);
    expect(outline.sections.length).toBeLessThan(80);
    expect(outline.sections.map((s) => s.index)).toEqual([...outline.sections.map((s) => s.index)].sort((a, b) => a - b));
    expect(outline.sections[0].index).toBe(0);
  });

  it('page html has no scripts, inline handlers or editor controls, and a base so URLs keep working', () => {
    document.head.innerHTML = '<title>T</title><script>window.x=1</script>';
    document.body.innerHTML = '<div onclick="steal()"><button class="qk-editable-add">+</button><p>Hello</p><script>evil()</script></div>';
    const html = pageHtml();
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('Hello');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('onclick');
    expect(html).not.toContain('qk-editable-add');
    expect(html).toContain('<base href=');
  });
});
