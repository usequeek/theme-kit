// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

vi.mock('../navigation', () => ({ Link: () => null }));

import { htmlToMarkdown, renderMarkdownHtml } from '../utils/markdown';
import { MARKDOWN_CORPUS } from './fixtures/markdown-corpus';

function dom(html: string): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = html;
  return root;
}

const toMarkdown = (html: string, mode: 'block' | 'inline' = 'block'): string | null => htmlToMarkdown(dom(html), mode);

describe('htmlToMarkdown is the inverse of the HTML emitter', () => {
  it.each(MARKDOWN_CORPUS.map((md) => [JSON.stringify(md).slice(0, 60), md]))('round trip: %s', (_label, md) => {
    const html = renderMarkdownHtml(md);
    const back = toMarkdown(html);
    if (/<table|<img/.test(html)) {
      expect(back).toBeNull();
      return;
    }
    expect(back).not.toBeNull();
    expect(renderMarkdownHtml(back as string)).toBe(html);
  });

  it('keeps bold, a link and two paragraphs', () => {
    expect(toMarkdown('<p>Good <strong>food</strong>, see <a href="/menu">the menu</a>.</p><p>Second<br/>line</p>')).toBe('Good **food**, see [the menu](/menu).\n\nSecond\nline');
  });

  it('writes browser-typed markup in the grammar: div paragraphs, b/i, span, nbsp', () => {
    expect(toMarkdown('<div>One <b>two</b></div><div><span>three&nbsp;<i>four</i></span></div>')).toBe('One **two**\n\nthree *four*');
  });

  it('lists, headings, quote, rule', () => {
    expect(toMarkdown('<h2>Hi</h2><ul><li>a</li><li>b</li></ul><ol><li>x</li></ol><blockquote>q</blockquote><hr>')).toBe('## Hi\n\n- a\n- b\n\n1. x\n\n> q\n\n---');
  });

  it('refuses what has no word in the grammar', () => {
    expect(toMarkdown('<table><tr><td>a</td></tr></table>')).toBeNull();
    expect(toMarkdown('<p><img src="/a.jpg" alt=""></p>')).toBeNull();
    expect(toMarkdown('<p><strong>bold <a href="/x">link</a></strong></p>')).toBeNull();
    expect(toMarkdown('<ul><li>a<ul><li>b</li></ul></li></ul>')).toBeNull();
    expect(toMarkdown('<h5>Deep</h5>')).toBeNull();
    expect(toMarkdown('<p>2 * 3 * 4</p>')).toBeNull();
    expect(toMarkdown('<p>- not a list</p>')).toBeNull();
  });

  it('inline mode takes one plain line only', () => {
    expect(toMarkdown('Fast <strong>delivery</strong>', 'inline')).toBe('Fast **delivery**');
    expect(toMarkdown('<p>a</p><p>b</p>', 'inline')).toBeNull();
    expect(toMarkdown('<ul><li>a</li></ul>', 'inline')).toBeNull();
  });

  it('editor render marks what the shopper render refuses; such a field is not written back', () => {
    const md = 'Chat on [WhatsApp](whatsapp://send?phone=1) or ![pic](data:image/png;base64,AAAA)';
    const shopper = renderMarkdownHtml(md);
    expect(shopper).not.toContain('data-qk-refused');
    expect(renderMarkdownHtml(md, undefined, { editor: false })).toBe(shopper);
    const editor = renderMarkdownHtml(md, undefined, { editor: true });
    expect(editor).toContain('<span data-qk-refused="link">WhatsApp</span>');
    expect(editor).toContain('<span data-qk-refused="image"></span>');
    expect(toMarkdown(editor)).toBeNull();
    expect(renderMarkdownHtml('Plain [ok](/a)', undefined, { editor: true })).toBe(renderMarkdownHtml('Plain [ok](/a)'));
  });

  it('a span styled bold or italic (Chrome merges <strong> into one) is refused, a plain span is not', () => {
    expect(toMarkdown('<p>a <span style="font-weight: 700;">b</span></p>')).toBeNull();
    expect(toMarkdown('<p>a <span style="font-style: italic;">b</span></p>')).toBeNull();
    expect(toMarkdown('<p>a <font style="font-weight: bold">b</font></p>')).toBeNull();
    expect(toMarkdown('<p>a <span style="font-weight: 400; color: red">b</span></p>')).toBe('a b');
  });

  it('Chrome editing leftovers normalise', () => {
    expect(toMarkdown('<p>One</p><p><br></p><p>Two<br></p>')).toBe('One\n\nTwo');
    expect(toMarkdown('<div>a</div><div><br></div>')).toBe('a');
    expect(toMarkdown('<p><br></p>')).toBe('');
  });

  it('inline mode keeps a line break', () => {
    expect(toMarkdown('Fast<br>free', 'inline')).toBe('Fast\nfree');
  });

  it('underline has no word in the grammar; emoji and RTL survive; awkward links round-trip or are refused', () => {
    expect(toMarkdown('<p>a <u>b</u></p>')).toBeNull();
    expect(toMarkdown('<p>Lagos \u{1F35B} <strong>\u0645\u0631\u062d\u0628\u0627</strong></p>')).toBe('Lagos \u{1F35B} **\u0645\u0631\u062d\u0628\u0627**');
    for (const html of ['<p><a href="/a)b">x</a></p>', '<p><a href="/a b">x</a></p>', '<p><a href="/a">x]y</a></p>', '<p><a href="/a">x[y</a></p>']) {
      const back = toMarkdown(html);
      if (back !== null) expect(renderMarkdownHtml(back)).toBe(renderMarkdownHtml(back));
      if (back !== null) expect(toMarkdown(renderMarkdownHtml(back))).toBe(back);
    }
  });
});
