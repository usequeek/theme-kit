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
});
