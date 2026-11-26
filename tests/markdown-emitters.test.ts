import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// The kit's Link is a client-side link; as a plain anchor it prints what the HTML emitter prints.
vi.mock('../navigation', () => ({
  Link: ({ href, children }: { href: string; children?: React.ReactNode }) => React.createElement('a', { href }, children),
}));

import { renderMarkdown, renderMarkdownHtml } from '../utils/markdown';
import { MARKDOWN_CORPUS } from './fixtures/markdown-corpus';
import baseline from './fixtures/markdown-react-baseline-0.5.15.json';

/**
 * One grammar, two emitters. The parser split must not change a single byte of what themes render (the baseline was
 * recorded from 0.5.15's `renderMarkdown` before the split, internal links marked `data-client-nav`), and the HTML
 * emitter the Liquid payload uses must print the React emitter's markup.
 */
function reactHtml(markdown: string, basePath?: string): string {
  return renderToStaticMarkup(React.createElement(React.Fragment, null, ...renderMarkdown(markdown, basePath)));
}

const recorded = baseline as Record<string, Record<string, string>>;

describe('markdown emitters', () => {
  for (const basePath of ['', '/preview/allure']) {
    describe(`basePath "${basePath}"`, () => {
      it.each(MARKDOWN_CORPUS.map((md) => [JSON.stringify(md).slice(0, 60), md]))('React output is unchanged: %s', (_label, md) => {
        // The baseline marks internal links with data-client-nav (its Link mock); this mock prints a plain anchor.
        const expected = recorded[basePath][md].replaceAll(' data-client-nav="true"', '');
        expect(reactHtml(md, basePath || undefined)).toBe(expected);
      });

      it.each(MARKDOWN_CORPUS.map((md) => [JSON.stringify(md).slice(0, 60), md]))('HTML emitter prints the React markup: %s', (_label, md) => {
        expect(renderMarkdownHtml(md, basePath || undefined)).toBe(reactHtml(md, basePath || undefined));
      });
    });
  }

  it('the HTML emitter refuses script URLs that React would also refuse', () => {
    expect(renderMarkdownHtml('[x](javascript:alert%281%29)')).toBe('<p>x</p>');
    expect(renderMarkdownHtml('[x](java\tscript:void)')).toBe('<p>x</p>');
    expect(renderMarkdownHtml('[x](data:text/html,hi)')).toBe('<p>x</p>');
    expect(renderMarkdownHtml('[x](vbscript:msgbox)')).toBe('<p>x</p>');
    expect(renderMarkdownHtml('![x](javascript:void)')).toBe('<p></p>');
  });

  it('escapes text, never emitting markup a merchant typed', () => {
    expect(renderMarkdownHtml('<img src=x onerror=alert(1)>')).toBe('<p>&lt;img src=x onerror=alert(1)&gt;</p>');
  });
});
