import { describe, expect, it } from 'vitest';
import { __internal, resolvePlaceholder, type PlaceholderPalette } from '../utils/placeholder-resolver';

const { contrastRatio, readableText } = __internal;

const STORES: Record<string, PlaceholderPalette> = {
  white: { from: '#ffffff', to: '#ebebeb', text: '#1a1a1a' },
  cream: { from: '#faf7f2', to: '#efece6', text: '#222222' },
  dark: { from: '#1c1c1f', to: '#0b0b0d', text: '#f5f5f5' },
  green: { from: '#1f6f4a', to: '#185a3b', text: '#ffffff' },
  yellow: { from: '#ffd400', to: '#f2c800', text: '#111111' },
};

function svgOf(ctx: Parameters<typeof resolvePlaceholder>[0]): string {
  const uri = resolvePlaceholder(ctx);
  const prefix = 'data:image/svg+xml;utf8,';
  expect(uri.startsWith(prefix)).toBe(true);
  return decodeURIComponent(uri.slice(prefix.length));
}

const hasIcon = (svg: string): boolean => svg.includes('viewBox="0 0 24 24"');

describe('resolvePlaceholder: a slot with no picture is a plain tile with one picture icon', () => {
  it('draws the icon and no label, sublabel or grain on a card slot', () => {
    const svg = svgOf({ width: 800, height: 1000, label: 'Handwoven Aso Oke celebration wrap set', sublabel: 'Wrap', variant: 'card' });
    expect(hasIcon(svg)).toBe(true);
    expect(svg).not.toContain('<text');
    expect(svg).not.toContain('Handwoven');
    expect(svg).not.toContain('Wrap');
    expect(svg).not.toContain('feTurbulence');
    expect(svg).not.toContain('filter=');
  });

  it('draws the icon in a slot too small for a label, and when there is no label', () => {
    expect(hasIcon(svgOf({ width: 64, height: 64 }))).toBe(true);
    expect(hasIcon(svgOf({ width: 800, height: 800, label: 'Shirt' }))).toBe(true);
  });

  it('puts the opacity on the whole icon, not on the stroke', () => {
    const svg = svgOf({ width: 400, height: 400 });
    expect(svg).toContain('<g opacity="0.55"><svg ');
    expect(svg).not.toContain('stroke-opacity');
  });

  it('sizes the icon at 20% of the short side, or 40% when the slot is 200 or smaller', () => {
    const size = (w: number, h: number): string => svgOf({ width: w, height: h }).match(/<svg x="[^"]+" y="[^"]+" width="([^"]+)"/)![1];
    expect(size(1000, 1000)).toBe('200');
    expect(size(800, 1000)).toBe('160');
    expect(size(201, 201)).toBe('40.2');
    expect(size(200, 200)).toBe('80');
    expect(size(64, 64)).toBe('25.6');
    expect(size(80, 120)).toBe('32');
  });

  it('centres the icon in the slot', () => {
    const svg = svgOf({ width: 800, height: 1000 });
    expect(svg).toContain('<svg x="320" y="420" width="160"');
  });

  it('keeps the tile colours and draws the icon in the store text colour', () => {
    const svg = svgOf({ width: 400, height: 500, palette: STORES.dark });
    expect(svg).toContain('stop-color="#1c1c1f"');
    expect(svg).toContain('stop-color="#0b0b0d"');
    expect(svg).toContain('stroke="#f5f5f5"');
  });

  it('keeps today\'s labelled tile for banners and for slots wider than 1.5 times their height', () => {
    const banner = svgOf({ width: 800, height: 800, label: 'Summer', variant: 'banner' });
    expect(hasIcon(banner)).toBe(false);
    expect(banner).toContain('Summer');
    expect(banner).toContain('feTurbulence');

    const wide = svgOf({ width: 1200, height: 700, label: 'Fresh Dishes', sublabel: 'Local Meals' });
    expect(hasIcon(wide)).toBe(false);
    expect(wide).toContain('Fresh Dishes');
    expect(wide).toContain('Local Meals');
  });

  it('switches at exactly 1.5 times the height', () => {
    expect(hasIcon(svgOf({ width: 300, height: 200 }))).toBe(true);
    expect(hasIcon(svgOf({ width: 301, height: 200 }))).toBe(false);
  });

  it('escapes nothing it does not print: a hostile label never reaches the icon tile', () => {
    expect(svgOf({ width: 800, height: 800, label: '<script>alert(1)</script>' })).not.toContain('script');
  });

  it.each(Object.entries(STORES))('icon contrast is at least 3:1 on the %s store, at every size', (_name, palette) => {
    const icon = readableText(palette.text, palette.from, palette.to);
    const mix = (hex: string, bg: string): string =>
      '#' +
      [1, 3, 5]
        .map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.55 + parseInt(bg.slice(i, i + 2), 16) * 0.45).toString(16).padStart(2, '0'))
        .join('');
    for (const bg of [palette.from, palette.to]) {
      expect(contrastRatio(mix(icon, bg), bg)).toBeGreaterThanOrEqual(3);
    }
  });
});
