import { clamp } from '../core/clamp';

/*
 * Colors as the board keeps them: #rrggbb, or #rrggbbaa when see-through.
 */

/** Parses "#rrggbb" or "#rrggbbaa" into a numeric color and an alpha in 0..1. */
export function parseColor(hex: string): { color: number; alpha: number } {
  const match = /^#([0-9a-fA-F]{6})([0-9a-fA-F]{2})?$/.exec(hex);
  if (!match) {
    return { color: 0xffffff, alpha: 1 };
  }
  return {
    color: parseInt(match[1], 16),
    alpha: match[2] ? parseInt(match[2], 16) / 255 : 1,
  };
}

/** How bright a #rrggbb color looks, from 0 (black) to 1 (white), as the server works it out. */
export function brightness(hex: string): number {
  const { color } = parseColor(hex);
  return (0.299 * (color >> 16) + 0.587 * ((color >> 8) & 0xff) + 0.114 * (color & 0xff)) / 255;
}

/**
 * A {@code #rrggbb} color as a number; of a see-through {@code #rrggbbaa} one, its color without the alpha. Unlike
 * {@link parseColor} it does not check the color: it reads whatever stands where the six digits should.
 */
export function colorNumber(color: string): number {
  return parseInt(color.slice(1, 7), 16);
}

/** How opaque a {@code #rrggbb} or {@code #rrggbbaa} color is, 0 (wholly see-through) to 1. */
export function colorAlpha(color: string): number {
  return color.length === 9 ? parseInt(color.slice(7, 9), 16) / 255 : 1;
}

/**
 * A #rrggbb color with the given opacity (0 to 1, a value outside kept to it): unchanged when solid, else with an
 * alpha byte. The color picker's form of a color.
 */
export function withAlpha(solid: string, opacity: number): string {
  const byte = Math.round(clamp(opacity, 0, 1) * 255);
  return byte === 255 ? solid : solid + byte.toString(16).padStart(2, '0');
}

/**
 * A #rrggbb color with an alpha byte for {@code alpha} (0 to 1) always added, also when it is solid (ff), and the
 * alpha not kept to 0 to 1; for a canvas's colors, which take either form.
 */
export function withAlphaByte(color: string, alpha: number): string {
  return (
    color +
    Math.round(alpha * 255)
      .toString(16)
      .padStart(2, '0')
  );
}

/**
 * The color without its transparency: #rrggbb for #rrggbbaa, anything else as it is. Color boxes (the global
 * {@code .color-box} class) show it in their top right half.
 */
export function solidColor(color: string): string {
  return /^#[0-9a-fA-F]{8}$/.test(color) ? color.slice(0, 7) : color;
}
