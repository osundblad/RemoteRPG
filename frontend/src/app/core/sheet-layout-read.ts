import {
  SheetLayoutBase,
  SheetLayoutSize,
  StatModifierStyle,
  PartLook,
  ValueAlign,
} from './models';
import {
  FIELD_PREFIX,
  resourceOfPart,
  fieldOfPart,
  groupPart,
  hasChangedValues,
  hasColumns,
  hpOfPart,
  isNamedValue,
  looksOf,
  MAX_BLOCK_COLUMNS,
  MAX_FIXED_HEIGHT,
  MAX_FIXED_WIDTH,
  MAX_LAYOUT_NODES,
  MAX_BOX_NAME,
  MAX_LAYOUT_TEXT,
  MAX_PART_LABEL,
  MAX_WEIGHT,
  MIN_FIXED_HEIGHT,
  MIN_FIXED_WIDTH,
  STAT_PREFIX,
  statOfPart,
  valueOfPart,
} from './sheet-layout';
import { textOf } from './plain-values';

/** The names a layout file may use: its campaign's skill groups and its stats' abbreviations. */
export interface LayoutFileNames {
  groups: readonly string[];
  stats: readonly string[];
}

/** An attribute's part in files; {@code field:} as older files have it is read too. */
export const ATTRIBUTE_PREFIX = 'attribute:';

/** The sections as files name them; {@code attributes} for fields and {@code hit points} for hp. */
export const FILE_NAMES: Record<string, string> = {
  fields: 'attributes',
  description: 'description',
  stats: 'stats',
  skills: 'skills',
  hp: 'hit points',
  resources: 'resources',
  gear: 'gear',
  weapons: 'weapons',
};
export const SECTION_OF_NAME = new Map<string, string>([
  ...Object.entries(FILE_NAMES).map(([section, name]) => [name, section] as const),
  ['hp', 'hp'],
  // what files called the attributes before
  ['fields', 'fields'],
]);
export const FRAMES = ['none', 'line', 'filled'];
export const GAPS = ['none', 'small', 'normal', 'large'];
export const ALIGNS = ['start', 'center', 'end', 'stretch'];
export const VALUE_ALIGNS = ['left', 'right', 'below'];
/** How a changed value is shown, as files write it: {@code StatModifierStyle} in lower case. */
export const CHANGED_VALUES = ['delta', 'struck', 'chevron'];

/**
 * What a reader of layout files checks: each part is one the campaign has and is
 * placed once, the server's limits on components, item columns, the stats' order, pixels, titles and choices. What
 * cannot be used is named in {@code ignored}; new components get ids of their own.
 */
export class LayoutChecks {
  private readonly placed = new Set<string>();
  private nodes = 1;
  private next = 1;
  private readonly groups: Map<string, string>;
  private readonly stats: Map<string, string>;

  constructor(
    names: LayoutFileNames,
    protected readonly ignored: string[],
  ) {
    this.groups = new Map(names.groups.map((g) => [g.toLowerCase(), g]));
    this.stats = new Map(names.stats.map((s) => [s.toLowerCase(), s]));
  }

  /** A new component's id. */
  id(): string {
    return `f${this.next++}`;
  }

  /** Counts one more component; false (and named as left out) beyond the server's limit. */
  protected count(name: string): boolean {
    if (this.nodes >= MAX_LAYOUT_NODES) {
      this.ignored.push(`sheet layout ${name}`);
      return false;
    }
    this.nodes++;
    return true;
  }

  /**
   * The part a name places (a section's file name, a skill group's name, {@code stat:}, {@code value:},
   * {@code hp:}, {@code attribute:} or {@code resource:}), counted and taken as placed; null (and named as left out) for one the campaign does not have, one
   * placed already, or one beyond the limit.
   */
  protected takePart(name: string): string | null {
    const found = this.partOf(name.trim());
    if (!found || this.placed.has(found.toLowerCase())) {
      this.ignored.push(`sheet layout ${name}`);
      return null;
    }
    if (!this.count(name)) {
      return null;
    }
    this.placed.add(found.toLowerCase());
    return found;
  }

  private partOf(name: string): string | null {
    const lower = name.toLowerCase();
    const section = SECTION_OF_NAME.get(lower);
    if (section) {
      return section;
    }
    const stat = statOfPart(lower);
    if (stat !== null) {
      const known = this.stats.get(stat.trim());
      return known ? STAT_PREFIX + known : null;
    }
    if (lower.startsWith(ATTRIBUTE_PREFIX)) {
      const key = name.slice(ATTRIBUTE_PREFIX.length).trim();
      return key && key.length <= 40 ? FIELD_PREFIX + key : null;
    }
    for (const named of [
      valueOfPart(name),
      hpOfPart(name),
      fieldOfPart(name),
      resourceOfPart(name),
    ]) {
      if (named !== null) {
        return named.trim() && named.length <= 40 ? name : null;
      }
    }
    const group = this.groups.get(lower.startsWith('skills:') ? lower.slice(7).trim() : lower);
    return group !== undefined ? groupPart(group) : null;
  }

  /** A part's item columns, 1 to the limit, for the parts that have them. */
  protected columns(
    value: number | undefined,
    found: string,
    name: string,
    shown: unknown,
  ): number | null {
    if (value === undefined) {
      return null;
    }
    if (Number.isInteger(value) && value >= 1 && value <= MAX_BLOCK_COLUMNS && hasColumns(found)) {
      return value;
    }
    this.ignored.push(`${name} columns ${textOf(shown)}`);
    return null;
  }

  /** The stats' order: abbreviations, each once (the server leaves out those the campaign does not have). */
  protected order(list: readonly unknown[] | null, found: string, name: string): string[] | null {
    if (
      found !== 'stats' ||
      !list ||
      !list.every((a) => typeof a === 'string' || typeof a === 'number')
    ) {
      this.ignored.push(`${name} order`);
      return null;
    }
    const seen = new Set<string>();
    const order = list
      .map((a) => textOf(a).trim())
      .filter((a) => a && !seen.has(a.toLowerCase()) && seen.add(a.toLowerCase()));
    return order.length ? order : null;
  }

  /** A box's title: some words, within the limit. */
  protected title(value: unknown): string | null {
    return this.shortWords(value, MAX_LAYOUT_TEXT, 'title');
  }

  /** A box's name, what the designer's outline calls it: some words, within the limit. */
  protected boxName(value: unknown): string | null {
    return this.shortWords(value, MAX_BOX_NAME, 'name');
  }

  /** The display name of a derived value or attribute: some words, within the limit. */
  protected label(value: unknown, found: string, name: string): string | null {
    if (value !== undefined && value !== null && !isNamedValue(found)) {
      this.ignored.push(`${name} label ${textOf(value)}`);
      return null;
    }
    return this.shortWords(value, MAX_PART_LABEL, `${name} label`);
  }

  /** Where the value of a derived value or attribute is; null for the right, the usual. */
  protected valueAlign(value: unknown, found: string, name: string): ValueAlign | null {
    const align = this.choice(
      value,
      isNamedValue(found) ? VALUE_ALIGNS : [],
      `${name} value align`,
    );
    return align === 'right' ? null : (align as ValueAlign | null);
  }

  /** How the part looks; null for its usual look (the first of its looks), and on a part without looks. */
  protected look(value: unknown, found: string, name: string): PartLook | null {
    const looks = looksOf(found);
    const look = this.choice(value, looks, `${name} look`);
    return look === looks[0] ? null : (look as PartLook | null);
  }

  /** How a part shows its changed values; null for as the campaign shows them, and on a part without such values. */
  protected changedValues(value: unknown, found: string, name: string): StatModifierStyle | null {
    const style = this.choice(
      value,
      hasChangedValues(found) ? CHANGED_VALUES : [],
      `${name} changed values`,
    );
    return style === null ? null : (style.toUpperCase() as StatModifierStyle);
  }

  /** A component's words (a title, name or label), within {@code most}; anything else is named as left out. */
  private shortWords(value: unknown, most: number, what: string): string | null {
    if (value === undefined || value === null) {
      return null;
    }
    const said = typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
    if (!said || said.length > most) {
      this.ignored.push(`${what} ${textOf(value)}`);
      return null;
    }
    return said;
  }

  /** One of {@code values}, or null (and named as left out) for anything else. */
  protected choice(value: unknown, values: readonly string[], what: string): string | null {
    if (value === undefined || value === null) {
      return null;
    }
    if (typeof value === 'string' && values.includes(value)) {
      return value;
    }
    this.ignored.push(`${what} ${textOf(value)}`);
    return null;
  }

  /** A weight, 1 to the limit; null for 1 (the usual) and for anything else, which is named. */
  protected weight(value: number, name: string, shown: unknown): number | null {
    if (Number.isInteger(value) && value >= 1 && value <= MAX_WEIGHT) {
      return value === 1 ? null : value;
    }
    this.ignored.push(`${name} weight ${textOf(shown)}`);
    return null;
  }

  /** A fixed width, a minimum width or a fixed height in pixels, within the server's bounds. */
  protected size(
    what: 'width' | 'min width' | 'height',
    value: unknown,
    name: string,
  ): number | null {
    const [min, max] =
      what === 'height'
        ? [MIN_FIXED_HEIGHT, MAX_FIXED_HEIGHT]
        : what === 'min width'
          ? [0, MAX_FIXED_WIDTH]
          : [MIN_FIXED_WIDTH, MAX_FIXED_WIDTH];
    const px = pixels(value, min, max);
    if (px === null) {
      this.ignored.push(`${name} ${what} ${textOf(value)}`);
    }
    return px;
  }

  /** The words of a text: some, within the limit. */
  protected words(value: unknown): string {
    const said = typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
    return said.length <= MAX_LAYOUT_TEXT ? said : '';
  }
}

/** A fixed size of a component. */
export function fixedSize(value: number): SheetLayoutSize {
  return { mode: 'fixed', value };
}

/** Pixels written as {@code 240px} or a plain number, within the bounds; null otherwise. */
export function pixels(value: unknown, min: number, max: number): number | null {
  const text = typeof value === 'number' ? String(value) : typeof value === 'string' ? value : '';
  const match = /^(\d+)\s*(px)?$/i.exec(text.trim());
  const px = match ? Number(match[1]) : NaN;
  return px >= min && px <= max ? px : null;
}

/** The layout attributes a reader found, to spread into a component. */
export type LayoutRead = Partial<SheetLayoutBase>;
