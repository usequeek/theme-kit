'use client';

import { useStore, type UseBoundStore } from 'zustand';
import type { StoreApi } from 'zustand/vanilla';

type ReadonlyStoreApi<T> = Pick<StoreApi<T>, 'getState' | 'getInitialState' | 'subscribe'>;

/**
 * The React hook over a vanilla store, built exactly as zustand's `create` builds it (`createStore`, then this): the hook
 * and the store are one store, with the same `getState`/`setState`/`subscribe`/`persist`. The cart, checkout, toast, line
 * text, user and sign-in modal stores are made this way, so code without React reads the store itself.
 */
export function bindStore<S extends ReadonlyStoreApi<unknown>>(api: S): UseBoundStore<S> {
  const useBoundStore = ((selector?: (state: unknown) => unknown) => useStore(api, selector as (state: unknown) => unknown)) as UseBoundStore<S>;

  return Object.assign(useBoundStore, api);
}
