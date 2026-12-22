// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

const nav = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: nav.refresh }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DASHBOARD = 'https://dashboard.usequeek.com';
const OTHER = 'https://other.example';

function fakeParent(): { postMessage: ReturnType<typeof vi.fn> } {
  return { postMessage: vi.fn() };
}

function setUrl(search: string): void {
  window.history.replaceState({}, '', `/${search}`);
}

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
