/**
 * What the object generator page knows about each kind of object it makes (trees, ponds, pools, furniture, statues,
 * buildings, stairs, effects): the settings it offers, the map object those settings describe, and how its picture is
 * drawn.
 */
import type { IconName } from '../ui/icons';
import type { Stairs, WallCap, WallKind, WallThickness } from '../core/models';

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
  /**
   * The group the field is shown in, folded away until opened, with the other fields of the group; left out for the
   * fields shown as they are, in no group.
   */
  group?: string;
  /**
   * Whether it is one of the settings that say what is made (its kind, shape and size), shown above the others and
   * never picked at random, in a generator that offers {@link ObjectGenerator.randomizable Randomize}.
   */
  fixed?: boolean;
  /** Whether a {@link fixed} field stands on the first line, with the others that are, above the rest of them. */
  leading?: boolean;
  /** Whether it stands above the picture, rather than among the settings: it says which view of the object is shown. */
  abovePicture?: boolean;
  /**
   * Whether it starts a line of the settings, so that it stays beside the field after it (a tag and where it is
   * written) however many fit on a line.
   */
  newLine?: boolean;
}

/**
 * A choice of a {@link SelectField}: {@code about} says what it is for, shown while it is the one chosen, under the
 * picture; {@code icon} pictures it (a field whose choices have icons is chosen from a menu showing them); it is
 * offered only while {@code showIf} holds, if given.
 */
export interface SelectOption {
  value: string;
  label: string;
  about?: string;
  icon?: IconName;
  showIf?: (settings: Settings) => boolean;
}

export interface SelectField extends FieldBase {
  type: 'select';
  options: readonly SelectOption[];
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

/**
 * A number from {@code min} to {@code max} chosen on a slider beside the preview, sliding freely between its two named
 * ends, {@code bottom} the least and {@code top} the most.
 */
export interface SliderField extends FieldBase {
  type: 'slider';
  min: number;
  max: number;
  bottom: string;
  top: string;
}

/** A color, as {@code #rrggbb}. */
export interface ColorField extends FieldBase {
  type: 'color';
}

/** A short text typed in, such as a label drawn on the object; empty for none. */
export interface TextField extends FieldBase {
  type: 'text';
  /** The most characters it takes. */
  maxLength: number;
}

export type Field =
  SelectField | NumberField | CheckboxField | SliderField | ColorField | TextField;

/** The setting of an object that walls off the PCs' sight: with fog of war, they cannot see past it. */
export const BLOCKS_VISION_FIELD: CheckboxField = {
  key: 'blocksVision',
  label: 'Blocks vision',
  type: 'checkbox',
  title: 'With fog of war, the PCs cannot see past it',
};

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
  /**
   * Whether it has a picture beneath the tokens; darkness, for one, is a plain colored shape, and a tree whose crown
   * is over the tokens has only that picture.
   */
  image: boolean;
  /** Whether it has a picture over the tokens, such as a tree's crown or a house's roof (see {@link ObjectGenerator.drawOverhead}). */
  overhead: boolean;
  /** Where it leads as stairs, by the tags written on it; left out by all but stairs with a tag. */
  stairs?: Stairs;
}

/** Which of an object's pictures: the one beneath the tokens, or the one over them. */
export type PicturePart = 'ground' | 'overhead';

/**
 * A map wall that belongs to the object, such as a house's wall, door or window: from (x1, y1) to (x2, y2) in squares
 * from the object's center, right and down, before it is turned. {@code open} is whether a door or window starts open.
 */
export interface ObjectWall {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind: WallKind;
  open: boolean;
  /** The color it is drawn in on the map (#rrggbb); the default look without it. */
  color?: string;
  /** How thick it is drawn on the map; thin without it. */
  thickness?: WallThickness;
  /** How its ends are drawn on the map; round without it. */
  cap?: WallCap;
}

export type GeneratorId =
  | 'tree'
  | 'ezTree'
  | 'stone'
  | 'pond'
  | 'stonePool'
  // Drawn within Furniture, without a tab of its own; saved data from before that has it.
  | 'table'
  | 'furniture'
  | 'statue'
  | 'building'
  | 'stairs'
  | 'effect'
  | 'misc';

export interface ObjectGenerator {
  id: GeneratorId;
  label: string;
  fields: readonly Field[];
  defaults: Settings;
  /**
   * The map object the settings describe. The seed is the design's, for those whose size depends on it (a broken
   * chair's parts lie past it, each design's its own way); without it, the size the object has whole.
   */
  spec(settings: Settings, seed?: number): ObjectSpec;
  /**
   * Loads what drawing needs before it can draw synchronously, such as the statue parts' pictures; left out when
   * nothing is needed. Drawing before it has finished leaves those things out. Rejects when something could not be
   * loaded; called again, it tries again.
   */
  prepare?(): Promise<void>;
  /**
   * The settings after {@code key} was changed to what {@code settings} has: with the settings that follow from it
   * changed too (such as a preset's values when the preset is picked); left out by generators whose settings stand
   * alone.
   */
  adjust?(key: string, settings: Settings): Settings;
  /**
   * The fewest squares across the preview shows (at its first zoom), so a small object is seen at its size among the
   * board's squares rather than filling the preview; a ×2 zoom then shows half as many. Left out, the preview fits the
   * object.
   */
  previewSquares?: number;
  /**
   * Whether the page offers Randomize for it: every setting not {@link FieldBase.fixed fixed} and not locked by the
   * person making it picked at random. Left out by generators without it.
   */
  randomizable?: boolean;
  /**
   * How many levels of detail it draws, chosen on the generator page and given as the "detail" setting (1 the
   * simplest); left out for one.
   */
  detailLevels?: number;
  /**
   * Draws the picture beneath the tokens on a transparent canvas of {@code spec.width × spec.height} squares at
   * {@link PX_PER_SQUARE}; the same settings and seed always draw the same picture. Not called when the spec has no
   * {@link ObjectSpec.image}.
   */
  draw(ctx: CanvasRenderingContext2D, settings: Settings, seed: number): void;
  /**
   * Draws the picture over the tokens, on a canvas like {@link draw}'s, when the spec has {@link ObjectSpec.overhead};
   * left out by generators that never have one.
   */
  drawOverhead?(ctx: CanvasRenderingContext2D, settings: Settings, seed: number): void;
  /**
   * The map walls that come with the object, where its picture shows them (the same settings and seed always give
   * the same ones); left out by generators whose objects bring none.
   */
  walls?(settings: Settings, seed: number): ObjectWall[];
}

/** Draws the item's picture beneath or over the tokens, as its generator does. */
export function drawPart(
  generator: ObjectGenerator,
  part: PicturePart,
  ctx: CanvasRenderingContext2D,
  settings: Settings,
  seed: number,
): void {
  if (part === 'overhead') {
    generator.drawOverhead?.(ctx, settings, seed);
  } else {
    generator.draw(ctx, settings, seed);
  }
}

/** The setting as text, or its default when missing. */
export function text(settings: Settings, key: string, otherwise = ''): string {
  const value = settings[key];
  return typeof value === 'string' ? value : otherwise;
}

/** The setting as a {@code #rrggbb} color, or {@code otherwise}. */
export function color(settings: Settings, key: string, otherwise: string): string {
  const value = text(settings, key);
  return /^#[0-9a-f]{6}$/i.test(value) ? value : otherwise;
}

/** The setting as a number within [min, max], or its default when missing (see {@link numberSetting}). */
function number(
  settings: Settings,
  key: string,
  otherwise: number,
  min: number,
  max: number,
): number {
  const value = settings[key];
  const n = typeof value === 'number' && Number.isFinite(value) ? value : otherwise;
  return Math.max(min, Math.min(max, n));
}

/** The setting as yes or no. */
export function flag(settings: Settings, key: string): boolean {
  return settings[key] === true;
}

/**
 * The generator's number setting {@code key} within the bounds of its field, or the generator's default when missing:
 * the field states the limits once, for the form, the object and its picture alike.
 */
export function numberSetting(generator: ObjectGenerator, key: string, settings: Settings): number {
  const field = generator.fields.find((f) => f.key === key);
  const otherwise = generator.defaults[key];
  if ((field?.type !== 'number' && field?.type !== 'slider') || typeof otherwise !== 'number') {
    throw new Error(`The ${generator.id} generator has no number setting ${key}`);
  }
  return number(settings, key, otherwise, field.min, field.max);
}

/**
 * The level of detail to draw with: the "detail" setting the generator page gives, from 1 to the generator's
 * {@link ObjectGenerator.detailLevels}, the most detailed when missing.
 */
export function detailLevel(generator: ObjectGenerator, settings: Settings): number {
  const levels = generator.detailLevels ?? 1;
  return Math.round(number(settings, 'detail', levels, 1, levels));
}

/** What sets one generator's objects apart; {@link baseSpec} fills in the rest. */
export type SpecParts = Pick<ObjectSpec, 'name' | 'width' | 'height' | 'color'> &
  Partial<
    Pick<
      ObjectSpec,
      'round' | 'opacity' | 'blocksVision' | 'visionLimit' | 'image' | 'overhead' | 'stairs'
    >
  >;

/**
 * The map object a generator describes, named with a capital first letter and without a description; unless the
 * parts say otherwise, a solid rectangle with a picture beneath the tokens and none over them, that neither blocks
 * vision nor is darkness. The fields keep the order objects.json has always had them in.
 */
export function baseSpec(parts: SpecParts): ObjectSpec {
  return {
    name: parts.name.charAt(0).toUpperCase() + parts.name.slice(1),
    description: '',
    width: parts.width,
    height: parts.height,
    round: parts.round ?? false,
    color: parts.color,
    opacity: parts.opacity ?? 1,
    blocksVision: parts.blocksVision ?? false,
    visionLimit: parts.visionLimit ?? null,
    image: parts.image ?? true,
    overhead: parts.overhead ?? false,
    ...(parts.stairs ? { stairs: parts.stairs } : {}),
  };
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

/** A value for the field picked at random within its bounds and choices, by {@code rand} (from 0 to 1). */
export function randomSetting(field: Field, rand: () => number): SettingValue {
  switch (field.type) {
    case 'select':
      return field.options[
        Math.min(field.options.length - 1, Math.floor(rand() * field.options.length))
      ].value;
    case 'checkbox':
      return rand() < 0.5;
    case 'number': {
      const steps = Math.round((field.max - field.min) / field.step);
      const value = field.min + Math.min(steps, Math.floor(rand() * (steps + 1))) * field.step;
      // Rounded to the step's decimals, so 0.1 steps give 0.3 and not 0.30000000000000004.
      const decimals = (String(field.step).split('.')[1] ?? '').length;
      return Number(value.toFixed(decimals));
    }
    case 'slider':
      return Number((field.min + rand() * (field.max - field.min)).toFixed(2));
    case 'color':
      return `#${Math.floor(rand() * 0x1000000)
        .toString(16)
        .padStart(6, '0')}`;
    case 'text':
      // Words are not made up at random: a text picked at random is none.
      return '';
  }
}

/**
 * The settings with every field of the generator picked at random, but those that are {@link FieldBase.fixed fixed}
 * and those {@code locked} (by key).
 */
export function randomized(
  generator: ObjectGenerator,
  settings: Settings,
  locked: ReadonlySet<string>,
  rand: () => number,
): Settings {
  const next = { ...settings };
  for (const field of generator.fields) {
    if (!field.fixed && !locked.has(field.key)) {
      next[field.key] = randomSetting(field, rand);
    }
  }
  return next;
}
