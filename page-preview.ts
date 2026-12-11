/**
 * `section:preview` (parent to frame): a setting change shown at once, before the real re-render lands. The dashboard sends the CSS variables
 * and data attributes the theme already reads for that setting (a colour, a spacing, a `data-align`), and the frame sets them on the section's
 * wrapper. Only values a stylesheet can use: variable names `--x`, attribute names `data-x` (never `data-qk-*`, which is the adapter's), values
 * of plain characters, at most 200 long. The preview goes away when the section's own markup is replaced by the real render, or on `clear`.
 */
const VAR = /^--[a-z][a-z0-9_-]{0,60}$/i;
const ATTR = /^data-(?!qk-)[a-z][a-z0-9-]{0,60}$/;
const VALUE = /^[^;{}<>\\\u0000-\u001f]{0,200}$/;
const URLISH = /url\s*\(|expression\s*\(|javascript:/i;

interface Applied {
  vars: string[];
  attrs: string[];
  observer: MutationObserver;
}

const applied = new Map<number, Applied>();

function wrapperOf(index: number): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-qk-block-index="${Number(index)}"]`);
}

export function clearSectionPreview(index: number): void {
  const entry = applied.get(index);
  const el = wrapperOf(index);
  if (entry) {
    entry.observer.disconnect();
    if (el) {
      entry.vars.forEach((name) => el.style.removeProperty(name));
      entry.attrs.forEach((name) => el.removeAttribute(name));
    }
  }
  applied.delete(index);
}

/** Applies what is valid of `vars` and `attrs` to section `index`; returns how many values were taken. */
export function applySectionPreview(index: number, vars: Record<string, unknown> = {}, attrs: Record<string, unknown> = {}): number {
  const el = wrapperOf(index);
  if (!el) return 0;
  clearSectionPreview(index);
  const taken = { vars: [] as string[], attrs: [] as string[] };
  for (const [name, value] of Object.entries(vars ?? {})) {
    if (!VAR.test(name) || typeof value !== 'string' || !VALUE.test(value) || URLISH.test(value)) continue;
    el.style.setProperty(name, value);
    taken.vars.push(name);
  }
  for (const [name, value] of Object.entries(attrs ?? {})) {
    if (!ATTR.test(name) || typeof value !== 'string' || !VALUE.test(value)) continue;
    el.setAttribute(name, value);
    taken.attrs.push(name);
  }
  return remember(index, el, taken.vars, taken.attrs);
}

/** Keeps what was set so `clear` and the real render can take it back; the observer drops it when the section's markup is replaced. */
function remember(index: number, el: HTMLElement, vars: string[], attrs: string[]): number {
  if (vars.length + attrs.length === 0) return 0;
  const before = applied.get(index);
  if (before) before.observer.disconnect();
  const observer = new MutationObserver((records) => {
    if (records.some((record) => record.type === 'childList' && (record.addedNodes.length > 0 || record.removedNodes.length > 0))) clearSectionPreview(index);
  });
  observer.observe(el, { childList: true, subtree: true });
  applied.set(index, { vars: [...new Set([...(before?.vars ?? []), ...vars])], attrs: [...new Set([...(before?.attrs ?? []), ...attrs])], observer });
  return vars.length + attrs.length;
}

const PATH = /^[a-z][a-z0-9_]{0,40}(\.[a-z0-9_]{1,40}){0,3}$/;
/** Paths a stylesheet can use without a re-render: a colour, a size, an alignment, a radius, a spacing. */
const LOOKS = /(^|[._])(colou?r|background|bg|accent|size|width|height|font|align|alignment|position|justify|radius|padding|margin|gap|spacing|space|density|columns|overlay|opacity|weight)([._]|$)/;
const CSS_VALUE = /^(#[0-9a-f]{3,8}|(rgba?|hsla?)\([0-9.,%\s/-]{1,60}\)|-?\d{0,4}(\.\d+)?(px|rem|em|%|vh|vw)?|[a-z][a-z0-9-]{0,30})$/i;
const ENUM_VALUE = /^[a-z][a-z0-9_-]{0,40}$/i;

/**
 * `section:preview {index, path, value}`: the dashboard cannot know a theme's variable names, so it sends the setting itself. The wrapper gets
 * `data-queek-setting-<path, dots as dashes>="<value>"` and, for a look-like path with a CSS-safe value, `--queek-<path>: <value>`; a theme that reads
 * them shows the change at once, anything else waits for the real render. Returns how many were set.
 */
export function applySettingPreview(index: number, path: unknown, value: unknown): number {
  if (typeof path !== 'string' || !PATH.test(path) || typeof value !== 'string' && typeof value !== 'number') return 0;
  const text = String(value);
  const el = wrapperOf(index);
  if (!el || !VALUE.test(text) || URLISH.test(text)) return 0;
  const name = path.replace(/\./g, '-').replace(/_/g, '-');
  const looks = LOOKS.test(path);
  const attrs: string[] = [];
  const vars: string[] = [];
  if (looks || ENUM_VALUE.test(text)) {
    el.setAttribute(`data-queek-setting-${name}`, text);
    attrs.push(`data-queek-setting-${name}`);
  }
  if (looks && CSS_VALUE.test(text)) {
    el.style.setProperty(`--queek-${name}`, text);
    vars.push(`--queek-${name}`);
  }
  return remember(index, el, vars, attrs);
}
