import { SheetLayout, SheetLayoutBox, SheetLayoutNode } from './models';
import { isRecord, unknownKeys, wholeNumberIn } from './plain-values';
import { fieldOfPart, groupOfPart, MAX_LAYOUT_DEPTH, MAX_LAYOUT_TEXT } from './sheet-layout';
import {
  ALIGNS,
  ATTRIBUTE_PREFIX,
  FILE_NAMES,
  fixedSize,
  FRAMES,
  GAPS,
  LayoutChecks,
  LayoutFileNames,
  LayoutRead,
  SECTION_OF_NAME,
} from './sheet-layout-read';

export type { LayoutFileNames } from './sheet-layout-read';

const BOX_KEYS = ['row', 'column'] as const;
const TEXT_KEYS = ['heading', 'label', 'note'] as const;
const PLAIN_KINDS = ['spacer', 'divider'] as const;
/** Names a skill group cannot be written as without {@code skills:} before it. */
const RESERVED = new Set([...SECTION_OF_NAME.keys(), ...BOX_KEYS, ...TEXT_KEYS, ...PLAIN_KINDS]);
const LAYOUT_KEYS = ['width', 'weight', 'min width', 'height'];
const BOX_OPTION_KEYS = ['name', 'title', 'frame', 'gap', 'align', 'wrap', ...LAYOUT_KEYS];
const PART_OPTION_KEYS = [
  'columns',
  'order',
  'hide title',
  'label',
  'value align',
  'look',
  'changed values',
  ...LAYOUT_KEYS,
];

/**
 * A sheet layout as the {@code sheet layout} of a campaign settings file: the components of the sheet one below the
 * other, e.g.
 *
 * <pre>
 * sheet layout:
 *   - row:
 *       - stats: { columns: 2, weight: 2, order: [CON, STR] }
 *       - Combat: { width: 240px }
 *     name: Top
 *     title: Body
 *     frame: line
 *   - heading: Arms
 *   - weapons: { height: 200px }
 *   - divider
 *   - row: [stat:STR, "value:Damage bonus", hp:Head, spacer]
 * </pre>
 *
 * A part is a section's name (attributes, description, stats, skills, hit points, gear, weapons), a skill group's name
 * ({@code skills:} and the name for a group called like a section or a component), or one stat, derived value, hit
 * point row or attribute ({@code stat:STR}, {@code value:Damage bonus}, {@code hp:total}, {@code hp:Head},
 * {@code attribute:ras}), with its options when it
 * has any: {@code columns} and the stats' {@code order}, {@code hide title}, and a derived value's or attribute's
 * {@code label} (its display name) and {@code value align} ({@code left} or {@code below}), a {@code look} (the stats'
 * or a stat's {@code rows} or {@code compact}; the hit points' or an HP row's {@code bars}, {@code compact} or
 * {@code boxes}; the attributes' {@code list} or {@code boxes}; the gear's {@code names} or {@code chips}; the usual
 * look is left out), and how stats, skills or weapons show their {@code changed values}
 * ({@code delta}, {@code struck} or {@code chevron}). Any component has {@code width}
 * ({@code content} or pixels; filling is left out), {@code weight}, {@code min width} and {@code height}
 * ({@code fill} or pixels). A box is its {@code row} or {@code column} list with its {@code name} (for the designer's
 * outline), {@code title}, {@code frame},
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
        ...(node.label ? { label: node.label } : {}),
        ...(node.valueAlign && node.valueAlign !== 'right'
          ? { 'value align': node.valueAlign }
          : {}),
        ...(node.look ? { look: node.look } : {}),
        ...(node.modifierStyle ? { 'changed values': node.modifierStyle.toLowerCase() } : {}),
        ...layout,
      };
      const name = partName(node.part);
      return Object.keys(options).length ? { [name]: options } : name;
    }
  }
}

function partName(part: string): string {
  const attribute = fieldOfPart(part);
  if (attribute !== null) {
    return ATTRIBUTE_PREFIX + attribute;
  }
  const group = groupOfPart(part);
  if (group === null) {
    return FILE_NAMES[part] ?? part;
  }
  return RESERVED.has(group.toLowerCase()) || group.includes(':') ? part : group;
}

function boxOptions(node: SheetLayoutBox): Record<string, unknown> {
  return {
    ...(node.name ? { name: node.name } : {}),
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

class LayoutReader extends LayoutChecks {
  constructor(names: LayoutFileNames, ignored: string[]) {
    super(names, ignored);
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
    this.ignoreUnknown(record, [orientation, ...BOX_OPTION_KEYS], orientation);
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
    const name = this.boxName(record['name']);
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
      ...(name ? { name } : {}),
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
    this.ignoreUnknown(record, [style, ...LAYOUT_KEYS], style);
    const said = this.words(record[style]);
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
      this.ignoreUnknown(options, LAYOUT_KEYS, trimmed);
      return this.count(trimmed)
        ? { id: this.id(), kind: plain, ...this.layout(options, trimmed) }
        : null;
    }
    const found = this.takePart(name);
    if (!found) {
      return null;
    }
    this.ignoreUnknown(options, PART_OPTION_KEYS, name);
    const given = options['columns'];
    const columns =
      given === undefined
        ? null
        : this.columns(typeof given === 'number' ? given : NaN, found, name, given);
    const listed = options['order'];
    const order =
      listed === undefined || listed === null
        ? null
        : this.order(Array.isArray(listed) ? listed : null, found, name);
    const hide = options['hide title'];
    if (hide !== undefined && typeof hide !== 'boolean') {
      this.ignored.push(`${name} hide title ${String(hide)}`);
    }
    const label = this.label(options['label'], found, name);
    const valueAlign = this.valueAlign(options['value align'], found, name);
    const look = this.look(options['look'], found, name);
    const modifierStyle = this.changedValues(options['changed values'], found, name);
    return {
      id: this.id(),
      kind: 'part',
      part: found,
      ...(columns ? { columns } : {}),
      ...(order ? { order } : {}),
      ...(hide === true ? { hideTitle: true } : {}),
      ...(label ? { label } : {}),
      ...(valueAlign ? { valueAlign } : {}),
      ...(look ? { look } : {}),
      ...(modifierStyle ? { modifierStyle } : {}),
      ...this.layout(options, name),
    };
  }

  /**
   * Width, weight, min width and height. A width given as a number (a share of the row, in the first layouts) is a
   * weight, and {@code auto} is {@code content}.
   */
  private layout(record: Record<string, unknown>, name: string): LayoutRead {
    const read: LayoutRead = {};
    const width = record['width'];
    if (width !== undefined && width !== null && width !== 'fill') {
      if (wholeNumberIn(width, 1, 12)) {
        const weight = this.weight(width, name, width);
        if (weight) {
          read.weight = weight;
        }
      } else if (width === 'content' || width === 'auto') {
        read.width = { mode: 'content' };
      } else {
        const px = this.size('width', width, name);
        if (px !== null) {
          read.width = fixedSize(px);
        }
      }
    }
    const weight = record['weight'];
    if (weight !== undefined) {
      const w = this.weight(typeof weight === 'number' ? weight : NaN, name, weight);
      if (w) {
        read.weight = w;
      }
    }
    const least = record['min width'];
    if (least !== undefined) {
      const px = this.size('min width', least, name);
      if (px !== null) {
        read.minWidth = px;
      }
    }
    const height = record['height'];
    if (height !== undefined && height !== null && height !== 'content') {
      if (height === 'fill') {
        read.height = { mode: 'fill' };
      } else {
        const px = this.size('height', height, name);
        if (px !== null) {
          read.height = fixedSize(px);
        }
      }
    }
    return read;
  }

  /** Names the keys of {@code record} that are not among {@code known} as ignored, after {@code name}. */
  private ignoreUnknown(
    record: Record<string, unknown>,
    known: readonly string[],
    name: string,
  ): void {
    for (const key of unknownKeys(record, known)) {
      this.ignored.push(`${name} ${key}`);
    }
  }
}
