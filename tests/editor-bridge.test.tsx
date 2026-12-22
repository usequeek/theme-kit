// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const nav = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: nav.refresh }) }));
// The capture library is the only thing mocked: a canvas whose encoded size follows its pixels.
vi.mock('../capture-adapter', () => ({
  rasterise: vi.fn(async () => ({ width: 640, height: 1500, toDataURL: (mime: string) => `data:${mime};base64,${'A'.repeat(4000)}` })),
}));

import { applyCanvasMode, isCanvasUrl } from '../canvas-mode';
import { consentBannerWanted, consentPending } from '../apps/consent-offers';
import { editorTargets, isEditorOrigin, notePeerOrigin, resetEditorOrigins, setEditorOrigins } from '../editor-origins';
import { forwardKey, handlePageMessage, resetPageSize, SIZE_DEBOUNCE_MS, startPageSize } from '../page-bridge';
import { useCanvasMode } from '../edit-mode';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DASHBOARD = 'https://dashboard.usequeek.com';
const OTHER = 'https://evil.example';

function event(data: unknown, origin: string, source: unknown = window.parent): MessageEvent {
  return { data, origin, source } as unknown as MessageEvent;
}

function fakeParent(): { postMessage: ReturnType<typeof vi.fn> } {
  return { postMessage: vi.fn() };
}

function setUrl(search: string): void {
  window.history.replaceState({}, '', `/${search}`);
}

function setPageSize(width: number, height: number): void {
  Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: width });
  Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: height });
}

beforeEach(() => {
  resetEditorOrigins();
  resetPageSize();
  setUrl('');
  document.head.innerHTML = '';
  document.body.innerHTML = '';
  setPageSize(1280, 2000);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('editor-origin allowlist', () => {
  it('lists the storefront-provided origin only; an opaque origin is never listed', () => {
    setEditorOrigins([DASHBOARD, 'not a url', 'null']);
    expect(isEditorOrigin(DASHBOARD)).toBe(true);
    expect(isEditorOrigin(OTHER)).toBe(false);
    expect(isEditorOrigin('null')).toBe(false);
    expect(isEditorOrigin('')).toBe(false);
  });

  it('allows local dev servers outside production, never in production', () => {
    setEditorOrigins([DASHBOARD]);
    expect(isEditorOrigin('http://localhost:3000')).toBe(true);
    expect(isEditorOrigin('http://127.0.0.1:5173')).toBe(true);
    vi.stubEnv('NODE_ENV', 'production');
    expect(isEditorOrigin('http://localhost:3000')).toBe(false);
    expect(isEditorOrigin(DASHBOARD)).toBe(true);
  });

  it('push messages go to the parent that spoke, else every listed origin', () => {
    setEditorOrigins([DASHBOARD, 'https://staging.example']);
    expect(editorTargets()).toEqual([DASHBOARD, 'https://staging.example']);
    notePeerOrigin(DASHBOARD);
    expect(editorTargets()).toEqual([DASHBOARD]);
  });
});

describe('page:* messages: answered to a listed origin only', () => {
  it('a listed origin gets the reply, addressed to that origin (never "*")', async () => {
    setEditorOrigins([DASHBOARD]);
    document.body.innerHTML = '<div data-qk-block-index="0" data-qk-block-type="hero"><h2>Hello</h2></div>';
    const source = fakeParent();
    const handled = await handlePageMessage(event({ source: 'queek-merchant', type: 'page:outline', id: 'a1' }, DASHBOARD, source));
    expect(handled).toBe(true);
    expect(source.postMessage).toHaveBeenCalledTimes(1);
    const [payload, target] = source.postMessage.mock.calls[0];
    expect(target).toBe(DASHBOARD);
    expect(payload).toMatchObject({ source: 'queek-storefront', type: 'page:outlined', id: 'a1', ok: true });
    expect(payload.outline.sections[0]).toMatchObject({ index: 0, type: 'hero', heading: 'Hello' });
  });

  it('page:capture answers page:captured with the picture; page:html answers page:html', async () => {
    setEditorOrigins([DASHBOARD]);
    const source = fakeParent();
    await handlePageMessage(event({ source: 'queek-merchant', type: 'page:capture', id: 'c', scope: 'page' }, DASHBOARD, source));
    const [captured, capturedTarget] = source.postMessage.mock.calls[0];
    expect(capturedTarget).toBe(DASHBOARD);
    expect(captured).toMatchObject({ type: 'page:captured', id: 'c', ok: true, width: 640, height: 1500 });
    expect(captured.dataUrl.startsWith('data:image/webp;base64,')).toBe(true);
    await handlePageMessage(event({ source: 'queek-merchant', type: 'page:html', id: 'h' }, DASHBOARD, source));
    expect(source.postMessage.mock.calls[1][0]).toMatchObject({ type: 'page:html', id: 'h', ok: true });
    expect(source.postMessage.mock.calls[1][1]).toBe(DASHBOARD);
  });

  it('a bad capture request is answered `failed`, never thrown', async () => {
    setEditorOrigins([DASHBOARD]);
    const source = fakeParent();
    await handlePageMessage(event({ source: 'queek-merchant', type: 'page:capture', id: 'c', scope: 'bogus' }, DASHBOARD, source));
    expect(source.postMessage.mock.calls[0][0]).toMatchObject({ type: 'page:captured', ok: false, error: 'failed' });
  });

  it('any other origin, an opaque one, or an empty list gets NOTHING', async () => {
    const source = fakeParent();
    for (const origin of [OTHER, 'null', '']) {
      setEditorOrigins([DASHBOARD]);
      await handlePageMessage(event({ source: 'queek-merchant', type: 'page:outline', id: 'x' }, origin, source));
      await handlePageMessage(event({ source: 'queek-merchant', type: 'page:capture', id: 'x', scope: 'page' }, origin, source));
      await handlePageMessage(event({ source: 'queek-merchant', type: 'page:html', id: 'x' }, origin, source));
    }
    resetEditorOrigins();
    await handlePageMessage(event({ source: 'queek-merchant', type: 'page:outline', id: 'x' }, DASHBOARD, source));
    expect(source.postMessage).not.toHaveBeenCalled();
  });

  it('old messages are not handled here (their behaviour is unchanged)', async () => {
    setEditorOrigins([DASHBOARD]);
    const source = fakeParent();
    for (const type of ['block:select', 'blocks:set', 'refresh', 'tab:active']) {
      expect(await handlePageMessage(event({ source: 'queek-merchant', type }, OTHER, source))).toBe(false);
    }
    expect(source.postMessage).not.toHaveBeenCalled();
  });
});

describe('page:size', () => {
  function frameInside(parent: { postMessage: ReturnType<typeof vi.fn> }): void {
    Object.defineProperty(window, 'parent', { configurable: true, value: parent });
  }

  afterEach(() => {
    Object.defineProperty(window, 'parent', { configurable: true, value: window });
  });

  it('announces on ready, then once per lull when the height moved by more than 4 px (150 ms debounce)', () => {
    vi.useFakeTimers();
    const parent = fakeParent();
    frameInside(parent);
    setEditorOrigins([DASHBOARD]);
    startPageSize();
    expect(parent.postMessage).toHaveBeenCalledTimes(1);
    expect(parent.postMessage).toHaveBeenLastCalledWith({ source: 'queek-storefront', type: 'page:size', height: 2000, width: 1280 }, DASHBOARD);

    setPageSize(1280, 2003); // 3 px: below the threshold
    window.dispatchEvent(new Event('resize'));
    vi.advanceTimersByTime(SIZE_DEBOUNCE_MS + 10);
    expect(parent.postMessage).toHaveBeenCalledTimes(1);

    setPageSize(1280, 2500);
    for (let i = 0; i < 5; i += 1) {
      window.dispatchEvent(new Event('resize'));
      vi.advanceTimersByTime(40);
    }
    expect(parent.postMessage).toHaveBeenCalledTimes(1); // still inside the lull
    vi.advanceTimersByTime(SIZE_DEBOUNCE_MS);
    expect(parent.postMessage).toHaveBeenCalledTimes(2);
    expect(parent.postMessage).toHaveBeenLastCalledWith({ source: 'queek-storefront', type: 'page:size', height: 2500, width: 1280 }, DASHBOARD);

    setPageSize(390, 2500); // width alone is news too
    window.dispatchEvent(new Event('resize'));
    vi.advanceTimersByTime(SIZE_DEBOUNCE_MS + 10);
    expect(parent.postMessage).toHaveBeenCalledTimes(3);
  });

  it('with no listed origin it tells no one, and tells the parent once the list arrives', () => {
    const parent = fakeParent();
    frameInside(parent);
    startPageSize();
    expect(parent.postMessage).not.toHaveBeenCalled();
    setEditorOrigins([DASHBOARD]);
    startPageSize();
    expect(parent.postMessage).toHaveBeenCalledTimes(1);
  });

  it('a page that is not framed says nothing', () => {
    setEditorOrigins([DASHBOARD]);
    const spy = vi.spyOn(window, 'postMessage');
    startPageSize();
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('keys inside the frame reach the dashboard', () => {
  afterEach(() => {
    Object.defineProperty(window, 'parent', { configurable: true, value: window });
  });

  const key = (init: KeyboardEventInit & { key: string }, target: Element = document.body): KeyboardEvent => {
    const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    Object.defineProperty(e, 'target', { value: target });
    return e;
  };

  it('Ctrl/Cmd+K, Escape and the up/down arrows go to the listed parent only, and the frame ignores them', () => {
    const parent = fakeParent();
    Object.defineProperty(window, 'parent', { configurable: true, value: parent });
    setEditorOrigins([DASHBOARD]);
    const k = key({ key: 'k', ctrlKey: true });
    expect(forwardKey(k)).toBe(true);
    expect(k.defaultPrevented).toBe(true);
    expect(parent.postMessage).toHaveBeenLastCalledWith({ source: 'queek-storefront', type: 'key', key: 'k', meta: false, ctrl: true, shift: false }, DASHBOARD);
    expect(forwardKey(key({ key: 'K', metaKey: true }))).toBe(true);
    expect(forwardKey(key({ key: 'Escape' }))).toBe(true);
    expect(forwardKey(key({ key: 'ArrowDown' }))).toBe(true);
    expect(forwardKey(key({ key: 'ArrowUp', shiftKey: true }))).toBe(true);
    expect(parent.postMessage).toHaveBeenCalledTimes(5);
    for (const call of parent.postMessage.mock.calls) expect(call[1]).toBe(DASHBOARD);
  });

  it('typing in a field, other keys, an unframed page and an unlisted parent send nothing', () => {
    const parent = fakeParent();
    Object.defineProperty(window, 'parent', { configurable: true, value: parent });
    setEditorOrigins([DASHBOARD]);
    const input = document.createElement('input');
    document.body.appendChild(input);
    expect(forwardKey(key({ key: 'ArrowDown' }, input))).toBe(false);
    expect(forwardKey(key({ key: 'k', ctrlKey: true }, input))).toBe(false);
    expect(forwardKey(key({ key: 'a' }))).toBe(false);
    expect(forwardKey(key({ key: 'ArrowDown', altKey: true }))).toBe(false);
    resetEditorOrigins();
    expect(forwardKey(key({ key: 'Escape' }))).toBe(false);
    expect(parent.postMessage).not.toHaveBeenCalled();
    Object.defineProperty(window, 'parent', { configurable: true, value: window });
    setEditorOrigins([DASHBOARD]);
    expect(forwardKey(key({ key: 'Escape' }))).toBe(false);
  });
});

describe('canvas=1 mode', () => {
  it('rides on edit=1: a shopper typing ?canvas=1 gets nothing', () => {
    expect(isCanvasUrl('?edit=1&canvas=1')).toBe(true);
    expect(isCanvasUrl('?canvas=1')).toBe(false);
    expect(isCanvasUrl('?edit=1')).toBe(false);
    expect(isCanvasUrl('?edit=1&canvas=0')).toBe(false);
  });

  it('images eager (also ones added later), autoplay video stopped, animations jump to their end, overlays hidden, undone cleanly', async () => {
    document.body.innerHTML = '<img id="a" loading="lazy" decoding="async" src="a.jpg"><video id="v" autoplay loop poster="p.jpg"></video>';
    const undo = applyCanvasMode();
    expect(document.documentElement.getAttribute('data-qk-canvas')).toBe('1');
    expect(document.getElementById('a')?.getAttribute('loading')).toBe('eager');
    expect(document.getElementById('a')?.getAttribute('decoding')).toBe('sync');
    expect(document.getElementById('v')?.hasAttribute('autoplay')).toBe(false);
    expect(document.getElementById('v')?.hasAttribute('loop')).toBe(false);
    const css = document.getElementById('qk-canvas-mode')?.textContent ?? '';
    expect(css).toContain('animation-duration');
    expect(css).toContain('content-visibility: visible');
    expect(css).toContain('transition-duration: 0s');

    const late = document.createElement('img');
    late.setAttribute('loading', 'lazy');
    document.body.appendChild(late);
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(late.getAttribute('loading')).toBe('eager');

    applyCanvasMode(); // twice is the same as once
    expect(document.querySelectorAll('#qk-canvas-mode')).toHaveLength(1);
    undo();
    expect(document.getElementById('qk-canvas-mode')).toBeNull();
    expect(document.documentElement.hasAttribute('data-qk-canvas')).toBe(false);
  });

  it('the cookie banner stays shut (consent), the footer link logic does not change', () => {
    const offers = { analytics: true, marketing: false };
    expect(consentBannerWanted(offers, null, null)).toBe(true);
    setUrl('?edit=1&canvas=1');
    expect(consentBannerWanted(offers, null, null)).toBe(false);
    expect(consentPending(offers, null, null)).toBe(true);
  });

  it('useCanvasMode: false on the server render, true on the client for ?edit=1&canvas=1', async () => {
    setUrl('?edit=1&canvas=1');
    const seen: boolean[] = [];
    function Probe(): null {
      seen.push(useCanvasMode());
      return null;
    }
    const root = createRoot(document.createElement('div'));
    await act(async () => root.render(<Probe />));
    expect(seen.at(-1)).toBe(true);
    setUrl('?edit=1');
    const again: boolean[] = [];
    function Probe2(): null {
      again.push(useCanvasMode());
      return null;
    }
    await act(async () => root.render(<Probe2 />));
    expect(again.at(-1)).toBe(false);
    await act(async () => root.unmount());
  });
});

describe('ActiveBridge: ready goes to the editor, not to everyone', () => {
  it('the mobile WebView (host=native) keeps "*"; a frame with no origin list says nothing yet', async () => {
    vi.resetModules();
    setUrl('?edit=1&host=native');
    const parent = fakeParent();
    Object.defineProperty(window, 'parent', { configurable: true, value: parent });
    try {
      const { ActiveBridge } = await import('../edit-mode-active');
      const root = createRoot(document.createElement('div'));
      await act(async () => root.render(<ActiveBridge />));
      const ready = parent.postMessage.mock.calls.filter(([payload]) => payload.type === 'ready');
      expect(ready).toHaveLength(1);
      expect(ready[0][1]).toBe('*');
      await act(async () => root.unmount());
    } finally {
      Object.defineProperty(window, 'parent', { configurable: true, value: window });
    }
    vi.resetModules();
    setUrl('?edit=1');
    const quiet = fakeParent();
    Object.defineProperty(window, 'parent', { configurable: true, value: quiet });
    try {
      resetEditorOrigins();
      const { ActiveBridge } = await import('../edit-mode-active');
      const root = createRoot(document.createElement('div'));
      await act(async () => root.render(<ActiveBridge />));
      expect(quiet.postMessage.mock.calls.filter(([payload]) => payload.type === 'ready')).toHaveLength(0);
      await act(async () => root.unmount());
    } finally {
      Object.defineProperty(window, 'parent', { configurable: true, value: window });
    }
  });
});

describe('ActiveBridge: ready, size, canvas, and the origin list', () => {
  it("announces ready{canvas, protocol:1} once, to the editor origin and never '*', starts the page size, answers a listed origin only", async () => {
    vi.resetModules();
    setUrl('?edit=1&canvas=1');
    const parent = fakeParent();
    Object.defineProperty(window, 'parent', { configurable: true, value: parent });
    try {
      const { ActiveBridge } = await import('../edit-mode-active');
      const origins = [DASHBOARD];
      const root = createRoot(document.createElement('div'));
      await act(async () => root.render(<ActiveBridge editorOrigins={origins} />));
      await act(async () => root.render(<ActiveBridge editorOrigins={[...origins]} />)); // a new array each render is not a restart

      const calls = parent.postMessage.mock.calls;
      const ready = calls.filter(([payload]) => payload.type === 'ready');
      expect(ready).toHaveLength(1);
      expect(ready[0]).toEqual([{ source: 'queek-storefront', type: 'ready', canvas: true, protocol: 1, status: null }, DASHBOARD]);
      expect(calls.filter(([payload]) => payload.type === 'page:size')).toHaveLength(1);
      expect(calls.find(([payload]) => payload.type === 'page:size')?.[1]).toBe(DASHBOARD);
      expect(document.documentElement.getAttribute('data-qk-canvas')).toBe('1');

      const answers = () => parent.postMessage.mock.calls.filter(([payload]) => payload.type === 'page:outlined');
      const send = (origin: string): void => {
        window.dispatchEvent(Object.assign(new Event('message'), { data: { source: 'queek-merchant', type: 'page:outline', id: 'o' }, origin, source: parent }));
      };
      send(OTHER);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(answers()).toHaveLength(0);
      send(DASHBOARD);
      await vi.waitFor(() => expect(answers()).toHaveLength(1));
      expect(answers()[0][1]).toBe(DASHBOARD);
      await act(async () => root.unmount());
      expect(document.documentElement.hasAttribute('data-qk-canvas')).toBe(false);
    } finally {
      Object.defineProperty(window, 'parent', { configurable: true, value: window });
    }
  });
});

describe('a frame whose parent has an opaque origin', () => {
  // Inside a sandboxed parent (no allow-same-origin) the store frame has an opaque origin too: reading `localStorage`,
  // `sessionStorage` or `document.cookie` throws a SecurityError, which took the whole page down before first paint.
  it('the bridge does not need storage, and an opaque origin gets no answer to a page:* message', async () => {
    const denied = (): never => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    };
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(denied);
    vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(denied);
    setUrl('?edit=1&canvas=1');
    setEditorOrigins([DASHBOARD]);
    const source = fakeParent();
    await expect(handlePageMessage(event({ source: 'queek-merchant', type: 'page:outline', id: 'x' }, 'null', source))).resolves.toBe(true);
    expect(source.postMessage).not.toHaveBeenCalled();
    // and the page's own answer to an allowed parent reads no storage
    await handlePageMessage(event({ source: 'queek-merchant', type: 'page:outline', id: 'y' }, DASHBOARD, source));
    expect(source.postMessage).toHaveBeenCalledTimes(1);
  });
});

describe('every bridge message comes from the editor', () => {
  const DRAFT = [{ type: 'content', data: { markdown: 'Draft' } }];

  async function mounted(run: (send: (data: object, origin: string, source: unknown) => Promise<void>, parent: unknown, state: () => { blocks: unknown; selected: string | null; refreshes: number }) => Promise<void>): Promise<void> {
    vi.resetModules();
    nav.refresh.mockClear();
    setUrl('?edit=1');
    const parent = fakeParent();
    Object.defineProperty(window, 'parent', { configurable: true, value: parent });
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    const { ActiveBlock, ActiveBridge } = await import('../edit-mode-active');
    const { useEditPreviewStore } = await import('../stores/edit-preview-store');
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    try {
      await act(async () => root.render(<><ActiveBridge editorOrigins={[DASHBOARD]} /><ActiveBlock index={0} type="content">Words</ActiveBlock></>));
      await run(
        async (data, origin, source) => {
          await act(async () => void window.dispatchEvent(Object.assign(new Event('message'), { data: { source: 'queek-merchant', ...data }, origin, source })));
        },
        parent,
        () => ({ blocks: useEditPreviewStore.getState().blocks, selected: host.querySelector('[data-qk-block-index]')!.getAttribute('data-qk-selected'), refreshes: nav.refresh.mock.calls.length }),
      );
    } finally {
      await act(async () => root.unmount());
      Object.defineProperty(window, 'parent', { configurable: true, value: window });
    }
  }
  const MESSAGES = [{ type: 'blocks:set', blocks: DRAFT }, { type: 'block:select', index: 0 }, { type: 'refresh' }];
  const UNTOUCHED = { blocks: null, selected: null, refreshes: 0 };
  const APPLIED = { blocks: DRAFT, selected: '1', refreshes: 1 };

  it('the framing page with a listed origin', async () => {
    await mounted(async (send, parent, state) => {
      for (const message of MESSAGES) await send(message, DASHBOARD, parent);
      expect(state()).toEqual(APPLIED);
    });
  });

  it('not an unlisted origin, an opaque one, or a window other than the framing page', async () => {
    await mounted(async (send, parent, state) => {
      for (const message of MESSAGES) {
        await send(message, OTHER, parent);
        await send(message, 'null', parent);
        await send(message, DASHBOARD, fakeParent());
        await send(message, OTHER, window);
        await send(message, window.location.origin, fakeParent());
      }
      expect(state()).toEqual(UNTOUCHED);
    });
  });

  it('the page itself, which is how the mobile app posts from its WebView', async () => {
    await mounted(async (send, _parent, state) => {
      for (const message of MESSAGES) await send(message, window.location.origin, window);
      expect(state()).toEqual(APPLIED);
    });
  });
});
