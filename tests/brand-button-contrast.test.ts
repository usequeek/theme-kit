import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getBrandCssVariables } from '../utils/brand';

type Config = Parameters<typeof getBrandCssVariables>[1];

function contrast(a: string, b: string): number {
  const lum = (hex: string): number => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [Math.max(lum(a), lum(b)), Math.min(lum(a), lum(b))];
  return (hi + 0.05) / (lo + 0.05);
}

/** What a storefront renders for a store whose resolved tokens carry this colour set (no legacy button override). */
function storeVars(color: { primary: string; accent: string; on_accent: string }, colors?: NonNullable<Config>['colors']): Record<string, string> {
  return getBrandCssVariables(null, { tokens: { color }, ...(colors ? { colors } : {}) } as Config) as Record<string, string>;
}

const hash = (vars: Record<string, string>): string => createHash('sha256').update(JSON.stringify(vars)).digest('hex').slice(0, 16);

/**
 * Every built-in theme design's own colours (the theme's default tokens with each design's token colours over them, as a store on
 * that design resolves them), then colour sets seen on live stores. `before` is a hash of the whole variable map the kit emitted for
 * that set before the button label rule (null: its button pair failed 4.5:1, so it is expected to change).
 */
const PALETTES: { name: string; primary: string; accent: string; on_accent: string; before: string | null }[] = [
  { name: 'allure/default', primary: '#08080a', accent: '#b8955a', on_accent: '#fffaf0', before: 'b6a8d0e72ad64cac' },
  { name: 'allure/bags', primary: '#2B1D15', accent: '#9A5B34', on_accent: '#FFF8F0', before: '1ac19182b48db119' },
  { name: 'allure/beauty', primary: '#3B2320', accent: '#B76E61', on_accent: '#FFF7F4', before: '55a2cd1d5e096fba' },
  { name: 'allure/fashion-2', primary: '#1C2433', accent: '#8C7A5B', on_accent: '#FFFFFF', before: '7a176dbe43d48fca' },
  { name: 'allure/jewelry', primary: '#0F2A24', accent: '#B89B5E', on_accent: '#101A17', before: null },
  { name: 'allure/shoes', primary: '#1B1B1B', accent: '#7A1F2B', on_accent: '#FFF6F4', before: '1b64488aedbcfb83' },
  { name: 'atelier/default', primary: '#000000', accent: '#1e2a4a', on_accent: '#ffffff', before: '32a74bc2a55599c3' },
  { name: 'atelier/bridal', primary: '#4a1420', accent: '#4a1420', on_accent: '#ffffff', before: 'ecc4ff8afe059897' },
  { name: 'atelier/native-wear', primary: '#1f3d2e', accent: '#1f3d2e', on_accent: '#ffffff', before: 'e5c96d012460379e' },
  { name: 'beaurify/default', primary: '#C8164B', accent: '#C8164B', on_accent: '#FFFFFF', before: '33d705deb81bfc6d' },
  { name: 'beaurify/electronics', primary: '#1E2D7D', accent: '#00BADB', on_accent: '#FFFFFF', before: '6044190ef0d71c58' },
  { name: 'beaurify/food', primary: '#D9381E', accent: '#D9381E', on_accent: '#FFFFFF', before: '11d363a90fd9ad4f' },
  { name: 'beaurify/gas', primary: '#1340E6', accent: '#1340E6', on_accent: '#FFFFFF', before: '5cd347fd2ce6212c' },
  { name: 'beaurify/grocery', primary: '#294007', accent: '#6E9A1E', on_accent: '#FFFFFF', before: '0de9f9d033c6857b' },
  { name: 'carat/default', primary: '#1F1F1F', accent: '#B08D57', on_accent: '#FFFFFF', before: '61d77d11a0279256' },
  { name: 'carat/beauty', primary: '#1F1F1F', accent: '#B08D57', on_accent: '#FFFFFF', before: '61d77d11a0279256' },
  { name: 'carat/fashion-2', primary: '#1F1F1F', accent: '#B08D57', on_accent: '#FFFFFF', before: '61d77d11a0279256' },
  { name: 'carat/fashion', primary: '#1F1F1F', accent: '#B08D57', on_accent: '#FFFFFF', before: '61d77d11a0279256' },
  { name: 'carat/footwear', primary: '#1F1F1F', accent: '#B08D57', on_accent: '#FFFFFF', before: '61d77d11a0279256' },
  { name: 'carat/hair', primary: '#1F1F1F', accent: '#B08D57', on_accent: '#FFFFFF', before: '61d77d11a0279256' },
  { name: 'default/default', primary: '#229879', accent: '#229879', on_accent: '#ffffff', before: '313efc84b3248022' },
  { name: 'default/foods', primary: '#229879', accent: '#229879', on_accent: '#ffffff', before: '313efc84b3248022' },
  { name: 'deluxr/default', primary: '#000000', accent: '#FF5B14', on_accent: '#000000', before: null },
  { name: 'deluxr/home', primary: '#EEE8DF', accent: '#E8A13A', on_accent: '#141312', before: '88b2f811aeb78cf4' },
  { name: 'deluxr/kids', primary: '#12263A', accent: '#FFC233', on_accent: '#12263A', before: null },
  { name: 'deluxr/menswear', primary: '#121417', accent: '#F2C230', on_accent: '#121417', before: null },
  { name: 'deluxr/office', primary: '#15161A', accent: '#2D45D8', on_accent: '#FFFFFF', before: 'ddbcb19a67620c02' },
  { name: 'deluxr/pharmacy', primary: '#0F3B2B', accent: '#0B7A55', on_accent: '#FFFFFF', before: 'fce2924e646fc7d7' },
  { name: 'deluxr/womenswear', primary: '#2B1E22', accent: '#8E2340', on_accent: '#FFFFFF', before: '16780feb6bcf0f7a' },
  { name: 'glow/default', primary: '#1A1B18', accent: '#D9B97A', on_accent: '#1A1B18', before: null },
  { name: 'glow/foods', primary: '#1A1B18', accent: '#D9B97A', on_accent: '#1A1B18', before: null },
  { name: 'glow/wellness', primary: '#0B2A1B', accent: '#E3F6A4', on_accent: '#0B2A1B', before: null },
  { name: 'lumiere/default', primary: '#2231B8', accent: '#2231B8', on_accent: '#FFFFFF', before: 'd1dc18046e67f910' },
  { name: 'lumiere/fragrance', primary: '#4A1D36', accent: '#4A1D36', on_accent: '#FFFFFF', before: 'c7e3b139275ea0f3' },
  { name: 'lumiere/phones', primary: '#15171C', accent: '#15171C', on_accent: '#FFFFFF', before: '68bde595985012f5' },
  { name: 'medley/default', primary: '#000000', accent: '#A36754', on_accent: '#FFFFFF', before: '96b20f7bd1485168' },
  { name: 'medley/clothes-2', primary: '#F1ECE3', accent: '#C9A46A', on_accent: '#121418', before: '08225023afe19a23' },
  { name: 'medley/clothes', primary: '#15191F', accent: '#A4462A', on_accent: '#FFFFFF', before: '3876ed4e654fab7c' },
  { name: 'medley/fashion', primary: '#0B0B0B', accent: '#0B0B0B', on_accent: '#FFFFFF', before: 'c28d0c655d3296d8' },
  { name: 'medley/food-2', primary: '#1E2B22', accent: '#1F7A4D', on_accent: '#FFFFFF', before: 'db68a3d6cd4b2ee0' },
  { name: 'medley/food', primary: '#231F1C', accent: '#C8412B', on_accent: '#FFFFFF', before: '568e130db457d63b' },
  { name: 'medley/hair', primary: '#2A1712', accent: '#B8743D', on_accent: '#FFFFFF', before: 'a9c3b0cdbdd5e7a2' },
  { name: 'medley/home', primary: '#103A3A', accent: '#C25B41', on_accent: '#FFFFFF', before: '953fb53f92588575' },
  { name: 'medley/laundry', primary: '#0F2233', accent: '#E8552B', on_accent: '#FFFFFF', before: 'c11b65df0c6737a7' },
  { name: 'medley/shoes', primary: '#0E0E0E', accent: '#2B45E0', on_accent: '#FFFFFF', before: '366b41097adb2b67' },
  { name: 'roast/default', primary: '#643A1D', accent: '#C99068', on_accent: '#000000', before: null },
  { name: 'roast/foods', primary: '#643A1D', accent: '#C99068', on_accent: '#000000', before: null },
  { name: 'roast/foods-2', primary: '#643A1D', accent: '#C99068', on_accent: '#000000', before: null },
  // A live medley store's own colours: its label equals its blue primary.
  { name: 'live: own blue on blue', primary: '#0000FF', accent: '#FFFFFF', on_accent: '#0000FF', before: null },
];

describe('the button pair reads on every theme design and live colour set', () => {
  it.each(PALETTES)('$name: --brand-button-text reads at 4.5:1 on --brand-button-bg, and the accent pair still reads', ({ primary, accent, on_accent }) => {
    const vars = storeVars({ primary, accent, on_accent });

    expect(contrast(vars['--brand-button-bg'], vars['--brand-button-text'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(vars['--brand-accent-fill'] ?? vars['--brand-accent'], vars['--brand-on-accent'])).toBeGreaterThanOrEqual(4.5);
  });

  it.each(PALETTES.filter((p) => p.before !== null))('$name: a set whose pair already read emits byte-identical variables', ({ primary, accent, on_accent, before }) => {
    expect(hash(storeVars({ primary, accent, on_accent }))).toBe(before);
  });

  it('the matrix is not vacuous: it holds every failing design the scan found, and they are the only ones expected to change', () => {
    const failing = PALETTES.filter((p) => p.before === null).map((p) => p.name);
    expect(failing).toEqual(expect.arrayContaining(['glow/default', 'glow/wellness', 'deluxr/default', 'deluxr/kids', 'deluxr/menswear', 'roast/default', 'allure/jewelry', 'live: own blue on blue']));
  });
});

describe('which label flips', () => {
  it('glow: the button label turns white on its near-black primary; the gold accent keeps its own dark label', () => {
    const vars = storeVars({ primary: '#1A1B18', accent: '#D9B97A', on_accent: '#1A1B18' });

    expect(vars['--brand-button-bg']).toBe('#1A1B18');
    expect(vars['--brand-button-text']).toBe('#ffffff');
    expect(vars['--brand-on-accent']).toBe('#1A1B18');
    expect(vars['--brand-accent-fill']).toBeUndefined();
  });

  it('a store whose own label equals its blue primary gets white on the same blue (the fill is not changed)', () => {
    const vars = storeVars({ primary: '#0000FF', accent: '#FFFFFF', on_accent: '#0000FF' });

    expect(vars['--brand-button-bg']).toBe('#0000FF');
    expect(vars['--brand-button-text']).toBe('#ffffff');
    expect(vars['--brand-on-accent']).toBe('#0000FF');
  });

  it('roast: black on #643A1D (under 4.5:1) becomes white', () => {
    const vars = storeVars({ primary: '#643A1D', accent: '#C99068', on_accent: '#000000' });

    expect(vars['--brand-button-bg']).toBe('#643A1D');
    expect(vars['--brand-button-text']).toBe('#ffffff');
    expect(vars['--brand-on-accent']).toBe('#000000');
  });

  it('a white label the primary can still deepen under keeps white and deepens the fill, as before', () => {
    const vars = storeVars({ primary: '#229879', accent: '#229879', on_accent: '#ffffff' });

    expect(vars['--brand-button-text']).toBe('#ffffff');
    expect(vars['--brand-button-bg']).not.toBe('#229879');
  });

  it('a white label on a fill too light to deepen within the bound flips to black', () => {
    const vars = storeVars({ primary: '#ffe066', accent: '#111111', on_accent: '#ffffff' });

    expect(vars['--brand-button-bg']).toBe('#ffe066');
    expect(vars['--brand-button-text']).toBe('#000000');
    expect(vars['--brand-on-accent']).toBe('#ffffff');
  });
});

describe("the merchant's own button colours", () => {
  it('an explicit button text colour is left alone, even where it does not read', () => {
    const vars = storeVars({ primary: '#1A1B18', accent: '#D9B97A', on_accent: '#1A1B18' }, { button_text: '#1A1B18' });

    expect(vars['--brand-button-text']).toBe('#1A1B18');
    expect(vars['--brand-button-bg']).toBe('#1A1B18');
  });

  it('an explicit button colour AND text colour are both left alone', () => {
    const vars = storeVars({ primary: '#1A1B18', accent: '#D9B97A', on_accent: '#1A1B18' }, { button: '#0000FF', button_text: '#0000FF' });

    expect(vars['--brand-button-bg']).toBe('#0000FF');
    expect(vars['--brand-button-text']).toBe('#0000FF');
  });

  it('an explicit button colour with no text colour gets a label that reads on it', () => {
    const dark = storeVars({ primary: '#ffffff', accent: '#ffffff', on_accent: '#111111' }, { button: '#111111' });
    expect(dark['--brand-button-bg']).toBe('#111111');
    expect(dark['--brand-button-text']).toBe('#ffffff');

    const reads = storeVars({ primary: '#1A1B18', accent: '#D9B97A', on_accent: '#1A1B18' }, { button: '#D9B97A' });
    expect(reads['--brand-button-bg']).toBe('#D9B97A');
    expect(reads['--brand-button-text']).toBe('#1A1B18');
  });
});

describe('accent-filled core blocks', () => {
  it("label the accent fill with the accent's own label, never the button pair's (white on a gold accent would not read)", () => {
    const css = readFileSync(join(__dirname, '..', 'shared-blocks', 'core-blocks.css'), 'utf8');
    const accentFilled = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /background:\s*var\(--brand-button, var\(--brand-accent[,)]/.test(m[2]));

    expect(accentFilled.map((m) => m[1].trim())).toEqual(expect.arrayContaining(['.core-block-button', '.core-block-product-qa__ask-btn', '.core-block-product-qa__submit-btn']));
    for (const [, selector, body] of accentFilled) {
      expect(body, selector.trim()).toContain('color: var(--brand-on-accent, #fff)');
      expect(body, selector.trim()).not.toContain('--brand-button-text');
    }
  });
});
