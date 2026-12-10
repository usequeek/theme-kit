/**
 * Browser storage in a frame that has none. A page framed under a sandboxed parent (`sandbox` without `allow-same-origin`, or a
 * `srcdoc` inside one) inherits the sandbox, so its origin is opaque: merely reading `window.localStorage`, `window.sessionStorage` or
 * `document.cookie` throws a `SecurityError`, and the code that reads a cart token or a consent record during render takes the whole
 * page down. The store canvas draws stores inside exactly such frames, so the host runs this FIRST, from an inline script.
 *
 * It changes nothing where storage works: each property is probed, and only one that throws is replaced, for this page, by an
 * in-memory stand-in (nothing persists, nothing is shared with another tab).
 */

/**
 * Self-contained on purpose (no outer references, no syntax a build would turn into helper calls): its source text is what the host
 * writes into the page, so it must run as it stands.
 */
export function installStorageFallback(win: Window, doc: Document): void {
  function memoryStorage(): Storage {
    let data: Record<string, string> = {};
    return {
      get length(): number {
        return Object.keys(data).length;
      },
      key: (index: number): string | null => Object.keys(data)[index] ?? null,
      getItem: (key: string): string | null => (Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null),
      setItem: (key: string, value: string): void => {
        data[String(key)] = String(value);
      },
      removeItem: (key: string): void => {
        delete data[key];
      },
      clear: (): void => {
        data = {};
      },
    } as Storage;
  }

  (['localStorage', 'sessionStorage'] as const).forEach((name) => {
    try {
      void win[name];
    } catch {
      try {
        Object.defineProperty(win, name, { configurable: true, value: memoryStorage() });
      } catch {
        /* a window that will not take it stays as it was */
      }
    }
  });

  try {
    void doc.cookie;
  } catch {
    const jar: Record<string, string> = {};
    try {
      Object.defineProperty(doc, 'cookie', {
        configurable: true,
        get: (): string => Object.keys(jar).map((name) => `${name}=${jar[name]}`).join('; '),
        set: (line: string): void => {
          const text = String(line);
          const pair = text.split(';')[0];
          const at = pair.indexOf('=');
          const name = (at < 0 ? '' : pair.slice(0, at)).trim();
          if (!name) return;
          // A cookie written already expired is a deletion.
          const gone = /max-age\s*=\s*(0|-)/i.test(text) || /expires\s*=[^;]*\b(19\d\d|200\d)\b/i.test(text);
          if (gone) delete jar[name];
          else jar[name] = pair.slice(at + 1).trim();
        },
      });
    } catch {
      /* a document that will not take it stays as it was */
    }
  }
}

/** The inline script a host puts at the top of the page: it runs `installStorageFallback` on the page's own window and document. */
export function storageFallbackScript(): string {
  return `(${installStorageFallback.toString()})(window,document);`;
}
