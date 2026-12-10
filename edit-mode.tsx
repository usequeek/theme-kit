'use client';

import type { JSX } from 'react';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { isCanvasUrl } from './canvas-mode';

const QK_EDIT_FLAG = 'edit';

/**
 * True when the page was opened by the merchant editor (`?edit=1`). Read once
 * on mount. Cheap enough to ship to every visitor: one query-string parse.
 */
export function useEditMode(): boolean {
  const [isEdit, setIsEdit] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setIsEdit(new URLSearchParams(window.location.search).get(QK_EDIT_FLAG) === '1');
  }, []);

  return isEdit;
}

const noSubscription = (): (() => void) => () => undefined;

/**
 * True when the store canvas is photographing this page (`?edit=1&canvas=1`): nothing may float over it (pop-ups, the cookie
 * banner, app embeds), so each of those gates asks this. False on the server and while hydrating, then the URL's answer.
 */
export function useCanvasMode(): boolean {
  return useSyncExternalStore(noSubscription, () => isCanvasUrl(), () => false);
}

// The heavy edit-mode chunk (postMessage bridge, scroll-into-view, link
// suppression, router.refresh) is split into edit-mode-active.tsx and only
// loaded for users with `?edit=1`. Public visitors never download it.
const ActiveBlock = dynamic(
  () => import('./edit-mode-active').then((m) => m.ActiveBlock),
  { ssr: false, loading: () => null },
);

const ActiveBridge = dynamic(
  () => import('./edit-mode-active').then((m) => m.ActiveBridge),
  { ssr: false, loading: () => null },
);

const ActiveRegion = dynamic(
  () => import('./edit-mode-active').then((m) => m.ActiveRegion),
  { ssr: false, loading: () => null },
);

export function EditableBlock({
  index,
  type,
  variant,
  enabled,
  children,
}: {
  index: number;
  type: string;
  variant?: string;
  enabled: boolean;
  children: ReactNode;
}): JSX.Element {
  if (!enabled) return <>{children}</>;
  return (
    <ActiveBlock index={index} type={type} variant={variant}>
      {children}
    </ActiveBlock>
  );
}

// Static-region click-to-edit (header / footer). Self-gates on `?edit=1` like
// EditModeBridge, so public visitors render children untouched and never load
// the active chunk.
export function EditableRegion({
  region,
  children,
}: {
  region: string;
  children: ReactNode;
}): JSX.Element {
  const isEdit = useEditMode();
  if (!isEdit) return <>{children}</>;
  return <ActiveRegion region={region}>{children}</ActiveRegion>;
}

/**
 * `editorOrigins`: the pages allowed to ask this frame for pictures and text (`page:*` messages), supplied by the storefront (the
 * merchant dashboard's origin). Local dev servers are allowed too, outside production. Leave it out and the frame answers no one.
 */
export function EditModeBridge({ editorOrigins }: { editorOrigins?: readonly string[] } = {}): JSX.Element | null {
  const isEdit = useEditMode();
  if (!isEdit) return null;
  return <ActiveBridge editorOrigins={editorOrigins} />;
}
