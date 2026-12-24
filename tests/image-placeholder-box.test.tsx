import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Image } from '../components/image';

/**
 * The icon tile has no size of its own, so the <img> that shows it must have a box (utils/placeholder-resolver.ts): a placeholder
 * drawn for a slot the caller did not size gets the slot's width and height; one the caller sized keeps its own.
 */
describe('Image: the <img> showing a placeholder always has a width and a height', () => {
  const slot = { width: 1200, height: 800, variant: 'photo' as const };

  it('adds the slot size when the caller gave none (an empty src, as the markdown image has)', () => {
    const html = renderToStaticMarkup(<Image src="" alt="" placeholder={slot} />);
    expect(html).toContain('width="1200"');
    expect(html).toContain('height="800"');
  });

  it('keeps the width and height the caller passed', () => {
    const html = renderToStaticMarkup(<Image src="" alt="" width={300} height={400} placeholder={slot} />);
    expect(html).toContain('width="300"');
    expect(html).toContain('height="400"');
    expect(html).not.toContain('width="1200"');
  });

  it('adds nothing to a real photo that has not failed', () => {
    const html = renderToStaticMarkup(<Image src="/p.jpg" alt="" placeholder={slot} />);
    expect(html).not.toContain('width=');
    expect(html).not.toContain('height=');
  });
});
