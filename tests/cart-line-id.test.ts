import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeItemId as fromUtil } from '../utils/cart-line-id';
import { makeItemId as fromStore } from '../stores/cart-store';

/** `makeItemId` lives in a non-client module (server code computes the same line id the browser holds). */
describe('cart line id', () => {
  it('the store re-exports the util: one function, same ids', () => {
    expect(fromStore).toBe(fromUtil);
    const addon = { addon_id: 'a', item_id: 'x', name: 'X', price: 1 };
    expect(fromUtil('p', [])).toBe('p');
    expect(fromUtil('p', [addon], 'v')).toBe('p::v-x');
    expect(fromUtil('p', [], null, { 'app.x.note': 'hi' })).toMatch(/^p~p-[0-9a-f]{12}$/);
  });

  it('the util is not a client module', () => {
    expect(readFileSync(join(__dirname, '../utils/cart-line-id.ts'), 'utf8')).not.toMatch(/['"]use client['"]/);
  });
});
