/**
 * A relative path on this host, or `/`: the ONE validator for every `return_to` and `next` a store follows (the store's server
 * and the kit share it). Parsed as a URL against a placeholder origin, so every spelling a browser would resolve elsewhere is
 * refused (`//evil`, `/\\evil`, schemes), and so is any path that RESOLVES to a protocol-relative one (`/.//evil.com`,
 * `/%2e%2e//evil.com`, `/%2f%2fevil.com`): a later redirect echoing it would leave the host. Control characters (tab, newline,
 * …) are refused before parsing, because the parser strips them (`/\t/evil.example` would become `//evil.example`). Returns the
 * normalised path and query. Safe on the server, in a proxy and in the browser.
 */
export function safeRelativePath(value: string | null | undefined): string {
  if (typeof value !== 'string' || value === '' || value.length > 2048) return '/';
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '/';
  if (/[\u0000-\u001f\u007f]/.test(value)) return '/';

  let url: URL;
  try {
    url = new URL(value, 'https://placeholder.invalid');
  } catch {
    return '/';
  }
  if (url.origin !== 'https://placeholder.invalid' || url.pathname.startsWith('//') || /^\/(?:%2f|%5c)/i.test(url.pathname)) return '/';

  return `${url.pathname}${url.search}`;
}
