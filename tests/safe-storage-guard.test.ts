import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// GUARDRAIL: a browser that blocks site storage THROWS on a bare read of `window.localStorage` (SecurityError), which crashed whole
// storefront pages. So the kit reaches `localStorage` / `sessionStorage` through ONE door: utils/safe-storage.ts (`localStore` /
// `sessionStore`), which never throws and keeps a stable in-memory value when the browser's storage is unreachable.

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DOOR = 'utils/safe-storage.ts';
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
      .filter((path) => path !== DOOR)
      .flatMap((path) =>
        withoutComments(readFileSync(join(ROOT, path), 'utf8'))
          .split('\n')
          .flatMap((line, at) => (/\b(localStorage|sessionStorage)\b/.test(line) ? [`${path}:${at + 1}: ${line.trim()}`] : [])),
      );

    expect(offenders).toEqual([]);
  });
});
