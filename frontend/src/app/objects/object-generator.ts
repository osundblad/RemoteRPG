/**
 * What the object generator page knows about each kind of object it makes (trees, ponds, pools, tables, statues,
 * buildings, effects): the settings it offers, the map object those settings describe, and how its picture is drawn.
 */

/** Pictures are drawn at twice the board's 70 pixels per square, so they stay sharp when zoomed in. */
export const PX_PER_SQUARE = 140;

export type SettingValue = string | number | boolean;
export type Settings = Record<string, SettingValue>;

interface FieldBase {
  key: string;
  label: string;
  title?: string;
  /** Shown only when this holds for the current settings, e.g. vision in darkness only for darkness. */
  showIf?: (settings: Settings) => boolean;
}

export interface SelectField extends FieldBase {
  type: 'select';
  options: readonly { value: string; label: string }[];
}

export interface NumberField extends FieldBase {
  type: 'number';
  min: number;
  max: number;
  step: number;
}

export interface CheckboxField extends FieldBase {
  type: 'checkbox';
}

export type Field = SelectField | NumberField | CheckboxField;

/** A map object as the generator describes it; the fields of objects.json in the archive (see ObjectImportService). */
export interface ObjectSpec {
  name: string;
  description: string;
  /** In squares. */
  width: number;
  height: number;
  round: boolean;
  /** The object's color, shown where it has no picture. */
  color: string;
  opacity: number;
  blocksVision: boolean;
  /** Darkness: how far a PC sees into it, in squares; null for an ordinary object. */
  visionLimit: number | null;
  /** Whether it has a picture; darkness, for one, is a plain colored shape. */
  image: boolean;
}

export type GeneratorId =
  'tree' | 'pond' | 'stonePool' | 'table' | 'statue' | 'building' | 'effect';

export interface ObjectGenerator {
  id: GeneratorId;
  label: string;
  fields: readonly Field[];
  defaults: Settings;
  spec(settings: Settings): ObjectSpec;
  /**
   * Loads what drawing needs before it can draw synchronously, such as the statue parts' pictures; left out when
   * nothing is needed. Drawing before it has finished leaves those things out. Rejects when something could not be
   * loaded; called again, it tries again.
   */
  prepare?(): Promise<void>;
  /**
   * How many levels of detail it draws, chosen on the generator page and given as the "detail" setting (1 the
   * simplest); left out for one.
   */
  detailLevels?: number;
  /**
   * Draws the picture on a transparent canvas of {@code spec.width × spec.height} squares at
   * {@link PX_PER_SQUARE}; the same settings and seed always draw the same picture.
   */
  draw(ctx: CanvasRenderingContext2D, settings: Settings, seed: number): void;
}

/** The setting as text, or its default when missing. */
export function text(settings: Settings, key: string, otherwise = ''): string {
  const value = settings[key];
  return typeof value === 'string' ? value : otherwise;
}

/** The setting as a number within [min, max], or its default when missing. */
export function number(
  settings: Settings,
  key: string,
  otherwise: number,
  min = -Infinity,
  max = Infinity,
): number {
  const value = settings[key];
  const n = typeof value === 'number' && Number.isFinite(value) ? value : otherwise;
  return Math.max(min, Math.min(max, n));
}

/** The setting as yes or no. */
export function flag(settings: Settings, key: string): boolean {
  return settings[key] === true;
}

/** The label of a select field's chosen option. */
export function optionLabel(field: Field, value: SettingValue): string {
  return field.type === 'select' ? (field.options.find((o) => o.value === value)?.label ?? '') : '';
}

/** A color as {@code #rrggbb} made lighter (amount > 0) or darker (amount < 0), by up to 1. */
export function shade(color: string, amount: number): string {
  const [r, g, b] = channels(color);
  const mix = (c: number) =>
    Math.round(amount >= 0 ? c + (255 - c) * amount : c * (1 + amount))
      .toString(16)
      .padStart(2, '0');
  return `#${mix(r)}${mix(g)}${mix(b)}`;
}

/** A color as {@code rgba(...)} with the given opacity. */
export function rgba(color: string, alpha: number): string {
  const [r, g, b] = channels(color);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** The red, green and blue of {@code #rrggbb}. */
export function channels(color: string): [number, number, number] {
  const hex = color.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) || 0) as [number, number, number];
}

/** A color between two {@code #rrggbb} colors, at t from 0 (the first) to 1 (the second). */
export function mixColors(a: string, b: string, t: number): string {
  const ca = channels(a);
  const cb = channels(b);
  return `#${ca
    .map((c, i) =>
      Math.round(c + (cb[i] - c) * t)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}
