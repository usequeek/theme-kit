import type { JSX } from 'react';
import { Fragment } from 'react';
import { Link } from '../navigation';

/**
 * Strip markdown syntax to plain text. Use for previews / single-line contexts
 * (cards, modals, meta descriptions) where formatting must not appear.
 */
export function stripMarkdown(text: string): string {
  return text
    .replace(/!\[[^\]]*\]\([^)]+\)/g, '') // images
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1') // links → label
    .replace(/(\*\*|__)(.*?)\1/g, '$2') // bold
    .replace(/(\*|_)(.*?)\1/g, '$2') // italic
    .replace(/`([^`]+)`/g, '$1') // inline code
    .replace(/^#{1,6}\s+/gm, '') // headings
    .replace(/^\s*[-*+]\s+/gm, '') // unordered list markers
    .replace(/^\s*\d+\.\s+/gm, '') // ordered list markers
    .replace(/^\s*>\s?/gm, '') // blockquote markers
    .replace(/\n{2,}/g, ' ')
    .replace(/\n/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

// Matches ![alt](url) image, **bold**, __bold__, *italic*, _italic_, `code`, [label](url).
// Image before link (image is a superset starting with `!`); bold before italic.
const INLINE_RE = /(!\[[^\]]*\]\([^)]+\)|\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*|_[^_]+_|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;

// A root-relative internal link ("/about") is correct as-is on a real vendor's
// own domain (where the storefront IS the domain root), but the exact same
// content also renders inside `/preview/[theme]/*`, where the theme's own
// pages live under a `/preview/<slug>` prefix — without this, every internal
// link written into admin-editable markdown (footer columns, taglines, page
// content) 404s in preview. Only touches root-relative paths; external URLs,
// hash anchors, and empty basePath (the real-vendor case) pass through
// untouched.
function withBasePath(href: string, basePath?: string): string {
  if (!basePath || !href.startsWith('/') || href.startsWith('//')) return href;
  return `${basePath}${href}`;
}

// Root-relative ("/about"), not protocol-relative ("//host"): the only hrefs
// the router can move to without a full page load. Everything else (http(s),
// mailto:, tel:, #anchors, bare relative paths) stays a plain anchor.
function isInternalHref(href: string): boolean {
  return href.startsWith('/') && !href.startsWith('//');
}

/**
 * The one grammar. Both emitters below walk this tree, so the React output (themes) and the HTML string output
 * (the Liquid payload's markdown memo) can never parse the same text two ways.
 */
export type MarkdownInline =
  | { kind: 'text'; text: string }
  | { kind: 'strong' | 'em' | 'code'; text: string }
  | { kind: 'image'; alt: string; src: string }
  | { kind: 'link'; label: string; href: string };

export type MarkdownBlock =
  | { kind: 'heading'; level: 1 | 2 | 3; inline: MarkdownInline[] }
  | { kind: 'hr' }
  | { kind: 'table'; head: MarkdownInline[][]; rows: MarkdownInline[][][] }
  | { kind: 'ul' | 'ol'; items: MarkdownInline[][] }
  | { kind: 'blockquote' | 'paragraph'; lines: MarkdownInline[][] };

/** A parsed block keeps the key the React emitter has always used, so its output stays byte-identical. */
export type KeyedMarkdownBlock = MarkdownBlock & { key: string };

function parseInlineNodes(text: string): MarkdownInline[] {
  return text.split(INLINE_RE).filter(Boolean).map((part): MarkdownInline => {
    if ((part.startsWith('**') && part.endsWith('**')) || (part.startsWith('__') && part.endsWith('__'))) {
      return { kind: 'strong', text: part.slice(2, -2) };
    }
    if ((part.startsWith('*') && part.endsWith('*')) || (part.startsWith('_') && part.endsWith('_'))) {
      return { kind: 'em', text: part.slice(1, -1) };
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return { kind: 'code', text: part.slice(1, -1) };
    }
    const imageMatch = part.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    if (imageMatch) {
      return { kind: 'image', alt: imageMatch[1], src: imageMatch[2] };
    }
    const linkMatch = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (linkMatch) {
      return { kind: 'link', label: linkMatch[1], href: linkMatch[2] };
    }
    return { kind: 'text', text: part };
  });
}

// Split a GFM table row into trimmed cells, tolerating optional leading/trailing pipes.
function tableCells(row: string): string[] {
  return row.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map((c) => c.trim());
}

/**
 * A GFM-style table block, or null if it isn't one. Shape:
 *   | Head A | Head B |
 *   | --- | --- |
 *   | a1 | b1 |
 */
function parseTable(block: string): MarkdownBlock | null {
  const rows = block.split('\n').map((l) => l.trim()).filter(Boolean);
  if (rows.length < 2 || !rows[0].includes('|')) return null;
  // Second line must be the separator: only |, -, :, and spaces, with at least one dash.
  if (!/^\|?[\s:|-]+\|?$/.test(rows[1]) || !rows[1].includes('-')) return null;

  return {
    kind: 'table',
    head: tableCells(rows[0]).map(parseInlineNodes),
    rows: rows.slice(2).map((row) => tableCells(row).map(parseInlineNodes)),
  };
}

// A heading only ever occupies its own first line — `block.match` here is
// deliberately anchored to the start of the block (not per-line via `m`), so
// a block is a heading only when IT, not some later line, opens with 1-3 `#`.
// Anything after that first line (list, paragraph, even another heading) is
// real content of its own, not part of the heading text — see parseBlock.
const HEADING_RE = /^(#{1,3})[ \t]+([^\n]*)(?:\n([\s\S]*))?$/;

/**
 * One blank-line-delimited block into its node(s) — usually one, but a heading with no blank line before whatever
 * follows it yields two: the heading (its first line only) plus that remainder re-processed through this same
 * function. Without the split, "### Heading\n- item\n- item" (no blank line — the shape a merchant's pasted copy
 * actually produces) read as ONE heading whose text was the literal list.
 */
function parseBlock(block: string, key: string): KeyedMarkdownBlock[] {
  const headingMatch = block.match(HEADING_RE);
  if (headingMatch) {
    const [, hashes, headingText, rest] = headingMatch;
    const heading: KeyedMarkdownBlock = {
      kind: 'heading',
      level: Math.min(hashes.length, 3) as 1 | 2 | 3,
      inline: parseInlineNodes(headingText),
      key: `${key}-h`,
    };
    if (!rest || !rest.trim()) return [heading];
    return [heading, ...parseBlock(rest.trim(), `${key}-r`)];
  }

  return [{ ...parseNonHeadingBlock(block), key }];
}

function parseNonHeadingBlock(block: string): MarkdownBlock {
  // Horizontal rule — a line of only ---, *** or ___ (3+).
  if (/^(-{3,}|\*{3,}|_{3,})$/.test(block)) return { kind: 'hr' };

  // GFM table — a header row, a |---|---| separator, then body rows. Without
  // this the pipes render as literal text (the "markdown not rendered" case).
  const table = parseTable(block);
  if (table) return table;

  // Unordered list — every non-empty line starts with -, * or +
  const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length > 0 && lines.every((l) => /^[-*+]\s+/.test(l))) {
    return { kind: 'ul', items: lines.map((line) => parseInlineNodes(line.replace(/^[-*+]\s+/, ''))) };
  }

  // Ordered list — every non-empty line starts with "N. "
  if (lines.length > 0 && lines.every((l) => /^\d+\.\s+/.test(l))) {
    return { kind: 'ol', items: lines.map((line) => parseInlineNodes(line.replace(/^\d+\.\s+/, ''))) };
  }

  // Blockquote — every non-empty line starts with ">"
  if (lines.length > 0 && lines.every((l) => /^>\s?/.test(l))) {
    const inner = lines.map((l) => l.replace(/^>\s?/, '')).join('\n');
    return { kind: 'blockquote', lines: inner.split('\n').map(parseInlineNodes) };
  }

  // A paragraph keeps its single line breaks (each becomes a <br>).
  return { kind: 'paragraph', lines: block.split('\n').map(parseInlineNodes) };
}

/** Parse markdown into blocks — the grammar both emitters share. */
export function parseMarkdown(markdown: string): KeyedMarkdownBlock[] {
  if (!markdown || !markdown.trim()) return [];

  return markdown
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .flatMap((block, index) => parseBlock(block, String(index)));
}

// ── React emitter ─────────────────────────────────────────────────────────────

function inlineToReact(nodes: MarkdownInline[], keyPrefix: string, basePath?: string): React.ReactNode[] {
  return nodes.map((node, index) => {
    const key = `${keyPrefix}-${index}`;
    switch (node.kind) {
      case 'strong':
        return <strong key={key}>{node.text}</strong>;
      case 'em':
        return <em key={key}>{node.text}</em>;
      case 'code':
        return <code key={key}>{node.text}</code>;
      case 'image':
        // eslint-disable-next-line @next/next/no-img-element
        return (
          <img
            key={key}
            src={node.src}
            alt={node.alt}
            loading="lazy"
            style={{ maxWidth: '100%', height: 'auto', display: 'block' }}
          />
        );
      case 'link': {
        const resolved = withBasePath(node.href, basePath);
        if (isInternalHref(node.href)) {
          return <Link key={key} href={resolved}>{node.label}</Link>;
        }
        const isExternal = node.href.startsWith('http://') || node.href.startsWith('https://');
        return (
          <a key={key} href={resolved} {...(isExternal ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
            {node.label}
          </a>
        );
      }
      default:
        return <Fragment key={key}>{node.text}</Fragment>;
    }
  });
}

// The lines of a paragraph block, single line breaks kept as <br>.
function linesToReact(lines: MarkdownInline[][], keyPrefix: string, basePath?: string): React.ReactNode[] {
  return lines.flatMap((line, i) => {
    const content = inlineToReact(line, `${keyPrefix}-l${i}`, basePath);
    return i < lines.length - 1 ? [...content, <br key={`${keyPrefix}-br${i}`} />] : content;
  });
}

function blockToReact(block: KeyedMarkdownBlock, basePath?: string): JSX.Element {
  const { key } = block;
  switch (block.kind) {
    case 'heading': {
      const inline = inlineToReact(block.inline, key, basePath);
      return block.level === 1 ? <h1 key={key}>{inline}</h1> : block.level === 2 ? <h2 key={key}>{inline}</h2> : <h3 key={key}>{inline}</h3>;
    }
    case 'hr':
      return <hr key={key} />;
    case 'table':
      return (
        <table key={key}>
          <thead>
            <tr>
              {block.head.map((h, i) => (
                <th key={i}>{inlineToReact(h, `${key}-h${i}`, basePath)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {block.rows.map((cells, r) => (
              <tr key={r}>
                {cells.map((c, i) => (
                  <td key={i}>{inlineToReact(c, `${key}-r${r}-${i}`, basePath)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    case 'ul':
    case 'ol': {
      const items = block.items.map((item, i) => <li key={i}>{inlineToReact(item, `${key}-${i}`, basePath)}</li>);
      return block.kind === 'ul' ? <ul key={key}>{items}</ul> : <ol key={key}>{items}</ol>;
    }
    case 'blockquote':
      return <blockquote key={key}>{linesToReact(block.lines, key, basePath)}</blockquote>;
    default:
      return <p key={key}>{linesToReact(block.lines, key, basePath)}</p>;
  }
}

/**
 * Convert a markdown string to React elements. Supports headings, bold, italic,
 * inline code, links, ordered/unordered lists, blockquotes, tables, horizontal
 * rules, and line breaks. Returns block-level elements — render inside a wrapper.
 *
 * `basePath` prefixes root-relative links (`/about`) so the same admin-authored
 * content works both on a real vendor's own domain (basePath '') and inside
 * `/preview/[theme]/*` (basePath `/preview/<slug>`) — see `withBasePath` above.
 * Optional and additive; omit it and behavior is unchanged.
 */
export function renderMarkdown(markdown: string, basePath?: string): JSX.Element[] {
  return parseMarkdown(markdown).map((block) => blockToReact(block, basePath));
}

// ── HTML emitter (server strings: the Liquid payload's markdown memo) ─────────

const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#x27;' };

/** Escapes text exactly as React's server renderer does, so both emitters print the same characters. */
function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char]);
}

/**
 * Only these schemes may reach an `href`/`src` the HTML emitter writes: React refuses `javascript:` URLs on its own,
 * a string emitter has to. Anything else renders the link's label as text, or drops the image.
 */
const SAFE_URL = /^(?:https?:|mailto:|tel:|\/|#|\.{0,2}\/|[^:/?#]*(?:[/?#]|$))/i;

function safeUrl(url: string): string | null {
  // Strip what browsers ignore before the scheme (controls, whitespace) so `java\tscript:` cannot slip through.
  const cleaned = url.replace(/[\u0000- \u007f-\u009f]/g, '');
  return SAFE_URL.test(cleaned) ? url : null;
}

function inlineToHtml(nodes: MarkdownInline[], basePath?: string, editor = false): string {
  return nodes.map((node) => {
    switch (node.kind) {
      case 'strong':
      case 'em':
      case 'code':
        return `<${node.kind}>${escapeHtml(node.text)}</${node.kind}>`;
      case 'image': {
        const src = safeUrl(node.src);
        if (src === null) return editor ? '<span data-qk-refused="image"></span>' : '';
        return `<img src="${escapeHtml(src)}" alt="${escapeHtml(node.alt)}" loading="lazy" style="max-width:100%;height:auto;display:block"/>`;
      }
      case 'link': {
        const href = safeUrl(node.href);
        if (href === null) return editor ? `<span data-qk-refused="link">${escapeHtml(node.label)}</span>` : escapeHtml(node.label);
        const resolved = escapeHtml(withBasePath(href, basePath));
        const isExternal = href.startsWith('http://') || href.startsWith('https://');
        return `<a href="${resolved}"${isExternal ? ' target="_blank" rel="noopener noreferrer"' : ''}>${escapeHtml(node.label)}</a>`;
      }
      default:
        return escapeHtml(node.text);
    }
  }).join('');
}

function linesToHtml(lines: MarkdownInline[][], basePath?: string, editor = false): string {
  return lines.map((line) => inlineToHtml(line, basePath, editor)).join('<br/>');
}

function blockToHtml(block: MarkdownBlock, basePath?: string, editor = false): string {
  switch (block.kind) {
    case 'heading':
      return `<h${block.level}>${inlineToHtml(block.inline, basePath, editor)}</h${block.level}>`;
    case 'hr':
      return '<hr/>';
    case 'table':
      return `<table><thead><tr>${block.head.map((h) => `<th>${inlineToHtml(h, basePath, editor)}</th>`).join('')}</tr></thead>`
        + `<tbody>${block.rows.map((cells) => `<tr>${cells.map((c) => `<td>${inlineToHtml(c, basePath, editor)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    case 'ul':
    case 'ol':
      return `<${block.kind}>${block.items.map((item) => `<li>${inlineToHtml(item, basePath, editor)}</li>`).join('')}</${block.kind}>`;
    case 'blockquote':
      return `<blockquote>${linesToHtml(block.lines, basePath, editor)}</blockquote>`;
    default:
      return `<p>${linesToHtml(block.lines, basePath, editor)}</p>`;
  }
}

/**
 * The same markdown as an HTML string, for server-side renderers that cannot run React (the Liquid payload builder
 * pre-renders every markdown setting with it). Same grammar as `renderMarkdown`; internal links are plain anchors
 * (the page's runtime moves them client-side), and `href`/`src` keep only http(s), mailto, tel and relative URLs.
 * `editor: true` (the verified edit render only) marks what that refuses (`<span data-qk-refused="link|image">`) so the canvas can
 * tell the field cannot be written back whole; without it the output is what shoppers get, byte for byte.
 */
export function renderMarkdownHtml(markdown: string, basePath?: string, opts?: { editor?: boolean }): string {
  const editor = opts?.editor === true;
  return parseMarkdown(markdown).map((block) => blockToHtml(block, basePath, editor)).join('');
}

// ── DOM → markdown (the inverse of the HTML emitter, for editing rendered markdown in place) ──────────────────

const INLINE_ALIASES: Record<string, 'strong' | 'em' | 'code'> = { STRONG: 'strong', B: 'strong', EM: 'em', I: 'em', CODE: 'code' };
const DOM_TEXT = 3;
const DOM_ELEMENT = 1;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

/** Browsers type with `&nbsp;`, wrap in `span`/`font`, and collapse whitespace as HTML does; the grammar has none of that. */
function domText(raw: string): string | null {
  // A raw line break inside a text node cannot be told from a hard break once collapsed: not written back.
  if (/\S[^\S\n]*\n|\n[^\S\n]*\S/.test(raw)) return null;
  return raw.replace(CONTROL_CHARS, '').replace(/\s+/g, ' ');
}

function inlineElement(el: Element): MarkdownInline | null {
  const tag: 'strong' | 'em' | 'code' | 'link' | undefined = el.tagName === 'A' ? 'link' : INLINE_ALIASES[el.tagName];
  // The grammar has no nesting (bold inside a link, a link inside bold): that cannot be written back.
  if (!tag || el.children.length > 0) return null;
  const text = domText(el.textContent ?? '');
  if (text === null || text === '') return null;
  if (tag !== 'link') return { kind: tag, text };
  const href = el.getAttribute('href');
  return href ? { kind: 'link', label: text, href } : null;
}

function trimLine(line: MarkdownInline[]): MarkdownInline[] {
  const out = line.map((node) => ({ ...node }));
  const first = out[0];
  const last = out[out.length - 1];
  if (first?.kind === 'text') first.text = first.text.trimStart();
  if (last?.kind === 'text') last.text = last.text.trimEnd();
  return out.filter((node) => node.kind !== 'text' || node.text !== '');
}

/** Appends the blocks `parent` holds to `blocks`; false when any of it is outside the grammar. */
function domBlocks(parent: Node, blocks: MarkdownBlock[]): boolean {
  let lines: MarkdownInline[][] = [[]];
  const push = (node: MarkdownInline): void => {
    const line = lines[lines.length - 1];
    const last = line[line.length - 1];
    if (node.kind === 'text' && last?.kind === 'text') last.text += node.text;
    else line.push(node);
  };
  const flush = (): void => {
    const kept = lines.map(trimLine);
    while (kept.length && kept[0].length === 0) kept.shift();
    while (kept.length && kept[kept.length - 1].length === 0) kept.pop();
    if (kept.length) blocks.push({ kind: 'paragraph', lines: kept });
    lines = [[]];
  };
  // A block that may hold only one paragraph (a list item, a heading line, a quote): its lines, or null.
  const single = (el: Element): MarkdownInline[][] | null => {
    const inner: MarkdownBlock[] = [];
    if (!domBlocks(el, inner) || inner.length !== 1 || inner[0].kind !== 'paragraph') return null;
    return inner[0].lines;
  };
  const visit = (node: Node): boolean => {
    if (node.nodeType === DOM_TEXT) {
      const text = domText((node as Text).data);
      if (text === null) return false;
      if (text !== '') push({ kind: 'text', text });
      return true;
    }
    if (node.nodeType !== DOM_ELEMENT) return true;
    const el = node as Element;
    const tag = el.tagName;
    if (tag === 'BR') {
      lines.push([]);
      return true;
    }
    if (tag === 'SPAN' || tag === 'FONT') {
      // Chrome turns <strong>/<em> into styled spans when blocks merge; reading them as plain text would drop the bold.
      const { fontWeight, fontStyle } = (el as HTMLElement).style ?? {};
      if (el.hasAttribute('data-qk-refused') || /^(bold|bolder|[6-9]\d\d)$/.test(fontWeight ?? '') || /italic|oblique/.test(fontStyle ?? '')) return false;
      return Array.from(el.childNodes).every(visit);
    }
    if (tag in INLINE_ALIASES || tag === 'A') {
      const inline = inlineElement(el);
      if (!inline) return false;
      push(inline);
      return true;
    }
    flush();
    if (tag === 'P' || tag === 'DIV') {
      if (!domBlocks(el, blocks)) return false;
    } else if (tag === 'HR') {
      blocks.push({ kind: 'hr' });
    } else if (/^H[1-3]$/.test(tag)) {
      const heading = single(el);
      if (!heading || heading.length !== 1) return false;
      blocks.push({ kind: 'heading', level: Number(tag[1]) as 1 | 2 | 3, inline: heading[0] });
    } else if (tag === 'UL' || tag === 'OL') {
      const items: MarkdownInline[][] = [];
      for (const li of Array.from(el.children)) {
        const item = li.tagName === 'LI' ? single(li) : null;
        if (!item || item.length !== 1) return false;
        items.push(item[0]);
      }
      blocks.push({ kind: tag === 'UL' ? 'ul' : 'ol', items });
    } else if (tag === 'BLOCKQUOTE') {
      const quote = single(el);
      if (!quote) return false;
      blocks.push({ kind: 'blockquote', lines: quote });
    } else {
      return false;
    }
    return true;
  };
  if (!Array.from(parent.childNodes).every(visit)) return false;
  flush();
  return true;
}

function inlineToMarkdown(node: MarkdownInline): string {
  switch (node.kind) {
    case 'strong':
      return `**${node.text}**`;
    case 'em':
      return `*${node.text}*`;
    case 'code':
      return `\`${node.text}\``;
    case 'link':
      return `[${node.label}](${node.href})`;
    case 'image':
      return `![${node.alt}](${node.src})`;
    default:
      return node.text;
  }
}

function blockToMarkdown(block: MarkdownBlock): string {
  const line = (nodes: MarkdownInline[]): string => nodes.map(inlineToMarkdown).join('');
  switch (block.kind) {
    case 'heading':
      return `${'#'.repeat(block.level)} ${line(block.inline)}`;
    case 'hr':
      return '---';
    case 'table':
      return '';
    case 'ul':
      return block.items.map((item) => `- ${line(item)}`).join('\n');
    case 'ol':
      return block.items.map((item, i) => `${i + 1}. ${line(item)}`).join('\n');
    case 'blockquote':
      return block.lines.map((l) => `> ${line(l)}`).join('\n');
    default:
      return block.lines.map(line).join('\n');
  }
}

/**
 * The rendered HTML of a markdown value (`root`'s children) written back as markdown in this file's grammar, or null
 * when it cannot be written back losslessly: a table or image, markup the grammar has no word for, text the grammar
 * would read as formatting. Browser-typed markup (`div` paragraphs, `b`/`i`, `span`, `&nbsp;`) normalises to the
 * grammar. The result is proven by parsing it again: it must give back exactly the blocks read from the DOM.
 * `inline` mode accepts one plain line (the value of an inline-markdown setting).
 */
export function htmlToMarkdown(root: Element, mode: 'block' | 'inline'): string | null {
  const blocks: MarkdownBlock[] = [];
  // A link or image the shopper render refuses (whatsapp:, data:...) shows as a [data-qk-refused] span: refused below, never written over.
  if (!domBlocks(root, blocks)) return null;
  if (mode === 'inline' && (blocks.length > 1 || (blocks[0] && (blocks[0].kind !== 'paragraph' || blocks[0].lines.length > 1)))) return null;
  const markdown = blocks.map(blockToMarkdown).join('\n\n');
  const reparsed = parseMarkdown(markdown).map((block) => {
    const { key: _key, ...rest } = block;
    return rest;
  });
  return JSON.stringify(reparsed) === JSON.stringify(blocks) ? markdown : null;
}
