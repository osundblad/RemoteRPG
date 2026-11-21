import {
  SheetLayout,
  SheetLayoutBlock,
  SheetLayoutGroup,
  SheetLayoutNode,
  SheetLayoutSize,
} from './models';
import {
  block,
  groupOfPart,
  groupPart,
  hasColumns,
  MAX_BLOCK_COLUMNS,
  MAX_FIXED_WIDTH,
  MAX_LAYOUT_DEPTH,
  MAX_LAYOUT_NODES,
  MAX_SHARE,
  MIN_FIXED_WIDTH,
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
  ...Object.entries(FILE_NAMES).map(([part, name]) => [name, part] as const),
  ['hp', 'hp'],
]);
const GROUP_KEYS = ['row', 'column'];
const OPTION_KEYS = ['columns', 'width', 'order'];

/**
 * A sheet layout as the {@code sheet layout} of a campaign settings file: its rows and blocks one below the other, e.g.
 *
 * <pre>
 * sheet layout:
 *   - row:
 *       - stats: { columns: 2, width: 2, order: [CON, STR] }
 *       - Combat: { width: 240px }
 *   - weapons
 *   - row: [hit points, gear]
 * </pre>
 *
 * A block is its section's name (description, stats, skills, hit points, gear, weapons) or its skill group's name, with
 * its options when it has any: {@code columns} for its items and {@code width} in a row, a share of the row (a number),
 * {@code auto} or pixels ({@code 240px}); the stats' {@code order} lists abbreviations, the rest after them. A row or column with a width has it next to its list. A skill group called
 * as a section is {@code skills:} and its name.
 */
export function sheetLayoutToFile(layout: SheetLayout): unknown[] {
  return layout.children.map(entryOf);
}

function entryOf(node: SheetLayoutNode): unknown {
  const width = widthText(node.size);
  if (node.kind === 'block') {
    const name = partName(node.part);
    const options = {
      ...(node.columns ? { columns: node.columns } : {}),
      ...(width !== null ? { width } : {}),
      ...(node.order?.length ? { order: node.order } : {}),
    };
    return Object.keys(options).length ? { [name]: options } : name;
  }
  return { [node.kind]: node.children.map(entryOf), ...(width !== null ? { width } : {}) };
}

function partName(part: string): string {
  const group = groupOfPart(part);
  if (group === null) {
    return FILE_NAMES[part] ?? part;
  }
  return SECTION_OF_NAME.has(group.toLowerCase()) ? part : group;
}

function widthText(size: SheetLayoutSize | null | undefined): string | number | null {
  switch (size?.mode) {
    case 'auto':
      return 'auto';
    case 'fixed':
      return `${size.value}px`;
    case 'share':
      return size.value && size.value !== 1 ? size.value : null;
    default:
      return null;
  }
}

/**
 * Reads the {@code sheet layout} of a settings file, given the names of the file's skill groups; null when it has
 * none (the default layout). What cannot be used is left out and named in {@code ignored}: an unknown part, a part
 * placed twice, a bad option, rows and columns nested too deep or beyond the server's limit of entries.
 */
export function sheetLayoutFromFile(
  value: unknown,
  groupNames: readonly string[],
  ignored: string[],
): SheetLayout | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (!Array.isArray(value)) {
    ignored.push('sheet layout');
    return null;
  }
  const reader = new LayoutReader(groupNames, ignored);
  const children = reader.list(value, 2);
  return children.length ? { kind: 'column', children } : null;
}

class LayoutReader {
  private readonly placed = new Set<string>();
  private nodes = 1;
  private readonly groups: Map<string, string>;

  constructor(
    groupNames: readonly string[],
    private readonly ignored: string[],
  ) {
    this.groups = new Map(groupNames.map((g) => [g.toLowerCase(), g]));
  }

  list(entries: unknown[], depth: number): SheetLayoutNode[] {
    return entries
      .map((entry) => this.entry(entry, depth))
      .filter((n): n is SheetLayoutNode => n !== null);
  }

  private entry(entry: unknown, depth: number): SheetLayoutNode | null {
    if (typeof entry === 'string') {
      return this.block(entry, {});
    }
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      this.ignored.push(`sheet layout ${JSON.stringify(entry)}`);
      return null;
    }
    const record = entry as Record<string, unknown>;
    const kind = GROUP_KEYS.find((k) => k in record);
    if (kind) {
      return this.group(kind as SheetLayoutGroup['kind'], record, depth);
    }
    const keys = Object.keys(record);
    if (keys.length !== 1) {
      this.ignored.push(`sheet layout ${keys.join(' and ')}`);
      return null;
    }
    const options = record[keys[0]];
    return this.block(keys[0], options && typeof options === 'object' ? options : {});
  }

  private group(
    kind: SheetLayoutGroup['kind'],
    record: Record<string, unknown>,
    depth: number,
  ): SheetLayoutNode | null {
    for (const key of Object.keys(record).filter((k) => k !== kind && k !== 'width')) {
      this.ignored.push(`sheet layout ${kind} ${key}`);
    }
    const list = record[kind];
    if (depth > MAX_LAYOUT_DEPTH || !Array.isArray(list) || !list.length) {
      this.ignored.push(`sheet layout ${kind}`);
      return null;
    }
    if (!this.count(kind)) {
      return null;
    }
    const children = this.list(list, depth + 1);
    if (!children.length) {
      return null;
    }
    const size = this.size(record['width'], kind);
    return { kind, children, ...(size ? { size } : {}) };
  }

  private block(name: string, options: object): SheetLayoutBlock | null {
    const part = this.partOf(name.trim());
    if (!part || this.placed.has(part)) {
      this.ignored.push(`sheet layout ${name}`);
      return null;
    }
    if (!this.count(name)) {
      return null;
    }
    this.placed.add(part);
    const record = options as Record<string, unknown>;
    for (const key of Object.keys(record).filter((k) => !OPTION_KEYS.includes(k))) {
      this.ignored.push(`${name} ${key}`);
    }
    let columns: number | null = null;
    if (record['columns'] !== undefined) {
      const n = record['columns'];
      if (
        typeof n === 'number' &&
        Number.isInteger(n) &&
        n >= 1 &&
        n <= MAX_BLOCK_COLUMNS &&
        hasColumns(part)
      ) {
        columns = n;
      } else {
        this.ignored.push(`${name} columns ${String(n)}`);
      }
    }
    const order = this.order(record['order'], part, name);
    const read = block(part, columns, this.size(record['width'], name));
    return order ? { ...read, order } : read;
  }

  /** The stats' order: abbreviations, each once; the server leaves out those the campaign does not have. */
  private order(value: unknown, part: string, name: string): string[] | null {
    if (value === undefined || value === null) {
      return null;
    }
    const list = Array.isArray(value) ? value : null;
    if (
      part !== 'stats' ||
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

  private partOf(name: string): string | null {
    const lower = name.toLowerCase();
    const section = SECTION_OF_NAME.get(lower);
    if (section) {
      return section;
    }
    const group = this.groups.get(lower.startsWith('skills:') ? lower.slice(7).trim() : lower);
    return group !== undefined ? groupPart(group) : null;
  }

  private size(value: unknown, name: string): SheetLayoutSize | null {
    if (value === undefined || value === null) {
      return null;
    }
    if (value === 'auto') {
      return { mode: 'auto' };
    }
    if (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_SHARE) {
      return value === 1 ? null : { mode: 'share', value };
    }
    const pixels = typeof value === 'string' ? /^(\d+)\s*px$/i.exec(value.trim()) : null;
    const px = pixels ? Number(pixels[1]) : NaN;
    if (px >= MIN_FIXED_WIDTH && px <= MAX_FIXED_WIDTH) {
      return { mode: 'fixed', value: px };
    }
    this.ignored.push(`${name} width ${String(value)}`);
    return null;
  }

  /** Counts one more entry; false (and named as left out) beyond the server's limit. */
  private count(name: string): boolean {
    if (this.nodes >= MAX_LAYOUT_NODES) {
      this.ignored.push(`sheet layout ${name}`);
      return false;
    }
    this.nodes++;
    return true;
  }
}
