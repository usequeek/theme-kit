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
  if (taken.vars.length + taken.attrs.length === 0) return 0;
  // The real render replaces the section's children: the preview has done its job then.
  const observer = new MutationObserver((records) => {
    if (records.some((record) => record.type === 'childList' && (record.addedNodes.length > 0 || record.removedNodes.length > 0))) clearSectionPreview(index);
  });
  observer.observe(el, { childList: true, subtree: true });
  applied.set(index, { ...taken, observer });
  return taken.vars.length + taken.attrs.length;
}
