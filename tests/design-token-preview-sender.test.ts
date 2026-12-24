import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachDesignTokenPreviewListener } from '../design-token-preview';
import { setEditorOrigins } from '../editor-origins';

const DASHBOARD = 'https://dashboard.usequeek.com';
const STORE = 'https://store.example';

/** The live design tokens follow the bridge's rule: the framing page with a listed origin, or the page itself. */
describe('design token preview sender', () => {
  const page = Object.assign(new EventTarget(), { parent: {}, location: { origin: STORE } });

  beforeEach(() => {
    vi.stubGlobal('window', page);
    setEditorOrigins([DASHBOARD]);
  });
  afterEach(() => {
    setEditorOrigins(undefined);
    vi.unstubAllGlobals();
  });

  function applied(origin: string, source: unknown): boolean {
    const setProperty = vi.fn();
    const dispose = attachDesignTokenPreviewListener({ style: { setProperty } });
    const data = { __queekEditor: true, kind: 'design-tokens', tokens: { color: { primary: '#ff0000' } } };
    page.dispatchEvent(Object.assign(new Event('message'), { data, origin, source }));
    dispose();
    return setProperty.mock.calls.some(([key, value]) => key === '--brand-primary' && value === '#ff0000');
  }

  it('applies tokens from the dashboard and from the page itself', () => {
    expect(applied(DASHBOARD, page.parent)).toBe(true);
    expect(applied(STORE, page)).toBe(true);
  });

  it('ignores tokens from anyone else', () => {
    expect(applied('https://other.example', page.parent)).toBe(false);
    expect(applied('null', page.parent)).toBe(false);
    expect(applied(DASHBOARD, {})).toBe(false);
  });
});
