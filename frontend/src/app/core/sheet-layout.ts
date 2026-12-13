import {
  CampaignSkill,
  CampaignStat,
  DerivedValue,
  HitPoints,
  Resource,
  SheetLayout,
  SheetLayoutBase,
  SheetLayoutBox,
  SheetLayoutNode,
  SheetLayoutPart,
  SheetLayoutSpacer,
  SheetLayoutText,
  SheetField,
} from './models';

/** The sections every sheet has, in the default layout's order; {@code fields} are the campaign's attributes. */
export const SHEET_SECTIONS = [
  'fields',
  'description',
  'stats',
  'skills',
  'hp',
  'resources',
  'gear',
  'weapons',
] as const;
export type SheetSectionPart = (typeof SHEET_SECTIONS)[number];

/** A skill group's part is its name after this; a single stat's its abbreviation after {@link STAT_PREFIX}, ... */
export const GROUP_PREFIX = 'skills:';
export const STAT_PREFIX = 'stat:';
export const VALUE_PREFIX = 'value:';
export const HP_PREFIX = 'hp:';
export const FIELD_PREFIX = 'field:';
export const RESOURCE_PREFIX = 'resource:';
/** The part of Total HP on its own. */
export const HP_TOTAL = 'hp:total';

/** The limits the server checks a layout against. */
export const MAX_LAYOUT_NODES = 150;
export const MAX_LAYOUT_DEPTH = 6;
export const MAX_BLOCK_COLUMNS = 6;
export const MAX_WEIGHT = 12;
export const MIN_FIXED_WIDTH = 40;
export const MAX_FIXED_WIDTH = 1600;
export const MIN_FIXED_HEIGHT = 20;
export const MAX_FIXED_HEIGHT = 2000;
export const MAX_LAYOUT_TEXT = 200;
/** How long a box's name, what the designer's outline calls it, can be. */
export const MAX_BOX_NAME = 40;
/** How long the display name of a derived value or attribute placed on its own can be. */
export const MAX_PART_LABEL = 40;
/** How narrow a component that fills gets in a row before the row wraps, unless it says otherwise. */
export const MIN_SHARE_WIDTH = 220;

/** What a campaign's sheets can show, which the parts of a layout refer to. */
export interface SheetCatalog {
  stats: readonly CampaignStat[];
  skills: readonly CampaignSkill[];
  /** The derived values; missing: not known here, so their parts are kept as they are. */
  derivedValues?: readonly DerivedValue[];
  /** The hit points; missing: not known here, so the parts of HP rows are kept as they are. */
  hitPoints?: HitPoints;
  /** The attributes; missing: not known here, so their parts are kept as they are. */
  fields?: readonly SheetField[];
  /** The resources; missing: not known here, so their parts are kept as they are. */
  resources?: readonly Resource[];
}

// ---- parts ----

/** The part of a skill group. */
export function groupPart(name: string): string {
  return GROUP_PREFIX + name;
}

/** The skill group a part shows, or null when it is not a group's. */
export function groupOfPart(part: string): string | null {
  return part.startsWith(GROUP_PREFIX) ? part.slice(GROUP_PREFIX.length) : null;
}

/** The skills part or a skill group's. */
export function isSkillsPart(part: string): boolean {
  return part === 'skills' || part.startsWith(GROUP_PREFIX);
}

/** The abbreviation of a single stat's part, or null. */
export function statOfPart(part: string): string | null {
  return part.startsWith(STAT_PREFIX) ? part.slice(STAT_PREFIX.length) : null;
}

/** The name of a single derived value's part, or null. */
export function valueOfPart(part: string): string | null {
  return part.startsWith(VALUE_PREFIX) ? part.slice(VALUE_PREFIX.length) : null;
}

/** The key of a single attribute's part, or null. */
export function fieldOfPart(part: string): string | null {
  return part.startsWith(FIELD_PREFIX) ? part.slice(FIELD_PREFIX.length) : null;
}

/** The name of a single resource's part, or null. */
export function resourceOfPart(part: string): string | null {
  return part.startsWith(RESOURCE_PREFIX) ? part.slice(RESOURCE_PREFIX.length) : null;
}

/** The resources or a resource on its own. */
export function isResourcesPart(part: string): boolean {
  return part === 'resources' || resourceOfPart(part) !== null;
}

/** {@code total} or the hit location's name of a single HP row's part, or null. */
export function hpOfPart(part: string): string | null {
  return part.startsWith(HP_PREFIX) ? part.slice(HP_PREFIX.length) : null;
}

/**
 * What a part is drawn as: a section (description, stats, skills, hp, resources, gear, weapons; a skill group as
 * skills), or a single {@code stat}, {@code value}, {@code hp-row}, {@code field} or {@code resource}.
 */
export function sectionOf(part: string): string {
  if (isSkillsPart(part)) {
    return 'skills';
  }
  if (statOfPart(part) !== null) {
    return 'stat';
  }
  if (valueOfPart(part) !== null) {
    return 'value';
  }
  if (hpOfPart(part) !== null) {
    return 'hp-row';
  }
  if (fieldOfPart(part) !== null) {
    return 'field';
  }
  if (resourceOfPart(part) !== null) {
    return 'resource';
  }
  return part;
}

/** The parts whose items can be put in columns: the stats, the skills and the gear. */
export function hasColumns(part: string): boolean {
  return part === 'stats' || part === 'gear' || isSkillsPart(part);
}

/** The parts that show a name and its value, with a display name and alignment: a derived value, an attribute. */
export function isNamedValue(part: string): boolean {
  return valueOfPart(part) !== null || fieldOfPart(part) !== null;
}

/** The stats or a stat on its own. */
export function isStatsPart(part: string): boolean {
  return part === 'stats' || statOfPart(part) !== null;
}

/** The hit points or an HP row on its own. */
export function isHpPart(part: string): boolean {
  return part === 'hp' || hpOfPart(part) !== null;
}

/** The looks of the stats, the usual one first, as stored. */
export const STATS_LOOKS = ['boxes', 'rows', 'compact'] as const;
/** The looks of the hit points, the usual one first. */
export const HP_LOOKS = ['table', 'bars', 'compact', 'boxes'] as const;
/** The looks of the Attributes section, the usual one first. */
export const FIELDS_LOOKS = ['flow', 'list', 'boxes'] as const;
/** The looks of the gear, the usual one first. */
export const GEAR_LOOKS = ['list', 'names', 'chips'] as const;
/** The looks of the resources, the usual one first. */
export const RESOURCE_LOOKS = ['rows', 'bars', 'compact'] as const;

/**
 * The looks a part can have, the usual one (stored as none) first: the stats or a stat, the hit points or an HP row,
 * the resources or a resource, the Attributes section and the gear; none for the rest.
 */
export function looksOf(part: string): readonly string[] {
  if (isStatsPart(part)) {
    return STATS_LOOKS;
  }
  if (isHpPart(part)) {
    return HP_LOOKS;
  }
  if (isResourcesPart(part)) {
    return RESOURCE_LOOKS;
  }
  if (part === 'fields') {
    return FIELDS_LOOKS;
  }
  return part === 'gear' ? GEAR_LOOKS : [];
}

/** The parts showing values a sheet can have changed (by gear or for a while): stats, skills and the weapons. */
export function hasChangedValues(part: string): boolean {
  return isStatsPart(part) || isSkillsPart(part) || part === 'weapons';
}

const LABELS: Record<SheetSectionPart, string> = {
  fields: 'Attributes',
  description: 'Description',
  stats: 'Stats',
  skills: 'Skills',
  hp: 'Hit points',
  resources: 'Resources',
  gear: 'Gear/Effects',
  weapons: 'Weapons',
};

/** What a part is called: its section's heading, the skill group's name, the stat's abbreviation, ... */
export function partLabel(part: string): string {
  if (part === HP_TOTAL) {
    return 'Total HP';
  }
  return (
    groupOfPart(part) ??
    statOfPart(part) ??
    valueOfPart(part) ??
    hpOfPart(part) ??
    fieldOfPart(part) ??
    resourceOfPart(part) ??
    LABELS[part as SheetSectionPart] ??
    part
  );
}

/** The skill groups' names, in the campaign's order, each once. */
export function skillGroupNames(skills: readonly CampaignSkill[]): string[] {
  return [...new Set(skills.filter((s) => s.group).map((s) => s.name))];
}

/** The HP rows a sheet of the campaign can have on their own: Total HP, then each hit location's name once. */
export function hpPartsOf(hitPoints: HitPoints | undefined): string[] {
  if (!hitPoints?.enabled) {
    return [];
  }
  const names = hitPoints.hitLocationsUsed
    ? [...new Set(hitPoints.tables.flatMap((t) => t.locations.map((l) => l.name.trim())))]
    : [];
  return [
    ...(hitPoints.totalHpUsed ? [HP_TOTAL] : []),
    ...names.filter(Boolean).map((n) => HP_PREFIX + n),
  ];
}

/**
 * Every part a sheet of the campaign can show: the sections, its skill groups, and each stat, derived value, HP row,
 * attribute and resource on its own.
 */
export function partsOf(catalog: SheetCatalog): string[] {
  return [
    ...SHEET_SECTIONS,
    ...skillGroupNames(catalog.skills).map(groupPart),
    ...catalog.stats.map((s) => STAT_PREFIX + s.abbreviation),
    ...(catalog.derivedValues ?? []).map((v) => VALUE_PREFIX + v.name),
    ...hpPartsOf(catalog.hitPoints),
    ...(catalog.fields ?? []).map((f) => FIELD_PREFIX + f.key),
    ...(catalog.resources ?? []).map((r) => RESOURCE_PREFIX + r.name),
  ];
}

/**
 * The group each skill of the campaign's list is in, by its name in lower case: the group heading above it, or null
 * for the skills before the first group.
 */
export function skillGroups(skills: readonly CampaignSkill[]): Map<string, string | null> {
  const groups = new Map<string, string | null>();
  let group: string | null = null;
  for (const skill of skills) {
    if (skill.group) {
      group = skill.name;
    } else {
      groups.set(skill.name.toLowerCase(), group);
    }
  }
  return groups;
}

// ---- building ----

/** A new id, not among {@code taken}. */
export function newId(taken: ReadonlySet<string> = new Set()): string {
  let id: string;
  do {
    id = 'n' + Math.random().toString(36).slice(2, 9);
  } while (taken.has(id));
  return id;
}

type Attributes<T extends SheetLayoutNode> = Partial<Omit<T, 'kind'>>;

export function part(name: string, attributes: Attributes<SheetLayoutPart> = {}): SheetLayoutPart {
  return { id: attributes.id ?? newId(), kind: 'part', ...attributes, part: name };
}

export function box(
  orientation: SheetLayoutBox['orientation'],
  children: SheetLayoutNode[],
  attributes: Attributes<SheetLayoutBox> = {},
): SheetLayoutBox {
  return { id: attributes.id ?? newId(), kind: 'box', ...attributes, orientation, children };
}

export function row(
  children: SheetLayoutNode[],
  attributes: Attributes<SheetLayoutBox> = {},
): SheetLayoutBox {
  return box('row', children, attributes);
}

export function column(
  children: SheetLayoutNode[],
  attributes: Attributes<SheetLayoutBox> = {},
): SheetLayoutBox {
  return box('column', children, attributes);
}

export function text(
  words: string,
  style: SheetLayoutText['style'] = 'label',
  attributes: Attributes<SheetLayoutText> = {},
): SheetLayoutText {
  return { id: attributes.id ?? newId(), kind: 'text', ...attributes, text: words, style };
}

export function spacer(attributes: Attributes<SheetLayoutSpacer> = {}): SheetLayoutSpacer {
  return { id: attributes.id ?? newId(), kind: 'spacer', ...attributes };
}

export function divider(attributes: Attributes<SheetLayoutSpacer> = {}): SheetLayoutSpacer {
  return { id: attributes.id ?? newId(), kind: 'divider', ...attributes };
}

/** Today's sheet: the sections one below the other, as wide as the sheet. */
export const DEFAULT_LAYOUT: SheetLayout = column(
  SHEET_SECTIONS.map((name) => part(name, { id: name })),
  { id: 'sheet' },
);

// ---- reading ----

/** Every component of the layout, the layout first, depth first. */
export function nodesOf(node: SheetLayoutNode): SheetLayoutNode[] {
  return node.kind === 'box' ? [node, ...node.children.flatMap(nodesOf)] : [node];
}

/** The ids the layout uses. */
export function idsOf(node: SheetLayoutNode): Set<string> {
  return new Set(nodesOf(node).map((n) => n.id));
}

/** The parts a layout places, in reading order (left to right, top to bottom). */
export function placedParts(node: SheetLayoutNode): string[] {
  return nodesOf(node).flatMap((n) => (n.kind === 'part' ? [n.part] : []));
}

/** The indexes from the layout down to a component. */
export type LayoutPath = readonly number[];

/** The path to the component of {@code id}, or null when the layout does not have it. */
export function pathOf(node: SheetLayoutNode, id: string): number[] | null {
  if (node.id === id) {
    return [];
  }
  if (node.kind !== 'box') {
    return null;
  }
  for (let i = 0; i < node.children.length; i++) {
    const below = pathOf(node.children[i], id);
    if (below) {
      return [i, ...below];
    }
  }
  return null;
}

/** The node at {@code path}, or null when there is none. */
export function nodeAt(layout: SheetLayout, path: LayoutPath): SheetLayoutNode | null {
  let node: SheetLayoutNode = layout;
  for (const i of path) {
    if (node.kind !== 'box' || !node.children[i]) {
      return null;
    }
    node = node.children[i];
  }
  return node;
}

/** The component of {@code id}, or null. */
export function findNode(layout: SheetLayout, id: string): SheetLayoutNode | null {
  return nodesOf(layout).find((n) => n.id === id) ?? null;
}

/** The component showing {@code name} (ignoring case), or null when the layout does not place it. */
export function findPart(layout: SheetLayout, name: string): SheetLayoutPart | null {
  const lower = name.toLowerCase();
  const found = nodesOf(layout).find((n) => n.kind === 'part' && n.part.toLowerCase() === lower);
  return (found as SheetLayoutPart | undefined) ?? null;
}

/** The box the component of {@code id} is in, or null for the layout itself (or an id it does not have). */
export function parentOf(layout: SheetLayout, id: string): SheetLayoutBox | null {
  const path = pathOf(layout, id);
  if (!path?.length) {
    return null;
  }
  return nodeAt(layout, path.slice(0, -1)) as SheetLayoutBox;
}

/**
 * What the layout places on its own, in lower case but the groups: the skill groups, stats (abbreviations), derived
 * values and HP rows ({@code total} or the location's name). Their sections leave those out.
 */
export interface PlacedItems {
  groups: Set<string>;
  stats: Set<string>;
  values: Set<string>;
  hp: Set<string>;
  /** The attributes' keys. */
  fields: Set<string>;
  /** The resources' names, in lower case. */
  resources: Set<string>;
}

export function placedItems(layout: SheetLayout): PlacedItems {
  const placed: PlacedItems = {
    groups: new Set(),
    stats: new Set(),
    values: new Set(),
    hp: new Set(),
    fields: new Set(),
    resources: new Set(),
  };
  for (const name of placedParts(layout)) {
    const group = groupOfPart(name);
    const stat = statOfPart(name);
    const value = valueOfPart(name);
    const hp = hpOfPart(name);
    const field = fieldOfPart(name);
    const resource = resourceOfPart(name);
    if (resource !== null) {
      placed.resources.add(resource.toLowerCase());
    } else if (field !== null) {
      placed.fields.add(field.toLowerCase());
    } else if (group !== null) {
      placed.groups.add(group);
    } else if (stat !== null) {
      placed.stats.add(stat.toLowerCase());
    } else if (value !== null) {
      placed.values.add(value.toLowerCase());
    } else if (hp !== null) {
      placed.hp.add(hp.toLowerCase());
    }
  }
  return placed;
}

/**
 * The layout a sheet is drawn with: the stored one (null: the default) without what the campaign no longer has (a
 * skill group renamed or taken away, a stat, value or hit location it does not have), each part once, and the sections
 * it leaves out added at the end in the default order, so nothing is ever hidden by it. A box left empty stays: it
 * draws nothing. Without {@code complete} (a panel's own layout, which shows only what it places) nothing is added.
 */
export function effectiveLayout(
  stored: SheetLayout | null | undefined,
  catalog: SheetCatalog,
  options: { complete?: boolean } = {},
): SheetLayout {
  if (!stored || stored.kind !== 'box') {
    return DEFAULT_LAYOUT;
  }
  const known = new Set(partsOf(catalog).map((p) => p.toLowerCase()));
  const unchecked = (name: string) =>
    (!catalog.derivedValues && valueOfPart(name) !== null) ||
    (!catalog.hitPoints && hpOfPart(name) !== null) ||
    (!catalog.fields && fieldOfPart(name) !== null) ||
    (!catalog.resources && resourceOfPart(name) !== null);
  const placed = new Set<string>();
  const prune = (node: SheetLayoutNode): SheetLayoutNode | null => {
    if (node.kind === 'part') {
      const lower = node.part.toLowerCase();
      if ((!known.has(lower) && !unchecked(node.part)) || placed.has(lower)) {
        return null;
      }
      placed.add(lower);
      return node;
    }
    if (node.kind !== 'box') {
      return node;
    }
    return {
      ...node,
      children: (node.children ?? []).map(prune).filter((c): c is SheetLayoutNode => c !== null),
    };
  };
  const kept = prune(stored) as SheetLayoutBox;
  if (options.complete === false) {
    return kept;
  }
  const taken = idsOf(kept);
  const missing = SHEET_SECTIONS.filter((name) => !placed.has(name)).map((name) =>
    part(name, { id: taken.has(name) ? newId(taken) : name }),
  );
  return { ...kept, children: [...kept.children, ...missing] };
}

/** The sections a layout does not place, in the default order: what a panel's own layout leaves to the full sheet. */
export function leftOut(layout: SheetLayout): SheetSectionPart[] {
  const placed = new Set(placedParts(layout));
  return SHEET_SECTIONS.filter((name) => !placed.has(name));
}

/** The layout without boxes left empty (but the layout itself), as the server takes it. */
export function withoutEmptyBoxes(layout: SheetLayout): SheetLayout {
  const prune = (node: SheetLayoutNode): SheetLayoutNode | null => {
    if (node.kind !== 'box') {
      return node;
    }
    const children = node.children.map(prune).filter((c): c is SheetLayoutNode => c !== null);
    return children.length ? { ...node, children } : null;
  };
  return {
    ...layout,
    children: layout.children.map(prune).filter((c): c is SheetLayoutNode => c !== null),
  };
}

// ---- editing (each returns a new layout) ----

/** Where a component goes beside another: left or right of it, above or below it, or into a box (at its end). */
export type DropSide = 'left' | 'right' | 'top' | 'bottom' | 'inside';

function replacedAt(
  node: SheetLayoutBox,
  path: LayoutPath,
  change: (node: SheetLayoutNode) => SheetLayoutNode | SheetLayoutNode[] | null,
): SheetLayoutBox {
  if (!path.length) {
    const changed = change(node);
    return changed && !Array.isArray(changed) && changed.kind === 'box' ? changed : node;
  }
  const [first, ...rest] = path;
  const children = node.children.flatMap((child, i) => {
    if (i !== first) {
      return [child];
    }
    const changed = rest.length
      ? child.kind === 'box'
        ? replacedAt(child, rest, change)
        : child
      : change(child);
    return changed === null ? [] : Array.isArray(changed) ? changed : [changed];
  });
  return { ...node, children };
}

/** The layout with the component of {@code id} changed by {@code change}. */
export function updateNode(
  layout: SheetLayout,
  id: string,
  change: (node: SheetLayoutNode) => SheetLayoutNode,
): SheetLayout {
  const path = pathOf(layout, id);
  return path ? replacedAt(layout, path, change) : layout;
}

/**
 * The layout with attributes of the component of {@code id} set; an attribute given as null or undefined is taken
 * away (back to its default).
 */
export function setAttributes(
  layout: SheetLayout,
  id: string,
  attributes: Record<string, unknown>,
): SheetLayout {
  return updateNode(layout, id, (node) => {
    const changed: Record<string, unknown> = { ...node };
    for (const [key, value] of Object.entries(attributes)) {
      if (value === null || value === undefined) {
        delete changed[key];
      } else {
        changed[key] = value;
      }
    }
    return changed as unknown as SheetLayoutNode;
  });
}

/** The layout without the component of {@code id} (and what is in it); the layout itself stays. */
export function removeNode(layout: SheetLayout, id: string): SheetLayout {
  const path = pathOf(layout, id);
  return path?.length ? replacedAt(layout, path, () => null) : layout;
}

/** Whether the component of {@code inner} is the one of {@code outer} or inside it. */
export function isWithin(layout: SheetLayout, inner: string, outer: string): boolean {
  const found = findNode(layout, outer);
  return !!found && !!pathOf(found, inner);
}

const LAYOUT_ATTRIBUTES = ['width', 'weight', 'minWidth', 'height'] as const;

function withoutLayout<T extends SheetLayoutNode>(node: T): T {
  const copy = { ...node } as Record<string, unknown>;
  for (const key of LAYOUT_ATTRIBUTES) {
    delete copy[key];
  }
  return copy as T;
}

function layoutOf(node: SheetLayoutNode): Partial<SheetLayoutBase> {
  const taken: Record<string, unknown> = {};
  for (const key of LAYOUT_ATTRIBUTES) {
    if (node[key] !== undefined && node[key] !== null) {
      taken[key] = node[key];
    }
  }
  return taken as Partial<SheetLayoutBase>;
}

/**
 * The layout with {@code node} (new, or not in the layout) put beside the component of {@code target}: in the box the
 * target is in when that goes the same way, else together with the target in a new box going that way, which takes the
 * target's size; or {@code inside} a box target, at its end. Beside the layout itself it goes inside it.
 */
export function insertNode(
  layout: SheetLayout,
  node: SheetLayoutNode,
  target: string,
  side: DropSide,
): SheetLayout {
  const targetPath = pathOf(layout, target);
  if (!targetPath) {
    return layout;
  }
  const targetNode = nodeAt(layout, targetPath)!;
  if (side === 'inside' || !targetPath.length) {
    if (targetNode.kind !== 'box') {
      return insertNode(layout, node, target, 'bottom');
    }
    return replacedAt(layout, targetPath, (b) => ({
      ...(b as SheetLayoutBox),
      children: [...(b as SheetLayoutBox).children, node],
    }));
  }
  const orientation: SheetLayoutBox['orientation'] =
    side === 'left' || side === 'right' ? 'row' : 'column';
  const before = side === 'left' || side === 'top';
  const parent = nodeAt(layout, targetPath.slice(0, -1)) as SheetLayoutBox;
  if (parent.orientation === orientation) {
    return replacedAt(layout, targetPath, (t) => (before ? [node, t] : [t, node]));
  }
  const taken = idsOf(layout);
  taken.add(node.id);
  return replacedAt(layout, targetPath, (t) =>
    box(orientation, before ? [node, withoutLayout(t)] : [withoutLayout(t), node], {
      id: newId(taken),
      ...layoutOf(t),
    }),
  );
}

/** The layout with the component of {@code id} moved beside {@code target} (see {@link insertNode}). */
export function moveNode(
  layout: SheetLayout,
  id: string,
  target: string,
  side: DropSide,
): SheetLayout {
  const moving = findNode(layout, id);
  if (!moving || id === target || id === layout.id || isWithin(layout, target, id)) {
    return layout;
  }
  return insertNode(removeNode(layout, id), moving, target, side);
}

/**
 * The layout with the component of {@code id} moved one place back ({@code -1}) or on ({@code 1}) in its box; from
 * either end of a box it moves out of it, beside it. At the ends of the sheet nothing changes. This is how the keys
 * move a component.
 */
export function moveStep(layout: SheetLayout, id: string, step: -1 | 1): SheetLayout {
  const path = pathOf(layout, id);
  if (!path?.length) {
    return layout;
  }
  const index = path[path.length - 1];
  const parentPath = path.slice(0, -1);
  const parent = nodeAt(layout, parentPath) as SheetLayoutBox;
  const to = index + step;
  if (to >= 0 && to < parent.children.length) {
    return replacedAt(layout, parentPath, (b) => {
      const children = [...(b as SheetLayoutBox).children];
      [children[index], children[to]] = [children[to], children[index]];
      return { ...(b as SheetLayoutBox), children };
    });
  }
  if (!parentPath.length) {
    return layout;
  }
  const moving = parent.children[index];
  const without = replacedAt(layout, path, () => null);
  return replacedAt(without, parentPath, (b) => (step < 0 ? [moving, b] : [b, moving]));
}

/**
 * The layout with the components of {@code ids}, which must be in the same box, put together in a new box going the
 * same way, where the first of them was, so nothing moves; and the new box's id. Null when they are not in one box.
 */
export function groupNodes(
  layout: SheetLayout,
  ids: readonly string[],
): { layout: SheetLayout; id: string } | null {
  if (!ids.length) {
    return null;
  }
  const parents = new Set(ids.map((id) => parentOf(layout, id)?.id));
  if (parents.size !== 1 || parents.has(undefined)) {
    return null;
  }
  const parent = parentOf(layout, ids[0])!;
  const chosen = new Set(ids);
  const first = parent.children.findIndex((c) => chosen.has(c.id));
  const grouped = box(
    parent.orientation,
    parent.children.filter((c) => chosen.has(c.id)),
    { id: newId(idsOf(layout)) },
  );
  const children = parent.children.flatMap((c, i) =>
    i === first ? [grouped] : chosen.has(c.id) ? [] : [c],
  );
  return {
    layout: updateNode(layout, parent.id, (b) => ({ ...(b as SheetLayoutBox), children })),
    id: grouped.id,
  };
}

/** The layout with the box of {@code id} replaced by what is in it; the layout itself stays a box. */
export function ungroupNode(layout: SheetLayout, id: string): SheetLayout {
  const found = findNode(layout, id);
  if (!found || found.kind !== 'box' || id === layout.id) {
    return layout;
  }
  return replacedAt(layout, pathOf(layout, id)!, () => found.children);
}

/**
 * The layout with a copy of the component of {@code id} after it, with new ids, and the copy's id; null when it shows a
 * part of the sheet (or a box does), which is placed once.
 */
export function duplicateNode(
  layout: SheetLayout,
  id: string,
): { layout: SheetLayout; id: string } | null {
  const found = findNode(layout, id);
  if (!found || id === layout.id || nodesOf(found).some((n) => n.kind === 'part')) {
    return null;
  }
  const taken = idsOf(layout);
  const copy = (n: SheetLayoutNode): SheetLayoutNode => {
    const fresh = newId(taken);
    taken.add(fresh);
    return n.kind === 'box'
      ? { ...n, id: fresh, children: n.children.map(copy) }
      : { ...n, id: fresh };
  };
  const copied = copy(found);
  return {
    layout: replacedAt(layout, pathOf(layout, id)!, (n) => [n, copied]),
    id: copied.id,
  };
}

/**
 * The layout with {@code node} put just before or after the component of {@code target}, in the same box whichever way
 * it goes (as the outline moves components); before or after the sheet itself, it goes first or last in it.
 */
export function insertSibling(
  layout: SheetLayout,
  node: SheetLayoutNode,
  target: string,
  after: boolean,
): SheetLayout {
  const path = pathOf(layout, target);
  if (!path) {
    return layout;
  }
  if (!path.length) {
    return { ...layout, children: after ? [...layout.children, node] : [node, ...layout.children] };
  }
  return replacedAt(layout, path, (t) => (after ? [t, node] : [node, t]));
}

/** The layout with the component of {@code id} moved just before or after {@code target} (see {@link insertSibling}). */
export function moveSibling(
  layout: SheetLayout,
  id: string,
  target: string,
  after: boolean,
): SheetLayout {
  const moving = findNode(layout, id);
  if (!moving || id === target || id === layout.id || isWithin(layout, target, id)) {
    return layout;
  }
  return insertSibling(removeNode(layout, id), moving, target, after);
}

/**
 * The layout without the components showing the parts {@code node} shows, so a preset or a copied box with a part
 * already on the sheet moves it there rather than placing it twice.
 */
export function withoutPartsOf(layout: SheetLayout, node: SheetLayoutNode): SheetLayout {
  const parts = new Set(placedParts(node).map((p) => p.toLowerCase()));
  const ids = new Set(idsOf(node));
  return nodesOf(layout)
    .filter((n) => n.kind === 'part' && parts.has(n.part.toLowerCase()) && !ids.has(n.id))
    .reduce<SheetLayout>((l, n) => removeNode(l, n.id), layout);
}

// ---- the stats' order ----

/** The order the layout's Stats part shows the stats in (abbreviations), or null for the campaign's own. */
export function statOrder(layout: SheetLayout): string[] | null {
  const stats = findPart(layout, 'stats');
  return stats?.order?.length ? stats.order : null;
}

/**
 * The campaign's stats in the order the Stats part shows them: those it names first (by abbreviation, ignoring case),
 * then the rest in the campaign's order.
 */
export function orderedStats<T extends Pick<CampaignStat, 'abbreviation'>>(
  stats: readonly T[],
  order: readonly string[] | null,
): T[] {
  if (!order?.length) {
    return [...stats];
  }
  const rank = new Map(order.map((a, i) => [a.toLowerCase(), i]));
  const placed = stats
    .filter((s) => rank.has(s.abbreviation.toLowerCase()))
    .sort(
      (a, b) => rank.get(a.abbreviation.toLowerCase())! - rank.get(b.abbreviation.toLowerCase())!,
    );
  return [...placed, ...stats.filter((s) => !rank.has(s.abbreviation.toLowerCase()))];
}

/**
 * The layout with the Stats part showing the stats in {@code order} (abbreviations); an order that is the campaign's
 * own ({@code campaign}) is left out.
 */
export function withStatOrder(
  layout: SheetLayout,
  order: readonly string[],
  campaign: readonly string[],
): SheetLayout {
  const stats = findPart(layout, 'stats');
  if (!stats) {
    return layout;
  }
  const own = order.length === campaign.length && order.every((a, i) => a === campaign[i]);
  return setAttributes(layout, stats.id, { order: own ? null : [...order] });
}

/** The layout with the stat {@code moved} put before or after {@code target} in the order the Stats part shows. */
export function moveStat(
  layout: SheetLayout,
  shown: readonly string[],
  campaign: readonly string[],
  moved: string,
  target: string,
  after: boolean,
): SheetLayout {
  if (moved === target) {
    return layout;
  }
  const order = shown.filter((a) => a !== moved);
  const at = order.indexOf(target);
  if (at < 0) {
    return layout;
  }
  order.splice(after ? at + 1 : at, 0, moved);
  return withStatOrder(layout, order, campaign);
}

// ---- drawing ----

/**
 * The weight of a component in its row and the weights of all that fill the row, its own counted; null when it is not
 * in a row or does not fill (its width is its content's or fixed).
 */
export function shareOf(layout: SheetLayout, id: string): { weight: number; total: number } | null {
  const box = parentOf(layout, id);
  const fills = (node: SheetLayoutNode) =>
    (node.width?.mode ?? 'fill') === 'fill' && node.kind !== 'divider';
  const node = box?.children.find((c) => c.id === id);
  if (!box || box.orientation !== 'row' || !node || !fills(node)) {
    return null;
  }
  const total = box.children.filter(fills).reduce((sum, c) => sum + (c.weight || 1), 0);
  return { weight: node.weight || 1, total };
}

const GAPS: Record<string, string> = {
  none: '0',
  small: 'var(--space-xs)',
  normal: 'var(--space-sm)',
  large: 'var(--space-lg)',
};
const ALIGNS: Record<string, string> = {
  start: 'flex-start',
  center: 'center',
  end: 'flex-end',
  stretch: 'stretch',
};

/** The CSS of a box's own layout: its direction, wrapping, gap and alignment. */
export function boxStyle(node: SheetLayoutBox): Record<string, string> {
  const rowBox = node.orientation === 'row';
  return {
    'flex-direction': rowBox ? 'row' : 'column',
    'flex-wrap': rowBox && node.wrap !== false ? 'wrap' : 'nowrap',
    gap: GAPS[node.gap ?? 'normal'],
    'align-items': ALIGNS[node.align ?? 'start'],
  };
}

/**
 * The CSS a component gets in its box ({@code parent}: the box's orientation, null for the layout itself): its width,
 * weight, wrapping point and height, as in Android's LinearLayout, and how many columns its items take. Without
 * {@code fixedHeight} (a form, which must not hide what it holds) a fixed height is left out. In a row that does not
 * wrap ({@code wraps} false) there is no wrapping point: its parts share its width however narrow it is, as a minimum
 * width would only push them out of it.
 *
 * <p>In a row a part that fills takes the gaps its weight spans as well as its share of what is left ({@code gap} is
 * the row's): a weight of 2 is as wide as two of weight 1 and the gap between them, so a row of 2 + 1 lines up with a
 * row of 1 + 1 + 1 below it.
 */
export function nodeStyle(
  node: SheetLayoutNode,
  parent: SheetLayoutBox['orientation'] | null,
  options: { fixedHeight?: boolean; gap?: SheetLayoutBox['gap']; wraps?: boolean } = {},
): Record<string, string> {
  const style: Record<string, string> = {};
  const width = node.width?.mode ?? 'fill';
  const height = node.height?.mode ?? 'content';
  if (parent === 'row') {
    if (width === 'fixed' && node.width?.value) {
      style['flex'] = `0 0 ${node.width.value}px`;
      style['max-width'] = '100%';
    } else if (width === 'content') {
      style['flex'] = '0 1 auto';
      style['max-width'] = '100%';
    } else if (node.kind === 'divider') {
      // A divider across a row is a line, taking no share of the row.
      style['flex'] = '0 0 auto';
    } else {
      const least = node.minWidth ?? (node.kind === 'spacer' ? 0 : MIN_SHARE_WIDTH);
      const weight = node.weight || 1;
      const gap = GAPS[options.gap ?? 'normal'];
      style['flex'] =
        weight > 1 && gap !== '0' ? `${weight} 1 calc(${gap} * ${weight - 1})` : `${weight} 1 0`;
      style['min-width'] = options.wraps === false ? '0' : `min(${least}px, 100%)`;
    }
    if (
      width !== 'fill' &&
      options.wraps !== false &&
      node.minWidth !== undefined &&
      node.minWidth !== null
    ) {
      style['min-width'] = `min(${node.minWidth}px, 100%)`;
    }
    if (height === 'fill' || node.kind === 'divider') {
      style['align-self'] = 'stretch';
    }
  } else if (parent === 'column') {
    if (width === 'fixed' && node.width?.value) {
      style['width'] = `${node.width.value}px`;
      style['max-width'] = '100%';
    } else if (width === 'fill' || node.kind === 'divider') {
      style['align-self'] = 'stretch';
    }
    if (height === 'fill') {
      style['flex'] = '1 1 auto';
    }
  }
  if (height === 'fixed' && node.height?.value && options.fixedHeight !== false) {
    style['height'] = `${node.height.value}px`;
    style['overflow'] = 'auto';
    style['flex-shrink'] = '0';
  }
  if (node.kind === 'part' && node.columns && hasColumns(node.part)) {
    style['--block-columns'] = `repeat(${node.columns}, minmax(0, 1fr))`;
  }
  return style;
}
