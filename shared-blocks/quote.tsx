'use client';

import type { JSX } from 'react';
import type { QuoteBlockData } from '../types/block';

/**
 * Framework-owned pull-quote block. Renders a blockquote with an optional
 * attribution line. Themes style via `.core-block-quote` scoped selectors.
 */
export function CoreQuoteBlock({ markdown, text, cite }: QuoteBlockData): JSX.Element {
  const body = (markdown ?? text ?? '').trim();

  return (
    <section className="core-block core-block-quote">
      <blockquote className="core-block-quote__inner">
        <p className="core-block-quote__text" data-queek-field={markdown !== undefined && markdown !== null ? 'markdown' : 'text'} data-queek-kind="richtext">{body}</p>
        {cite ? <cite className="core-block-quote__cite" data-queek-field="cite" data-queek-kind="text">{cite}</cite> : null}
      </blockquote>
    </section>
  );
}
