import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// GUARDRAIL: a browser that blocks site storage THROWS on a bare read of `window.localStorage` (SecurityError), which crashed whole
// storefront pages. So the kit reaches `localStorage` / `sessionStorage` through ONE door: utils/safe-storage.ts (`localStore` /
// `sessionStore`), which never throws and keeps a stable in-memory value when the browser's storage is unreachable.

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DOOR = 'utils/safe-storage.ts';
// The one other file that names them: the page-level stand-in the host writes into an editor frame under a sandboxed parent (opaque origin),
// BEFORE any script. It protects code that is not the kit's (the storefront's own, a theme's, an app's) and document.cookie; it probes each
// property and replaces only one that throws, for that page. Not a second door for kit code: the kit still goes through DOOR.
const PAGE_LEVEL_STAND_IN = 'utils/storage-fallback.ts';
const SKIP = new Set(['node_modules', 'tests', 'scripts', '.git']);

function sources(dir = ''): string[] {
  return readdirSync(join(ROOT, dir)).flatMap((name) => {
    const path = dir ? `${dir}/${name}` : name;
    if (SKIP.has(name)) return [];
    if (statSync(join(ROOT, path)).isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

const withoutComments = (code: string): string => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/.*$/gm, '$1');

describe('safe-storage guard', () => {
  const files = sources();

  it('scans the kit source', () => {
    expect(files.length).toBeGreaterThan(100);
    expect(files).toContain(DOOR);
  });

  it('no kit source but the safe-storage door touches localStorage or sessionStorage', () => {
    const offenders = files
      .filter((path) => path !== DOOR && path !== PAGE_LEVEL_STAND_IN)
      .flatMap((path) =>
        withoutComments(readFileSync(join(ROOT, path), 'utf8'))
          .split('\n')
          .flatMap((line, at) => (/\b(localStorage|sessionStorage)\b/.test(line) ? [`${path}:${at + 1}: ${line.trim()}`] : [])),
      );

    expect(offenders).toEqual([]);
  });
});
