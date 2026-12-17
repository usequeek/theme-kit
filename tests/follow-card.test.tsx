// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sdk = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  user: { id: 'u1' } as { id: string } | null,
}));

vi.mock('../sdk/queek-client', () => ({
  getQueekClient: () => ({ get: sdk.get, post: sdk.post }),
  // A store without locked pages (G7): the card acts as the shopper as before.
  canActAsShopper: () => true,
  isLockedPagesMode: () => false,
  lockedActionHref: () => '',
}));
vi.mock('../stores/user-store', () => ({
  useUserStore: (select: (s: { user: unknown }) => unknown) => select({ user: sdk.user }),
}));
vi.mock('../stores/auth-modal-store', () => ({
  useAuthModalStore: (select: (s: { open: () => void }) => unknown) => select({ open: () => {} }),
}));

import { FollowCard } from '../apps/follow-card';
import { StorefrontProvider } from '../provider';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Setting {
  enabled?: boolean;
  display?: string;
  position?: string;
}

function Store({
  follow,
  strings,
  locale,
  children,
}: {
  follow: Setting;
  strings?: Record<string, unknown>;
  locale?: string;
  children: ReactNode;
}) {
  return (
    <StorefrontProvider
      vendor={{ id: 'v1', slug: 'acme', name: 'Acme' } as never}
      config={{ apps: { follow_card: follow }, followers_count: 1200 } as never}
      menus={[]}
      {...(locale ? { locale } : {})}
      {...(strings ? { strings: strings as never } : {})}
    >
      {children}
    </StorefrontProvider>
  );
}

let container: HTMLDivElement;
let root: Root;

async function mount(follow: Setting, nodes: ReactNode, strings?: Record<string, unknown>, locale?: string): Promise<void> {
  await act(async () => {
    root.render(
      <Store follow={follow} {...(strings ? { strings } : {})} {...(locale ? { locale } : {})}>
        {nodes}
      </Store>,
    );
  });
}

const cards = (): NodeListOf<Element> => container.querySelectorAll('.core-follow-card');

beforeEach(() => {
  sdk.user = { id: 'u1' };
  sdk.get.mockReset().mockResolvedValue({ data: { following: false, shared_contact: false, followers_count: 1200 } });
  sdk.post.mockReset().mockResolvedValue({ data: { following: true, shared_contact: false, followers_count: 1201 } });
  window.localStorage.clear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('FollowCard: contact sharing is the shopper\'s own choice', () => {
  it('starts with the share box unticked', async () => {
    await mount({ enabled: true, display: 'floating' }, <FollowCard display="floating" />);

    const box = container.querySelector<HTMLInputElement>('.core-follow-card__checkbox');

    expect(box).not.toBeNull();
    expect(box?.checked).toBe(false);
  });

  it('follows without sharing unless the shopper ticks the box', async () => {
    await mount({ enabled: true, display: 'floating' }, <FollowCard display="floating" />);

    await act(async () => {
      container.querySelector<HTMLButtonElement>('.core-follow-card__btn')?.click();
    });

    expect(sdk.post).toHaveBeenCalledWith('/client/store/follow', { contact_opt_in: false });
  });

  it('sends the contact only after the shopper ticks the box', async () => {
    await mount({ enabled: true, display: 'floating' }, <FollowCard display="floating" />);

    await act(async () => {
      container.querySelector<HTMLInputElement>('.core-follow-card__checkbox')?.click();
    });
    await act(async () => {
      container.querySelector<HTMLButtonElement>('.core-follow-card__btn')?.click();
    });

    expect(sdk.post).toHaveBeenCalledWith('/client/store/follow', { contact_opt_in: true });
  });

  it('never sends the older share_contact key, which the API does not read as consent', async () => {
    await mount({ enabled: true, display: 'floating' }, <FollowCard display="floating" />);

    await act(async () => {
      container.querySelector<HTMLButtonElement>('.core-follow-card__btn')?.click();
    });

    expect(sdk.post.mock.calls[0]?.[1]).not.toHaveProperty('share_contact');
  });

  it('says what is shared and with whom', async () => {
    await mount({ enabled: true, display: 'floating' }, <FollowCard display="floating" />);

    expect(container.querySelector('.core-follow-card__consent')?.textContent).toBe(
      'Optional: share my name, email and phone number with Acme, so they can contact me.',
    );
  });
});

describe('FollowCard: shown once, where the merchant chose', () => {
  it('shows only the floating mount when the setting is floating', async () => {
    await mount(
      { enabled: true, display: 'floating' },
      <>
        <FollowCard display="floating" />
        <FollowCard display="inline" />
      </>,
    );

    expect(cards()).toHaveLength(1);
    expect(cards()[0]?.className).toContain('core-follow-card--floating');
  });

  it('reads the retired block setting as floating', async () => {
    await mount(
      { enabled: true, display: 'block' },
      <>
        <FollowCard display="floating" />
        <FollowCard display="inline" />
      </>,
    );

    expect(cards()).toHaveLength(1);
    expect(cards()[0]?.className).toContain('core-follow-card--floating');
  });

  it('shows only the footer mount when the setting is footer', async () => {
    await mount(
      { enabled: true, display: 'footer' },
      <>
        <FollowCard display="floating" />
        <FollowCard display="inline" />
      </>,
    );

    expect(cards()).toHaveLength(1);
    expect(cards()[0]?.className).toContain('core-follow-card--inline');
  });

  it('falls back to the floating card when the theme has no footer mount', async () => {
    await mount({ enabled: true, display: 'footer' }, <FollowCard display="floating" />);

    expect(cards()).toHaveLength(1);
    expect(cards()[0]?.className).toContain('core-follow-card--floating');
  });

  it('shows nothing when the app is off', async () => {
    await mount(
      { enabled: false, display: 'footer' },
      <>
        <FollowCard display="floating" />
        <FollowCard display="inline" />
      </>,
    );

    expect(cards()).toHaveLength(0);
  });

  it('checks the follow status once, not once per mount', async () => {
    await mount(
      { enabled: true, display: 'floating' },
      <>
        <FollowCard display="floating" />
        <FollowCard display="inline" />
      </>,
    );

    expect(sdk.get).toHaveBeenCalledTimes(1);
  });
});

describe('FollowCard: a shopper who follows can unfollow', () => {
  beforeEach(() => {
    sdk.get.mockResolvedValue({ data: { following: true, shared_contact: false, followers_count: 1200 } });
    sdk.post.mockResolvedValue({ data: { following: false, followers_count: 1199 } });
  });

  it('shows a compact Following state with Unfollow instead of hiding', async () => {
    await mount({ enabled: true, display: 'floating' }, <FollowCard display="floating" />);

    expect(cards()).toHaveLength(1);
    expect(cards()[0]?.className).toContain('core-follow-card--compact');
    expect(container.querySelector('.core-follow-card__state')?.textContent).toBe('Following');
    expect(container.querySelector('.core-follow-card__unfollow')?.textContent).toBe('Unfollow');
    expect(container.querySelector('.core-follow-card__checkbox')).toBeNull();
  });

  it('unfollows through the follow endpoint and offers the prompt again, box unticked', async () => {
    await mount({ enabled: true, display: 'floating' }, <FollowCard display="floating" />);

    await act(async () => {
      container.querySelector<HTMLButtonElement>('.core-follow-card__unfollow')?.click();
    });

    expect(sdk.post).toHaveBeenCalledWith('/client/store/follow?_method=DELETE', {});
    expect(container.querySelector('.core-follow-card__unfollow')).toBeNull();
    expect(container.querySelector<HTMLInputElement>('.core-follow-card__checkbox')?.checked).toBe(false);
  });

  it('keeps the Following state even after the prompt was dismissed', async () => {
    window.localStorage.setItem('queek_follow_card_dismissed', JSON.stringify(['v1']));
    await mount({ enabled: true, display: 'floating' }, <FollowCard display="floating" />);

    expect(container.querySelector('.core-follow-card__unfollow')).not.toBeNull();
  });

  it('shows the Following state once, in the footer, when that is where the merchant put the card', async () => {
    await mount(
      { enabled: true, display: 'footer' },
      <>
        <FollowCard display="floating" />
        <FollowCard display="inline" />
      </>,
    );

    expect(container.querySelectorAll('.core-follow-card__unfollow')).toHaveLength(1);
    expect(cards()[0]?.className).toContain('core-follow-card--inline');
  });

  it('says Following and Unfollow in the shopper\'s language', async () => {
    await mount({ enabled: true, display: 'floating' }, <FollowCard display="floating" />, {
      follow: { following: 'Abonné', unfollow: 'Se désabonner', leaving: 'Désabonnement…' },
    });

    expect(container.textContent).toContain('Abonné');
    expect(container.textContent).toContain('Se désabonner');
  });
});

describe('FollowCard: every word is a theme string', () => {
  it('reads the words from the dictionary the host supplies, with CLDR plurals', async () => {
    const fr = {
      follow: {
        aria: 'Suivre cette boutique',
        dismiss: 'Ne plus afficher',
        title: 'Suivre {name}',
        thisstore: 'cette boutique',
        tagline: 'Soyez informé des nouveautés.',
        count: { one: '{n} abonné', other: '{n} abonnés' },
        share: 'Facultatif : partager mon nom avec {name}.',
        action: 'Suivre',
        busy: 'Abonnement…',
      },
    };
    await mount({ enabled: true, display: 'floating' }, <FollowCard display="floating" />, fr);

    const text = container.textContent ?? '';

    expect(text).toContain('Suivre Acme');
    expect(text).toContain('Soyez informé des nouveautés.');
    expect(text).toContain('abonnés');
    expect(text).toContain('Facultatif : partager mon nom avec Acme.');
    expect(container.querySelector('.core-follow-card')?.getAttribute('aria-label')).toBe('Suivre cette boutique');
    expect(container.querySelector('.core-follow-card__dismiss')?.getAttribute('aria-label')).toBe('Ne plus afficher');
  });

  it('formats the follower count in the shopper\'s locale', async () => {
    await mount({ enabled: true, display: 'floating' }, <FollowCard display="floating" />, undefined, 'fr');

    const count = container.querySelector('.core-follow-card__count')?.textContent ?? '';

    expect(count).toContain('1');
    expect(count).not.toContain('1,200');
    expect(count).toMatch(/1[\u202f\u00a0 ]200/);
  });

  it('keeps no English literal in the component', async () => {
    const { readFileSync } = await import('node:fs');
    const source = readFileSync(`${process.cwd()}/apps/follow-card.tsx`, 'utf8');

    expect(source).not.toMatch(/Follow this store|Don't show again|exclusive offers|Share my contact|Following\.\.\./);
  });
});

describe('FollowCard: the floating card never sits on the page footer', () => {
  type IoCallback = (entries: Array<{ target: Element; isIntersecting: boolean }>) => void;
  interface Watcher {
    callback: IoCallback;
    targets: Element[];
    disconnected: boolean;
  }
  const watchers: Watcher[] = [];
  const live = (): Watcher[] => watchers.filter((watcher) => !watcher.disconnected);
  const watched = (): Element[] => live().flatMap((watcher) => watcher.targets);

  beforeEach(() => {
    watchers.length = 0;
    // jsdom lays nothing out: a page 2000px tall in a 768px window scrolls.
    Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: 2000 });
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        private readonly watcher: Watcher;
        constructor(callback: IoCallback) {
          this.watcher = { callback, targets: [], disconnected: false };
          watchers.push(this.watcher);
        }
        observe(node: Element): void {
          this.watcher.targets.push(node);
        }
        disconnect(): void {
          this.watcher.disconnected = true;
        }
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete (document.documentElement as { scrollHeight?: number }).scrollHeight;
    document.body.querySelectorAll('[data-test-footer]').forEach((node) => node.remove());
  });

  function addFooter(parent: Element = document.body): HTMLElement {
    const footer = document.createElement('footer');
    footer.setAttribute('data-test-footer', '');
    parent.appendChild(footer);
    return footer;
  }

  /** The observer reports one footer, as the browser does. */
  async function footerIs(footer: Element, isIntersecting: boolean): Promise<void> {
    await act(async () => {
      live()
        .filter((watcher) => watcher.targets.includes(footer))
        .forEach((watcher) => watcher.callback([{ target: footer, isIntersecting }]));
    });
  }

  /** Lets the hook's next-frame DOM re-read run. */
  async function nextFrame(): Promise<void> {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
    });
  }

  const tucked = (): boolean => cards()[0]?.className.includes('core-follow-card--tucked') ?? false;

  it('tucks the floating card while the footer is on screen and brings it back after', async () => {
    const footer = addFooter();
    await mount({ enabled: true, display: 'floating' }, <FollowCard display="floating" />);

    expect(watched()).toContain(footer);
    expect(tucked()).toBe(false);

    await footerIs(footer, true);
    expect(tucked()).toBe(true);

    await footerIs(footer, false);
    expect(tucked()).toBe(false);
  });

  it('tucks the compact Following chip too', async () => {
    sdk.get.mockResolvedValue({ data: { following: true, shared_contact: false, followers_count: 1200 } });
    const footer = addFooter();
    await mount({ enabled: true, display: 'floating' }, <FollowCard display="floating" />);

    await footerIs(footer, true);

    expect(cards()[0]?.className).toContain('core-follow-card--compact');
    expect(tucked()).toBe(true);
  });

  it('watches the page footer and ignores a footer that belongs to a content block', async () => {
    const article = document.createElement('article');
    article.setAttribute('data-test-footer', '');
    document.body.appendChild(article);
    const inner = addFooter(article);
    const page = addFooter();
    await mount({ enabled: true, display: 'floating' }, <FollowCard display="floating" />);

    expect(watchers.length).toBeGreaterThan(0);
    expect(watched()).toContain(page);
    expect(watched()).not.toContain(inner);
  });

  it('stays tucked while any one of two footers is on screen', async () => {
    const first = addFooter();
    const second = addFooter();
    await mount({ enabled: true, display: 'floating' }, <FollowCard display="floating" />);

    await footerIs(first, true);
    await footerIs(second, true);
    await footerIs(first, false);
    expect(tucked()).toBe(true);

    await footerIs(second, false);
    expect(tucked()).toBe(false);
  });

  it('creates no observer and never hides the card when the page has no footer', async () => {
    await mount({ enabled: true, display: 'floating' }, <FollowCard display="floating" />);

    expect(watchers).toHaveLength(0);
    expect(cards()).toHaveLength(1);
    expect(tucked()).toBe(false);
  });

  it('never hides the card on a page that cannot scroll', async () => {
    Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: 0 });
    const footer = addFooter();
    await mount({ enabled: true, display: 'floating' }, <FollowCard display="floating" />);

    await footerIs(footer, true);

    expect(tucked()).toBe(false);
  });

  it('picks up a footer that mounts after the card', async () => {
    await mount({ enabled: true, display: 'floating' }, <FollowCard display="floating" />);
    expect(watchers).toHaveLength(0);

    const late = addFooter();
    await nextFrame();
    expect(watched()).toContain(late);

    await footerIs(late, true);
    expect(tucked()).toBe(true);
  });

  it('watches the new footer when the footer is replaced', async () => {
    const old = addFooter();
    await mount({ enabled: true, display: 'floating' }, <FollowCard display="floating" />);
    await footerIs(old, true);
    expect(tucked()).toBe(true);

    old.remove();
    const next = addFooter();
    await nextFrame();

    expect(watched()).toContain(next);
    expect(watched()).not.toContain(old);

    await footerIs(next, false);
    expect(tucked()).toBe(false);
  });

  it('keeps the dismiss working while the footer is out of view', async () => {
    await mount({ enabled: true, display: 'floating' }, <FollowCard display="floating" />);

    await act(async () => {
      container.querySelector<HTMLButtonElement>('.core-follow-card__dismiss')?.click();
    });

    expect(cards()).toHaveLength(0);
    expect(window.localStorage.getItem('queek_follow_card_dismissed')).toBe(JSON.stringify(['v1']));
  });

  it('never tucks the inline card: it is in the footer by design', async () => {
    const footer = addFooter();
    await mount({ enabled: true, display: 'footer' }, <FollowCard display="inline" />);

    await footerIs(footer, true);

    expect(cards()[0]?.className).toContain('core-follow-card--inline');
    expect(tucked()).toBe(false);
  });

  it('stops watching the footer when the card goes away', async () => {
    addFooter();
    await mount({ enabled: true, display: 'floating' }, <FollowCard display="floating" />);
    expect(live().length).toBeGreaterThan(0);

    await act(async () => {
      root.render(<Store follow={{ enabled: false }}><FollowCard display="floating" /></Store>);
    });

    expect(watchers.length).toBeGreaterThan(0);
    expect(live()).toHaveLength(0);
  });
});
