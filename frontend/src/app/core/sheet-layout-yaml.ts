import {
  SheetLayout,
  SheetLayoutBase,
  SheetLayoutBox,
  SheetLayoutNode,
  SheetLayoutSize,
} from './models';
import {
  groupOfPart,
  groupPart,
  hasColumns,
  hpOfPart,
  MAX_BLOCK_COLUMNS,
  MAX_FIXED_HEIGHT,
  MAX_FIXED_WIDTH,
  MAX_LAYOUT_DEPTH,
  MAX_LAYOUT_NODES,
  MAX_LAYOUT_TEXT,
  MAX_WEIGHT,
  MIN_FIXED_HEIGHT,
  MIN_FIXED_WIDTH,
  statOfPart,
  STAT_PREFIX,
  valueOfPart,
} from './sheet-layout';

/** The sections as a file names them; {@code hit points} for hp. */
const FILE_NAMES: Record<string, string> = {
  description: 'description',
  stats: 'stats',
  skills: 'skills',
  hp: 'hit points',
  gear: 'gear',
  weapons: 'weapons',
};
const SECTION_OF_NAME = new Map<string, string>([
  ...Object.entries(FILE_NAMES).map(([section, name]) => [name, section] as const),
  ['hp', 'hp'],
]);
const BOX_KEYS = ['row', 'column'] as const;
const TEXT_KEYS = ['heading', 'label', 'note'] as const;
const PLAIN_KINDS = ['spacer', 'divider'] as const;
/** Names a skill group cannot be written as without {@code skills:} before it. */
const RESERVED = new Set([...SECTION_OF_NAME.keys(), ...BOX_KEYS, ...TEXT_KEYS, ...PLAIN_KINDS]);
const LAYOUT_KEYS = ['width', 'weight', 'min width', 'height'];
const BOX_OPTION_KEYS = ['title', 'frame', 'gap', 'align', 'wrap', ...LAYOUT_KEYS];
const PART_OPTION_KEYS = ['columns', 'order', 'hide title', ...LAYOUT_KEYS];
const FRAMES = ['none', 'line', 'filled'];
const GAPS = ['none', 'small', 'normal', 'large'];
const ALIGNS = ['start', 'center', 'end', 'stretch'];

/**
 * A sheet layout as the {@code sheet layout} of a campaign settings file: the components of the sheet one below the
 * other, e.g.
 *
 * <pre>
 * sheet layout:
 *   - row:
 *       - stats: { columns: 2, weight: 2, order: [CON, STR] }
 *       - Combat: { width: 240px }
 *     title: Body
 *     frame: line
 *   - heading: Arms
 *   - weapons: { height: 200px }
 *   - divider
 *   - row: [stat:STR, "value:Damage bonus", hp:Head, spacer]
 * </pre>
 *
 * A part is a section's name (description, stats, skills, hit points, gear, weapons), a skill group's name
 * ({@code skills:} and the name for a group called like a section or a component), or one stat, derived value or hit
 * point row ({@code stat:STR}, {@code value:Damage bonus}, {@code hp:total}, {@code hp:Head}), with its options when it
 * has any: {@code columns} and the stats' {@code order}, and {@code hide title}. Any component has {@code width}
 * ({@code content} or pixels; filling is left out), {@code weight}, {@code min width} and {@code height}
 * ({@code fill} or pixels). A box is its {@code row} or {@code column} list with its {@code title}, {@code frame},
 * {@code gap}, {@code align} and {@code wrap}; a text is its {@code heading}, {@code label} or {@code note}. A sheet that
 * is no plain column is written as its box. Files of the first layouts, with {@code width: 2} for a share and
 * {@code width: auto}, are read too.
 */
export function sheetLayoutToFile(layout: SheetLayout): unknown {
  const options = { ...boxOptions(layout) };
  if (layout.orientation === 'column' && !Object.keys(options).length) {
    return layout.children.map(entryOf);
  }
  return { [layout.orientation]: layout.children.map(entryOf), ...options };
}

function entryOf(node: SheetLayoutNode): unknown {
  const layout = layoutOptions(node);
  switch (node.kind) {
    case 'box':
      return { [node.orientation]: node.children.map(entryOf), ...boxOptions(node), ...layout };
    case 'text':
      return { [node.style ?? 'label']: node.text, ...layout };
    case 'spacer':
    case 'divider':
      return Object.keys(layout).length ? { [node.kind]: layout } : node.kind;
    case 'part': {
      const options = {
        ...(node.columns ? { columns: node.columns } : {}),
        ...(node.order?.length ? { order: node.order } : {}),
        ...(node.hideTitle ? { 'hide title': true } : {}),
        ...layout,
      };
      const name = partName(node.part);
      return Object.keys(options).length ? { [name]: options } : name;
    }
  }
}

function partName(part: string): string {
  const group = groupOfPart(part);
  if (group === null) {
    return FILE_NAMES[part] ?? part;
  }
  return RESERVED.has(group.toLowerCase()) || group.includes(':') ? part : group;
}

function boxOptions(node: SheetLayoutBox): Record<string, unknown> {
  return {
    ...(node.title ? { title: node.title } : {}),
    ...(node.frame && node.frame !== 'none' ? { frame: node.frame } : {}),
    ...(node.gap && node.gap !== 'normal' ? { gap: node.gap } : {}),
    ...(node.align && node.align !== 'start' ? { align: node.align } : {}),
    ...(node.wrap === false ? { wrap: false } : {}),
  };
}

function layoutOptions(node: SheetLayoutNode): Record<string, unknown> {
  return {
    ...(node.width?.mode === 'content' ? { width: 'content' } : {}),
    ...(node.width?.mode === 'fixed' ? { width: `${node.width.value}px` } : {}),
    ...(node.weight && node.weight !== 1 ? { weight: node.weight } : {}),
    ...(node.minWidth !== undefined && node.minWidth !== null
      ? { 'min width': `${node.minWidth}px` }
      : {}),
    ...(node.height?.mode === 'fill' ? { height: 'fill' } : {}),
    ...(node.height?.mode === 'fixed' ? { height: `${node.height.value}px` } : {}),
  };
}

/** The names a file's layout may use: its skill groups and its stats' abbreviations. */
export interface LayoutFileNames {
  groups: readonly string[];
  stats: readonly string[];
}

/**
 * Reads the {@code sheet layout} of a settings file, given the names of the file's skill groups and stats; null when
 * it has none (the default layout). Components get new ids. What cannot be used is left out and named in
 * {@code ignored}: an unknown part, a part placed twice, a bad option, boxes nested too deep, and components beyond the
 * server's limit.
 */
export function sheetLayoutFromFile(
  value: unknown,
  names: LayoutFileNames,
  ignored: string[],
): SheetLayout | null {
  if (value === undefined || value === null) {
    return null;
  }
  const reader = new LayoutReader(names, ignored);
  if (Array.isArray(value)) {
    const children = reader.list(value, 2);
    return children.length
      ? { id: reader.id(), kind: 'box', orientation: 'column', children }
      : null;
  }
  if (isRecord(value) && BOX_KEYS.some((k) => k in value)) {
    const root = reader.entry(value, 1);
    return root?.kind === 'box' && root.children.length ? root : null;
  }
  ignored.push('sheet layout');
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

class LayoutReader {
  private readonly placed = new Set<string>();
  private nodes = 1;
  private next = 1;
  private readonly groups: Map<string, string>;
  private readonly stats: Map<string, string>;

  constructor(
    names: LayoutFileNames,
    private readonly ignored: string[],
  ) {
    this.groups = new Map(names.groups.map((g) => [g.toLowerCase(), g]));
    this.stats = new Map(names.stats.map((s) => [s.toLowerCase(), s]));
  }

  id(): string {
    return `f${this.next++}`;
  }

  list(entries: unknown[], depth: number): SheetLayoutNode[] {
    return entries
      .map((entry) => this.entry(entry, depth))
      .filter((n): n is SheetLayoutNode => n !== null);
  }

  entry(entry: unknown, depth: number): SheetLayoutNode | null {
    if (typeof entry === 'string') {
      return this.named(entry, {});
    }
    if (!isRecord(entry)) {
      this.ignored.push(`sheet layout ${JSON.stringify(entry)}`);
      return null;
    }
    const orientation = BOX_KEYS.find((k) => k in entry);
    if (orientation) {
      return this.box(orientation, entry, depth);
    }
    const style = TEXT_KEYS.find((k) => k in entry);
    if (style) {
      return this.text(style, entry);
    }
    const keys = Object.keys(entry);
    if (keys.length !== 1) {
      this.ignored.push(`sheet layout ${keys.join(' and ')}`);
      return null;
    }
    const options = entry[keys[0]];
    return this.named(keys[0], isRecord(options) ? options : {});
  }

  private box(
    orientation: SheetLayoutBox['orientation'],
    record: Record<string, unknown>,
    depth: number,
  ): SheetLayoutNode | null {
    this.unknownKeys(record, [orientation, ...BOX_OPTION_KEYS], orientation);
    const list = record[orientation];
    if (depth > MAX_LAYOUT_DEPTH || !Array.isArray(list) || !list.length) {
      this.ignored.push(`sheet layout ${orientation}`);
      return null;
    }
    if (!this.count(orientation)) {
      return null;
    }
    const children = this.list(list, depth + 1);
    if (!children.length) {
      return null;
    }
    const title = this.title(record['title']);
    const frame = this.choice(record['frame'], FRAMES, `${orientation} frame`);
    const gap = this.choice(record['gap'], GAPS, `${orientation} gap`);
    const align = this.choice(record['align'], ALIGNS, `${orientation} align`);
    const wrap = record['wrap'];
    if (wrap !== undefined && typeof wrap !== 'boolean') {
      this.ignored.push(`${orientation} wrap ${String(wrap)}`);
    }
    return {
      id: this.id(),
      kind: 'box',
      orientation,
      children,
      ...(title ? { title } : {}),
      ...(frame ? { frame: frame as SheetLayoutBox['frame'] } : {}),
      ...(gap ? { gap: gap as SheetLayoutBox['gap'] } : {}),
      ...(align ? { align: align as SheetLayoutBox['align'] } : {}),
      ...(wrap === false ? { wrap: false } : {}),
      ...this.layout(record, orientation),
    };
  }

  private text(
    style: (typeof TEXT_KEYS)[number],
    record: Record<string, unknown>,
  ): SheetLayoutNode | null {
    this.unknownKeys(record, [style, ...LAYOUT_KEYS], style);
    const words = record[style];
    const said = typeof words === 'string' || typeof words === 'number' ? String(words).trim() : '';
    if (!said || said.length > MAX_LAYOUT_TEXT || !this.count(style)) {
      this.ignored.push(`sheet layout ${style}`);
      return null;
    }
    return { id: this.id(), kind: 'text', text: said, style, ...this.layout(record, style) };
  }

  /** A part, a spacer or a divider by its name, with its options. */
  private named(name: string, options: Record<string, unknown>): SheetLayoutNode | null {
    const trimmed = name.trim();
    const plain = PLAIN_KINDS.find((k) => k === trimmed.toLowerCase());
    if (plain) {
      this.unknownKeys(options, LAYOUT_KEYS, trimmed);
      return this.count(trimmed)
        ? { id: this.id(), kind: plain, ...this.layout(options, trimmed) }
        : null;
    }
    const found = this.partOf(trimmed);
    if (!found || this.placed.has(found.toLowerCase())) {
      this.ignored.push(`sheet layout ${name}`);
      return null;
    }
    if (!this.count(name)) {
      return null;
    }
    this.placed.add(found.toLowerCase());
    this.unknownKeys(options, PART_OPTION_KEYS, name);
    const columns = this.columns(options['columns'], found, name);
    const order = this.order(options['order'], found, name);
    const hide = options['hide title'];
    if (hide !== undefined && typeof hide !== 'boolean') {
      this.ignored.push(`${name} hide title ${String(hide)}`);
    }
    return {
      id: this.id(),
      kind: 'part',
      part: found,
      ...(columns ? { columns } : {}),
      ...(order ? { order } : {}),
      ...(hide === true ? { hideTitle: true } : {}),
      ...this.layout(options, name),
    };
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
    for (const named of [valueOfPart(name), hpOfPart(name)]) {
      if (named !== null) {
        return named.trim() && named.length <= 40 ? name : null;
      }
    }
    const group = this.groups.get(lower.startsWith('skills:') ? lower.slice(7).trim() : lower);
    return group !== undefined ? groupPart(group) : null;
  }

  private columns(value: unknown, found: string, name: string): number | null {
    if (value === undefined) {
      return null;
    }
    if (
      typeof value === 'number' &&
      Number.isInteger(value) &&
      value >= 1 &&
      value <= MAX_BLOCK_COLUMNS &&
      hasColumns(found)
    ) {
      return value;
    }
    this.ignored.push(`${name} columns ${String(value)}`);
    return null;
  }

  /** The stats' order: abbreviations, each once; the server leaves out those the campaign does not have. */
  private order(value: unknown, found: string, name: string): string[] | null {
    if (value === undefined || value === null) {
      return null;
    }
    const list = Array.isArray(value) ? value : null;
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
      .map((a) => String(a).trim())
      .filter((a) => a && !seen.has(a.toLowerCase()) && seen.add(a.toLowerCase()));
    return order.length ? order : null;
  }

  /**
   * Width, weight, min width and height. A width given as a number (a share of the row, in the first layouts) is a
   * weight, and {@code auto} is {@code content}.
   */
  private layout(record: Record<string, unknown>, name: string): Partial<SheetLayoutBase> {
    const read: Record<string, unknown> = {};
    const width = record['width'];
    if (width !== undefined && width !== null && width !== 'fill') {
      if (
        typeof width === 'number' &&
        Number.isInteger(width) &&
        width >= 1 &&
        width <= MAX_WEIGHT
      ) {
        if (width !== 1) {
          read['weight'] = width;
        }
      } else if (width === 'content' || width === 'auto') {
        read['width'] = { mode: 'content' } satisfies SheetLayoutSize;
      } else {
        const px = pixels(width, MIN_FIXED_WIDTH, MAX_FIXED_WIDTH);
        if (px !== null) {
          read['width'] = { mode: 'fixed', value: px } satisfies SheetLayoutSize;
        } else {
          this.ignored.push(`${name} width ${String(width)}`);
        }
      }
    }
    const weight = record['weight'];
    if (weight !== undefined) {
      if (
        typeof weight === 'number' &&
        Number.isInteger(weight) &&
        weight >= 1 &&
        weight <= MAX_WEIGHT
      ) {
        if (weight !== 1) {
          read['weight'] = weight;
        }
      } else {
        this.ignored.push(`${name} weight ${String(weight)}`);
      }
    }
    const least = record['min width'];
    if (least !== undefined) {
      const px = pixels(least, 0, MAX_FIXED_WIDTH);
      if (px !== null) {
        read['minWidth'] = px;
      } else {
        this.ignored.push(`${name} min width ${String(least)}`);
      }
    }
    const height = record['height'];
    if (height !== undefined && height !== null && height !== 'content') {
      if (height === 'fill') {
        read['height'] = { mode: 'fill' } satisfies SheetLayoutSize;
      } else {
        const px = pixels(height, MIN_FIXED_HEIGHT, MAX_FIXED_HEIGHT);
        if (px !== null) {
          read['height'] = { mode: 'fixed', value: px } satisfies SheetLayoutSize;
        } else {
          this.ignored.push(`${name} height ${String(height)}`);
        }
      }
    }
    return read as Partial<SheetLayoutBase>;
  }

  private title(value: unknown): string | null {
    if (value === undefined || value === null) {
      return null;
    }
    const said = typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
    if (!said || said.length > MAX_LAYOUT_TEXT) {
      this.ignored.push(`title ${String(value)}`);
      return null;
    }
    return said;
  }

  private choice(value: unknown, values: readonly string[], what: string): string | null {
    if (value === undefined || value === null) {
      return null;
    }
    if (typeof value === 'string' && values.includes(value)) {
      return value;
    }
    this.ignored.push(`${what} ${String(value)}`);
    return null;
  }

  private unknownKeys(
    record: Record<string, unknown>,
    known: readonly string[],
    name: string,
  ): void {
    for (const key of Object.keys(record).filter((k) => !known.includes(k))) {
      this.ignored.push(`${name} ${key}`);
    }
  }

  /** Counts one more component; false (and named as left out) beyond the server's limit. */
  private count(name: string): boolean {
    if (this.nodes >= MAX_LAYOUT_NODES) {
      this.ignored.push(`sheet layout ${name}`);
      return false;
    }
    this.nodes++;
    return true;
  }
}

/** Pixels written as {@code 240px} (or a plain number), within the bounds; null otherwise. */
function pixels(value: unknown, min: number, max: number): number | null {
  const text = typeof value === 'number' ? String(value) : typeof value === 'string' ? value : '';
  const match = /^(\d+)\s*(px)?$/i.exec(text.trim());
  const px = match ? Number(match[1]) : NaN;
  return px >= min && px <= max ? px : null;
}
