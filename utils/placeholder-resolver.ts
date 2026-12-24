/**
 * Smart placeholder resolver — generates theme-aware SVG data URIs
 * for empty image slots. Keeps vendor stores looking intentional, never broken.
 *
 * Purely visual. Text fallbacks for block content live in the block components.
 *
 * A slot with no picture is a plain tile in the store's own colours with one small outline picture icon in the middle
 * (no label, no grain). Banners and slots much wider than tall keep the tile with the label.
 *
 * The icon tile has no size of its own (no width, height or viewBox on the root): it fills the box it is shown in, and the icon
 * is drawn there in fixed pixels, so it stays small on a 50px grid card and on a 700px product page alike. The <img> that shows it
 * must carry width and height attributes, or a `height: auto` image has no box to fill.
 */

export type PlaceholderVariant = 'photo' | 'banner' | 'card' | 'square';

export interface PlaceholderPalette {
  from: string;
  to: string;
  text: string;
}

export interface PlaceholderContext {
  width: number;
  height: number;
  label?: string;
  sublabel?: string;
  palette?: PlaceholderPalette;
  font?: string;
  variant?: PlaceholderVariant;
}

const NEUTRAL_PALETTE: PlaceholderPalette = {
  from: '#e8e4df',
  to: '#c9c3ba',
  text: '#1a1a1a',
};

const MAX_LABEL_LENGTH = 40;
const MIN_LABEL_DIMENSION = 200;

/** A slot wider than this many times its height keeps the labelled tile, so no icon sits behind a hero heading. */
const MAX_ICON_ASPECT = 1.5;
/** Stroke of the icon's 24-unit drawing; the icon is shown at 1.5x (36px) in a large slot, so the line is about 1.9px there. */
const ICON_STROKE = 1.25;
/** The icon's opacity starts here (percent) and rises in steps of 5 until it reads at ICON_MIN_CONTRAST on both gradient stops. */
const ICON_OPACITY_START = 55;
const ICON_MIN_CONTRAST = 3;

/*
 * The picture icon below is the "image" icon of Lucide (https://lucide.dev), used under its ISC licence:
 *
 * ISC License
 *
 * Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2022 as part of Feather (MIT).
 * All other copyright (c) for Lucide are held by Lucide Contributors 2022.
 *
 * Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby
 * granted, provided that the above copyright notice and this permission notice appear in all copies.
 *
 * THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL
 * IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
 * INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN
 * AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR
 * PERFORMANCE OF THIS SOFTWARE.
 */
const ICON_SHAPES =
  '<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>';

/**
 * Escape a string for safe insertion inside an SVG text node.
 */
function escapeSvgText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Truncate a label if it exceeds the max display length.
 */
function truncateLabel(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length <= MAX_LABEL_LENGTH) return trimmed;
  return `${trimmed.slice(0, MAX_LABEL_LENGTH - 1).trimEnd()}…`;
}

/** The red, green and blue (0..255) of a `#rgb` or `#rrggbb` colour; null for anything else. */
function rgbOf(hex: string): [number, number, number] | null {
  const cleaned = hex.replace('#', '');
  if (!/^([0-9a-f]{3}|[0-9a-f]{6})$/i.test(cleaned)) return null;
  const expanded =
    cleaned.length === 3
      ? cleaned
          .split('')
          .map((c) => c + c)
          .join('')
      : cleaned;
  return [parseInt(expanded.slice(0, 2), 16), parseInt(expanded.slice(2, 4), 16), parseInt(expanded.slice(4, 6), 16)];
}

function luminanceOfRgb([r, g, b]: [number, number, number]): number {
  const channel = (c: number): number => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * channel(r / 255) + 0.7152 * channel(g / 255) + 0.0722 * channel(b / 255);
}

/**
 * Compute relative luminance of a hex color (sRGB → linear → relative luminance).
 * Returns 0..1. Used to decide whether text should be white or black over a gradient.
 */
function relativeLuminance(hex: string): number {
  const rgb = rgbOf(hex);
  return rgb ? luminanceOfRgb(rgb) : 0.5;
}

/**
 * Compute contrast ratio between two colors per WCAG 2.1.
 * Returns a number >= 1. 4.5 is the AA threshold for normal text.
 */
function contrastRatio(fg: string, bg: string): number {
  const fgLum = relativeLuminance(fg);
  const bgLum = relativeLuminance(bg);
  const brighter = Math.max(fgLum, bgLum);
  const darker = Math.min(fgLum, bgLum);
  return (brighter + 0.05) / (darker + 0.05);
}

/**
 * Pick a readable text color over a given gradient. Flips to black/white
 * when contrast is insufficient.
 */
function readableText(requestedText: string, gradientFrom: string, gradientTo: string): string {
  // Average the two gradient stops as the effective background luminance.
  const effectiveBg = relativeLuminance(gradientFrom) * 0.5 + relativeLuminance(gradientTo) * 0.5;

  // Contrast against the effective background midpoint.
  const midLum = effectiveBg;
  const requestedLum = relativeLuminance(requestedText);
  const ratio = (Math.max(midLum, requestedLum) + 0.05) / (Math.min(midLum, requestedLum) + 0.05);

  if (ratio >= 4.5) return requestedText;

  // Pick the color with the highest contrast against the midpoint.
  return midLum > 0.5 ? '#0a0a0a' : '#ffffff';
}

/**
 * The icon's opacity as the string the SVG prints: 0.55 unless that reads under ICON_MIN_CONTRAST on either gradient stop,
 * then the next step of 0.05 that does (1 at most). The icon colour is blended over each stop in whole 0..255 channels, as a
 * browser draws it. A colour that is not `#rgb` or `#rrggbb` keeps the start value.
 */
function iconOpacity(icon: string, from: string, to: string): string {
  const fg = rgbOf(icon);
  const stops = [rgbOf(from), rgbOf(to)];
  const print = (pct: number): string => (pct >= 100 ? '1' : pct % 10 === 0 ? `0.${pct / 10}` : `0.${pct}`);
  if (!fg || stops.some((stop) => !stop)) return print(ICON_OPACITY_START);
  for (let pct = ICON_OPACITY_START; pct < 100; pct += 5) {
    const a = pct / 100;
    const reads = (stops as [number, number, number][]).every((bg) => {
      const blended = bg.map((c, i) => Math.round(c + (fg[i] - c) * a)) as [number, number, number];
      const l1 = luminanceOfRgb(blended);
      const l2 = luminanceOfRgb(bg);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05) >= ICON_MIN_CONTRAST;
    });
    if (reads) return print(pct);
  }
  return print(100);
}

/**
 * The icon tile: the store's gradient and one outline icon, drawn in the box the image is shown in (see the file header).
 * From 100px on both sides the icon is a fixed 36px box in the middle; below that it is 40% of the short side.
 * Opacity sits on the whole icon, not on the stroke, so no dots show where its lines cross.
 */
function iconTileSvg(palette: PlaceholderPalette, iconColor: string): string {
  const opacity = iconOpacity(iconColor, palette.from, palette.to);
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%">',
    '<style>.s{display:none}@media (max-width:99px),(max-height:99px){.l{display:none}.s{display:inline}}</style>',
    `<defs><linearGradient id="g" gradientTransform="rotate(120 0 0)"><stop offset="0%" stop-color="${palette.from}"/><stop offset="100%" stop-color="${palette.to}"/></linearGradient>`,
    `<g id="i" fill="none" stroke="${iconColor}" stroke-width="${ICON_STROKE}" stroke-linecap="round" stroke-linejoin="round">${ICON_SHAPES}</g></defs>`,
    '<rect width="100%" height="100%" fill="url(#g)"/>',
    `<g opacity="${opacity}">`,
    '<svg class="s" width="100%" height="100%" viewBox="-18 -18 60 60"><use href="#i"/></svg>',
    '<svg class="l" x="50%" y="50%" overflow="visible"><use href="#i" transform="scale(1.5) translate(-12 -12)"/></svg>',
    '</g></svg>',
  ].join('');
}

function toDataUri(svg: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/**
 * Generate a theme-aware SVG placeholder and return it as a data URI.
 * Safe to embed inline as an <img src> — no network request, no cache concerns.
 */
export function resolvePlaceholder(ctx: PlaceholderContext): string {
  const width = Math.max(1, Math.round(ctx.width));
  const height = Math.max(1, Math.round(ctx.height));
  const palette = ctx.palette ?? NEUTRAL_PALETTE;
  const font = ctx.font ?? 'system-ui, -apple-system, "Segoe UI", sans-serif';
  const textColor = readableText(palette.text, palette.from, palette.to);

  const minDim = Math.min(width, height);
  const variant = ctx.variant ?? 'photo';
  if (variant !== 'banner' && width <= height * MAX_ICON_ASPECT) return toDataUri(iconTileSvg(palette, textColor));

  const showLabel = minDim >= MIN_LABEL_DIMENSION && !!ctx.label;
  const labelText = ctx.label ? escapeSvgText(truncateLabel(ctx.label)) : '';
  const sublabelText = ctx.sublabel && showLabel ? escapeSvgText(truncateLabel(ctx.sublabel)) : '';

  // Font size scales with the smaller dimension, capped sensibly.
  const fontSize = Math.round(Math.max(14, Math.min(minDim / 12, 48)));
  const sublabelSize = Math.round(fontSize * 0.55);

  // Gradient angle varies by variant for subtle visual difference.
  const gradientAngle =
    variant === 'banner' ? '90 0 0' : variant === 'card' ? '135 0 0' : variant === 'square' ? '45 0 0' : '120 0 0';

  // Subtle noise overlay — low opacity, decorative.
  const noiseId = `n${variant}${width}${height}`.replace(/[^a-z0-9]/gi, '');
  const gradientId = `g${noiseId}`;

  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`);
  parts.push('<defs>');
  parts.push(
    `<linearGradient id="${gradientId}" gradientTransform="rotate(${gradientAngle})"><stop offset="0%" stop-color="${palette.from}"/><stop offset="100%" stop-color="${palette.to}"/></linearGradient>`,
  );
  parts.push(
    `<filter id="${noiseId}"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="2"/><feColorMatrix type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0.08 0"/></filter>`,
  );
  parts.push('</defs>');
  parts.push(`<rect width="${width}" height="${height}" fill="url(#${gradientId})"/>`);
  parts.push(`<rect width="${width}" height="${height}" filter="url(#${noiseId})"/>`);

  if (showLabel) {
    const cx = width / 2;
    const cy = sublabelText ? height / 2 - sublabelSize / 2 : height / 2;
    parts.push(
      `<text x="${cx}" y="${cy}" font-family="${escapeSvgText(font)}" font-size="${fontSize}" font-weight="500" fill="${textColor}" text-anchor="middle" dominant-baseline="middle" letter-spacing="0.02em">${labelText}</text>`,
    );
    if (sublabelText) {
      parts.push(
        `<text x="${cx}" y="${cy + fontSize * 0.9}" font-family="${escapeSvgText(font)}" font-size="${sublabelSize}" font-weight="400" fill="${textColor}" fill-opacity="0.65" text-anchor="middle" dominant-baseline="middle">${sublabelText}</text>`,
      );
    }
  }

  parts.push('</svg>');

  return toDataUri(parts.join(''));
}

/**
 * Exposed for tests. Not part of the public API.
 */
export const __internal = {
  escapeSvgText,
  truncateLabel,
  relativeLuminance,
  contrastRatio,
  readableText,
  NEUTRAL_PALETTE,
  MAX_LABEL_LENGTH,
  MIN_LABEL_DIMENSION,
  MAX_ICON_ASPECT,
  iconOpacity,
};
