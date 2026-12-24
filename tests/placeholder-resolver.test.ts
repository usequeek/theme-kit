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

const hasIcon = (svg: string): boolean => svg.includes('<use href="#i"');

/**
 * What a browser draws, read from the SVG itself: the icon's box in pixels when the image is shown in a w x h box. Under 100px
 * on a side the small icon shows (a 60-unit viewBox around the 24-unit drawing, fitted to the box); otherwise the large one
 * (the drawing scaled by its transform). The width and height the tile was asked for play no part.
 */
function drawnIconSize(svg: string, w: number, h: number): number {
  const query = svg.match(/@media \(max-width:(\d+)px\),\(max-height:(\d+)px\)/)!;
  const small = w <= Number(query[1]) || h <= Number(query[2]);
  if (small) {
    const side = Number(svg.match(/class="s"[^>]*viewBox="-?\d+ -?\d+ (\d+) \d+"/)![1]);
    return (24 * Math.min(w, h)) / side;
  }
  return 24 * Number(svg.match(/class="l"[^>]*><use [^>]*transform="scale\(([\d.]+)\)/)![1]);
}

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

  it('has no size of its own: it fills whatever box the image is shown in', () => {
    const svg = svgOf({ width: 800, height: 1000 });
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="100%" height="100%">/);
    expect(svg.match(/<svg [^>]*>/)![0]).not.toContain('viewBox');
    expect(svg).toContain('<rect width="100%" height="100%" fill="url(#g)"/>');
  });

  it('draws the same tile whatever size it is asked for (only the three colours vary)', () => {
    const a = svgOf({ width: 800, height: 1000, variant: 'card' });
    expect(svgOf({ width: 64, height: 64 })).toBe(a);
    expect(svgOf({ width: 400, height: 400, variant: 'square' })).toBe(a);
    expect(svgOf({ width: 400, height: 400, palette: STORES.dark })).not.toBe(a);
  });

  it('puts the opacity on the whole icon, not on the stroke', () => {
    const svg = svgOf({ width: 400, height: 400 });
    expect(svg).toContain('<g opacity="0.55"><svg class="s"');
    expect(svg).not.toContain('stroke-opacity');
  });

  it.each([
    [40, 40 * 0.4],
    [99, 99 * 0.4],
    [100, 36],
    [150, 36],
    [400, 36],
    [800, 36],
  ])('shows the icon at %ipx as a box of %d px, however big the slot it was asked for', (shown, expected) => {
    for (const [askedW, askedH] of [[800, 1000], [64, 64], [400, 400]]) {
      expect(drawnIconSize(svgOf({ width: askedW, height: askedH }), shown, shown)).toBeCloseTo(expected, 5);
    }
  });

  it('uses the small icon when either side is under 100px', () => {
    const svg = svgOf({ width: 200, height: 200 });
    expect(drawnIconSize(svg, 80, 400)).toBeCloseTo(32, 5);
    expect(drawnIconSize(svg, 400, 80)).toBeCloseTo(32, 5);
  });

  it('draws a light line (1.25 units, about 1.9px at the large size)', () => {
    expect(svgOf({ width: 400, height: 400 })).toContain('stroke-width="1.25"');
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
    expect(banner).toContain('width="800" height="800" viewBox="0 0 800 800"');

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
});

/** The colour a browser shows for the icon: the icon colour at the drawing's own opacity, over a gradient stop, in 8-bit channels. */
function shownContrast(svg: string, stop: string): number {
  const opacity = Number(svg.match(/<g opacity="([\d.]+)">/)![1]);
  const icon = svg.match(/<g id="i"[^>]*stroke="(#[0-9a-f]+)"/i)![1];
  const hex = (c: string): number[] => {
    const h = c.slice(1).length === 3 ? c.slice(1).replace(/./g, (d) => d + d) : c.slice(1);
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  };
  const blended = hex(stop).map((bg, i) => Math.round(bg + (hex(icon)[i] - bg) * opacity));
  const lum = (rgb: number[]): number => __internal.relativeLuminance('#' + rgb.map((c) => c.toString(16).padStart(2, '0')).join(''));
  const [a, b] = [lum(blended), lum(hex(stop))];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const MID_TONE: Record<string, PlaceholderPalette> = {
  teal: { from: '#0e8a8a', to: '#0a7373', text: '#ffffff' },
  red: { from: '#c0392b', to: '#a93226', text: '#ffffff' },
  blue: { from: '#2f6fd1', to: '#2559ad', text: '#ffffff' },
  orange: { from: '#e67e22', to: '#cf6d17', text: '#111111' },
  grey: { from: '#808080', to: '#777777', text: '#ffffff' },
};

describe('resolvePlaceholder: the icon reads at 3:1 or better on the colour it is drawn on', () => {
  it.each(Object.entries({ ...STORES, ...MID_TONE }))('as drawn in the SVG, on both stops of the %s store', (_name, palette) => {
    const svg = svgOf({ width: 400, height: 500, palette });
    for (const stop of [palette.from, palette.to]) {
      expect(shownContrast(svg, stop)).toBeGreaterThanOrEqual(3);
    }
  });

  it.each(Object.entries(STORES))('keeps the %s store quiet: opacity stays at 0.55 where 0.55 already reads', (_name, palette) => {
    expect(svgOf({ width: 400, height: 500, palette })).toContain('<g opacity="0.55">');
  });

  it.each(Object.entries(MID_TONE))('raises the opacity on the %s store, as far as it needs and no further', (_name, palette) => {
    const svg = svgOf({ width: 400, height: 500, palette });
    const opacity = Number(svg.match(/<g opacity="([\d.]+)">/)![1]);
    expect(opacity).toBeGreaterThan(0.55);
    expect(opacity).toBeLessThanOrEqual(1);
    // one step lower would not read: the same drawing at (opacity - 0.05) is under 3:1 on a stop
    const lower = svg.replace(/<g opacity="[\d.]+">/, `<g opacity="${(opacity - 0.05).toFixed(2)}">`);
    expect([palette.from, palette.to].some((stop) => shownContrast(lower, stop) < 3)).toBe(true);
  });

  it('prints the opacity the same way the Ruby port does: 0.55, 0.6, 0.65 ... 0.95, 1', () => {
    const { iconOpacity } = __internal;
    const seen = new Set<string>();
    for (let g = 0; g <= 255; g += 5) {
      const hex = g.toString(16).padStart(2, '0');
      seen.add(iconOpacity('#ffffff', `#${hex}${hex}${hex}`, `#${hex}${hex}${hex}`));
      seen.add(iconOpacity('#000000', `#${hex}${hex}${hex}`, `#${hex}${hex}${hex}`));
    }
    for (const value of seen) expect(['0.55', '0.6', '0.65', '0.7', '0.75', '0.8', '0.85', '0.9', '0.95', '1']).toContain(value);
  });

  it('keeps the start value for a colour that is not #rgb or #rrggbb', () => {
    expect(__internal.iconOpacity('#fff', 'teal', '#000000')).toBe('0.55');
  });
});
