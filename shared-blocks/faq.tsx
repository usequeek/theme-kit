'use client';

import type { JSX } from 'react';
import type { FaqBlockData } from '../types/block';
import { renderMarkdown } from '../utils/markdown';

/**
 * An answer carrying formatting (a line break, **bold**, _italic_, a [link](/x) or `code`) renders as markdown: paragraphs and inline
 * emphasis, never raw HTML. A plain answer keeps rendering as the bare text it always did, so no existing store's FAQ markup moves.
 */
const FORMATTED_ANSWER = /\n|\*|_|\[|`/;

function FaqAnswer({ answer, at }: { answer: unknown; at: number }): JSX.Element {
  const text = typeof answer === 'string' ? answer : '';

  return (
    <div className="core-block-faq__answer" data-queek-field={`items.${at}.answer`} data-queek-kind="richtext">{FORMATTED_ANSWER.test(text) ? renderMarkdown(text) : text}</div>
  );
}

/**
 * Framework-owned FAQ block. Renders an accessible, SSR-friendly accordion
 * using native <details>/<summary> — works with zero JS. Themes style via
 * `.core-block-faq` + sub-elements.
 */
export function CoreFaqBlock({ heading, items }: FaqBlockData): JSX.Element | null {
  const safeItems = Array.isArray(items) ? items.filter((item) => item && item.question) : [];

  if (safeItems.length === 0) return null;

  return (
    <section className="core-block core-block-faq">
      {heading ? <h2 className="core-block-faq__heading" data-queek-field="heading" data-queek-kind="heading">{heading}</h2> : null}
      <div className="core-block-faq__list">
        {safeItems.map((item, index) => (
          <details key={index} className="core-block-faq__item">
            <summary className="core-block-faq__question">
              <span data-queek-field={`items.${index}.question`} data-queek-kind="text">{item.question}</span>
              <svg
                className="core-block-faq__chevron"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </summary>
            <FaqAnswer answer={item.answer} at={index} />
          </details>
        ))}
      </div>
    </section>
  );
}
