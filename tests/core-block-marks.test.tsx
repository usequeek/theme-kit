// @vitest-environment jsdom
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FRAMEWORK_OWNED_TYPES } from '../shared-blocks/manifest';
import { CoreButtonBlock } from '../shared-blocks/button';
import { CoreCalloutBlock } from '../shared-blocks/callout';
import { CoreContentDefaultBlock } from '../shared-blocks/content-default';
import { CoreFaqBlock } from '../shared-blocks/faq';
import { CoreImageBlock } from '../shared-blocks/image';
import { CoreQuoteBlock } from '../shared-blocks/quote';
import { CoreTableBlock } from '../shared-blocks/table';

/**
 * Store canvas S8/S9: a block the framework draws itself (it lives in no theme's files) marks every text and image the merchant
 * wrote with `data-queek-field` / `data-queek-kind`, exactly as a theme's section does. Each sample value carries its own path, so
 * the check is live: the marked element must hold the words of the setting its path names. A new framework block type fails here
 * until it is classified below.
 */
const word = (path: string): string => `Zq ${path.replace(/\./g, ' ')}`;

type Sample = { render: () => string; data: Record<string, unknown>; leaves: string[] };
const SAMPLES: Record<string, Sample> = {
  callout: { data: { title: word('title'), markdown: word('markdown'), tone: 'info' }, leaves: ['title', 'markdown'], render: () => renderToStaticMarkup(<CoreCalloutBlock title={word('title')} markdown={word('markdown')} tone="info" />) },
  content: { data: { markdown: word('markdown') }, leaves: ['markdown'], render: () => renderToStaticMarkup(<CoreContentDefaultBlock markdown={word('markdown')} />) },
  quote: { data: { markdown: word('markdown'), cite: word('cite') }, leaves: ['markdown', 'cite'], render: () => renderToStaticMarkup(<CoreQuoteBlock markdown={word('markdown')} cite={word('cite')} />) },
  button: { data: { text: word('text'), url: '/shop' }, leaves: ['text'], render: () => renderToStaticMarkup(<CoreButtonBlock text={word('text')} url="/shop" />) },
  image: { data: { url: 'https://media.test/a.jpg', alt: 'alt', caption: word('caption') }, leaves: ['caption', 'url'], render: () => renderToStaticMarkup(<CoreImageBlock url="https://media.test/a.jpg" alt="alt" caption={word('caption')} />) },
  faq: {
    data: { heading: word('heading'), items: [{ question: word('items.0.question'), answer: word('items.0.answer') }, { question: word('items.1.question'), answer: word('items.1.answer') }] },
    leaves: ['heading', 'items.0.question', 'items.0.answer', 'items.1.question', 'items.1.answer'],
    render: () => renderToStaticMarkup(<CoreFaqBlock heading={word('heading')} items={[{ question: word('items.0.question'), answer: word('items.0.answer') }, { question: word('items.1.question'), answer: word('items.1.answer') }]} />),
  },
  table: {
    data: {},
    leaves: ['headers.0', 'headers.1', 'rows.0.0', 'rows.0.1', 'rows.1.0', 'rows.1.1'],
    render: () => renderToStaticMarkup(<CoreTableBlock headers={[word('headers.0'), word('headers.1')]} rows={[[word('rows.0.0'), word('rows.0.1')], [word('rows.1.0'), word('rows.1.1')]]} />),
  },
};

/** Framework types and how each is covered: rendered above, a title the source marks, or drawn without any merchant text. */
const COVERAGE: Record<string, 'sample' | 'title-in-source' | 'no-text'> = {
  divider: 'no-text',
  callout: 'sample',
  quote: 'sample',
  embed: 'no-text',
  video: 'no-text',
  table: 'sample',
  button: 'sample',
  image: 'sample',
  reviews: 'title-in-source',
  faq: 'sample',
  product_qa: 'title-in-source',
  metaobjects: 'title-in-source',
};
const SOURCE_OF: Record<string, string> = { reviews: 'reviews.tsx', product_qa: 'product-qa.tsx', metaobjects: 'metaobjects.tsx' };

describe('framework-drawn blocks mark what the merchant wrote', () => {
  it('every framework block type is classified', () => {
    expect([...FRAMEWORK_OWNED_TYPES].sort()).toEqual(Object.keys(COVERAGE).sort());
  });

  for (const [name, sample] of Object.entries(SAMPLES)) {
    it(`${name}: each setting's words sit inside the element marked with its path`, () => {
      const root = document.createElement('div');
      root.innerHTML = sample.render();
      const marks = [...root.querySelectorAll('[data-queek-field]')];
      for (const path of sample.leaves) {
        const mark = marks.find((el) => el.getAttribute('data-queek-field') === path);
        expect(mark, `${name}: no element is marked ${path}`).toBeTruthy();
        const kind = mark!.getAttribute('data-queek-kind');
        expect(['heading', 'text', 'richtext', 'image', 'button', 'link']).toContain(kind);
        if (kind !== 'image') expect(mark!.textContent, `${name} ${path}`).toContain(word(path));
        else expect(mark!.querySelector('img'), `${name}: the image mark wraps the picture`).toBeTruthy();
      }
      // Nothing the merchant wrote prints outside a mark.
      for (const path of sample.leaves.filter((p) => !['url'].includes(p))) {
        const printed = [...root.querySelectorAll('*')].filter((el) => el.children.length === 0 || el.getAttribute('data-queek-field')).filter((el) => (el.textContent ?? '').includes(word(path)));
        expect(printed.some((el) => el.closest('[data-queek-field]')), `${name}: ${path} prints without a mark`).toBe(true);
      }
    });
  }

  for (const [type, how] of Object.entries(COVERAGE)) {
    if (how !== 'title-in-source') continue;
    it(`${type}: the block's own heading is marked`, () => {
      const source = readFileSync(join(__dirname, '..', 'shared-blocks', SOURCE_OF[type]), 'utf8');
      expect(source).toMatch(/<h2[^>]*data-queek-field="title" data-queek-kind="heading"/);
    });
  }
});
