/**
 * Smart placeholder resolver — generates theme-aware SVG data URIs
 * for empty image slots. Keeps vendor stores looking intentional, never broken.
 *
 * Purely visual. Text fallbacks for block content live in the block components.
 *
 * A slot with no picture is a plain tile in the store's own colours with one outline picture icon in the middle
 * (no label, no grain). Banners and slots much wider than tall keep the tile with the label.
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
/** The icon is this share of the slot's short side, or the larger share when the short side is `SMALL_SLOT` or less. */
const ICON_SHARE = 0.2;
const ICON_SHARE_SMALL = 0.4;
const SMALL_SLOT = 200;
const ICON_OPACITY = 0.55;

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

/** Two decimals, so the drawing is the same string in the kit and in the Ruby port. */
function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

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

/**
 * Compute relative luminance of a hex color (sRGB → linear → relative luminance).
 * Returns 0..1. Used to decide whether text should be white or black over a gradient.
 */
function relativeLuminance(hex: string): number {
  const cleaned = hex.replace('#', '');
  if (cleaned.length !== 3 && cleaned.length !== 6) return 0.5;
  const expanded =
    cleaned.length === 3
      ? cleaned
          .split('')
          .map((c) => c + c)
          .join('')
      : cleaned;

  const r = parseInt(expanded.slice(0, 2), 16) / 255;
  const g = parseInt(expanded.slice(2, 4), 16) / 255;
  const b = parseInt(expanded.slice(4, 6), 16) / 255;

  const channel = (c: number): number => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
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
  const iconTile = variant !== 'banner' && width <= height * MAX_ICON_ASPECT;
  const showLabel = minDim >= MIN_LABEL_DIMENSION && !!ctx.label;
  const labelText = ctx.label ? escapeSvgText(truncateLabel(ctx.label)) : '';
  const sublabelText = ctx.sublabel && showLabel ? escapeSvgText(truncateLabel(ctx.sublabel)) : '';

  // Font size scales with the smaller dimension, capped sensibly.
  const fontSize = Math.round(Math.max(14, Math.min(minDim / 12, 48)));
  const sublabelSize = Math.round(fontSize * 0.55);

  // Gradient angle varies by variant for subtle visual difference.
  const gradientAngle =
    variant === 'banner' ? '90 0 0' : variant === 'card' ? '135 0 0' : variant === 'square' ? '45 0 0' : '120 0 0';

  // Subtle noise overlay — low opacity, decorative. Only the labelled tile (banners, wide slots) carries it.
  const noiseId = `n${variant}${width}${height}`.replace(/[^a-z0-9]/gi, '');
  const gradientId = `g${noiseId}`;

  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`);
  parts.push('<defs>');
  parts.push(
    `<linearGradient id="${gradientId}" gradientTransform="rotate(${gradientAngle})"><stop offset="0%" stop-color="${palette.from}"/><stop offset="100%" stop-color="${palette.to}"/></linearGradient>`,
  );
  if (!iconTile) {
    parts.push(
      `<filter id="${noiseId}"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="2"/><feColorMatrix type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0.08 0"/></filter>`,
    );
  }
  parts.push('</defs>');
  parts.push(`<rect width="${width}" height="${height}" fill="url(#${gradientId})"/>`);

  if (iconTile) {
    // Opacity sits on the whole icon, not on the stroke, so no dots show where its lines cross.
    const size = round2(minDim * (minDim <= SMALL_SLOT ? ICON_SHARE_SMALL : ICON_SHARE));
    const x = round2((width - size) / 2);
    const y = round2((height - size) / 2);
    parts.push(
      `<g opacity="${ICON_OPACITY}"><svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${textColor}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${ICON_SHAPES}</svg></g>`,
    );
  } else {
    parts.push(`<rect width="${width}" height="${height}" filter="url(#${noiseId})"/>`);
  }

  if (!iconTile && showLabel) {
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

  const svg = parts.join('');
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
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
  ICON_OPACITY,
};
