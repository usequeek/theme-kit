'use client';

import { useCallback, useEffect, useMemo, useRef } from 'react';
import { create } from 'zustand';
import type { Product } from '../types/product';
import {
  resolveVariantState,
  seedVariantOptions,
  syncVariantParam,
  useLinkedVariant,
  type VariantSelection,
} from '../hooks/use-variant-selection';

interface VariantSelectionState {
  /** Product `p_id` → the shopper's option choice. Absent until the shopper picks: every reader seeds the same way. */
  selections: Record<number, Record<string, string>>;
  /** Product `p_id` → the product, registered by whoever renders it, so a reader without props (a binding) can resolve it. */
  products: Record<number, Product>;
  select: (productPId: number, options: Record<string, string>) => void;
  register: (product: Product) => void;
}

/**
 * One option choice per product for the whole page. Two pieces of UI showing the same product (a variant picker and a
 * separate add-to-cart button, or a price elsewhere on the page) read and write the same choice, so they cannot
 * disagree. `useVariantSelection` keeps its own state and is unchanged for React themes; this store is what
 * `useSharedVariantSelection` and the Liquid runtime's price/stock bindings use.
 */
export const useVariantSelectionStore = create<VariantSelectionState>()((set) => ({
  selections: {},
  products: {},
  select: (productPId, options) => set((state) => ({ selections: { ...state.selections, [productPId]: options } })),
  register: (product) =>
    set((state) => (state.products[product.p_id] === product ? state : { products: { ...state.products, [product.p_id]: product } })),
}));

/** The current selection for a product: the shopper's choice, else the same seed `useVariantSelection` opens on. */
export function selectedOptionsFor(product: Product, preferredVariantPId?: number): Record<string, string> {
  return useVariantSelectionStore.getState().selections[product.p_id] ?? seedVariantOptions(product, preferredVariantPId);
}

/**
 * `useVariantSelection` with the choice shared by every caller for the same product. Same return shape and rules:
 * seeded from a real variant (or the page link's `?variant=`), `variantSatisfied` gates the add, and only the page's
 * own product rewrites the address bar after the shopper picks.
 */
export function useSharedVariantSelection(product: Product, preferredVariantPId?: number): VariantSelection {
  const link = useLinkedVariant(product);
  const preferred = preferredVariantPId ?? link.variantPId;
  const chosen = useVariantSelectionStore((state) => state.selections[product.p_id]);
  const register = useVariantSelectionStore((state) => state.register);
  const seed = useMemo(() => seedVariantOptions(product, preferred), [product, preferred]);
  const selectedOptions = chosen ?? seed;
  const chosenByShopper = useRef(false);

  useEffect(() => {
    register(product);
  }, [product, register]);

  const selectOption = useCallback(
    (optionName: string, value: string): void => {
      chosenByShopper.current = true;
      const current = useVariantSelectionStore.getState().selections[product.p_id] ?? seed;
      useVariantSelectionStore.getState().select(product.p_id, { ...current, [optionName]: value });
    },
    [product.p_id, seed],
  );

  const derived = useMemo(() => resolveVariantState(product, selectedOptions), [product, selectedOptions]);
  const matchedPId = derived.matchedVariant?.p_id;
  useEffect(() => {
    if (chosenByShopper.current && link.ownsAddressBar) syncVariantParam(matchedPId);
  }, [matchedPId, link.ownsAddressBar]);

  return { selectedOptions, selectOption, ...derived };
}
