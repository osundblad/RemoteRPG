import {
  CampaignSkill,
  CampaignStat,
  SheetLayout,
  SheetLayoutBlock,
  SheetLayoutGroup,
  SheetLayoutNode,
  SheetLayoutSize,
} from './models';

/** The parts every sheet has, in the default layout's order; skill groups add {@link groupPart}s. */
export const SHEET_SECTIONS = ['description', 'stats', 'skills', 'hp', 'gear', 'weapons'] as const;
export type SheetSectionPart = (typeof SHEET_SECTIONS)[number];

/** A skill group's part is its name after this. */
export const GROUP_PREFIX = 'skills:';
/** The limits the server checks a layout against. */
export const MAX_LAYOUT_NODES = 60;
export const MAX_LAYOUT_DEPTH = 4;
export const MAX_BLOCK_COLUMNS = 6;
export const MAX_SHARE = 12;
export const MIN_FIXED_WIDTH = 80;
export const MAX_FIXED_WIDTH = 1200;
/** How narrow a block taking a share of a row gets before the row wraps. */
export const MIN_SHARE_WIDTH = 220;

/** The parts whose items can be put in columns: the stats, the skills and the gear. */
export function hasColumns(part: string): boolean {
  return part === 'stats' || part === 'gear' || isSkillsPart(part);
}

/** The part of a skill group's block. */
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

const LABELS: Record<SheetSectionPart, string> = {
  description: 'Description',
  stats: 'Stats',
  skills: 'Skills',
  hp: 'Hit points',
  gear: 'Gear/Effects',
  weapons: 'Weapons',
};

/** What a part is called on the sheet: its section's heading, or the skill group's name. */
export function partLabel(part: string): string {
  return groupOfPart(part) ?? LABELS[part as SheetSectionPart] ?? part;
}

/** The skill groups' names, in the campaign's order, each once. */
export function skillGroupNames(skills: readonly CampaignSkill[]): string[] {
  return [...new Set(skills.filter((s) => s.group).map((s) => s.name))];
}

/** Every part a sheet of the campaign can show: the sections, then a part per skill group. */
export function partsOf(skills: readonly CampaignSkill[]): string[] {
  return [...SHEET_SECTIONS, ...skillGroupNames(skills).map(groupPart)];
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

export function block(
  part: string,
  columns?: number | null,
  size?: SheetLayoutSize | null,
): SheetLayoutBlock {
  return { kind: 'block', part, ...(columns ? { columns } : {}), ...(size ? { size } : {}) };
}

export function row(children: SheetLayoutNode[], size?: SheetLayoutSize | null): SheetLayoutGroup {
  return { kind: 'row', children, ...(size ? { size } : {}) };
}

export function column(
  children: SheetLayoutNode[],
  size?: SheetLayoutSize | null,
): SheetLayoutGroup {
  return { kind: 'column', children, ...(size ? { size } : {}) };
}

/** Today's sheet: the sections one below the other, as wide as the sheet. */
export const DEFAULT_LAYOUT: SheetLayout = column(SHEET_SECTIONS.map((part) => block(part)));

/** The parts a layout places, in reading order (left to right, top to bottom). */
export function placedParts(node: SheetLayoutNode): string[] {
  return node.kind === 'block' ? [node.part] : node.children.flatMap(placedParts);
}

/**
 * The layout a sheet is drawn with: the stored one (null: the default) without what the campaign no longer has (a
 * skill group renamed or taken away), each part once, and the sections it leaves out added at the end in the default
 * order, so nothing is ever hidden by it. Skill groups not placed are shown in the skills part.
 */
export function effectiveLayout(
  stored: SheetLayout | null | undefined,
  skills: readonly CampaignSkill[],
): SheetLayout {
  if (!stored || stored.kind !== 'column') {
    return DEFAULT_LAYOUT;
  }
  const known = new Set(partsOf(skills));
  const placed = new Set<string>();
  const prune = (node: SheetLayoutNode): SheetLayoutNode | null => {
    if (node.kind === 'block') {
      if (!known.has(node.part) || placed.has(node.part)) {
        return null;
      }
      placed.add(node.part);
      return node;
    }
    const children = (node.children ?? [])
      .map(prune)
      .filter((child): child is SheetLayoutNode => !!child);
    return children.length ? { ...node, children } : null;
  };
  const kept = (stored.children ?? [])
    .map(prune)
    .filter((child): child is SheetLayoutNode => !!child);
  const missing = SHEET_SECTIONS.filter((part) => !placed.has(part)).map((part) => block(part));
  return { ...stored, children: [...kept, ...missing] };
}

/** The CSS a node gets in its row or column: how wide it is, and how many columns its items take. */
export function cellStyle(node: SheetLayoutNode, inRow: boolean): Record<string, string | null> {
  const style: Record<string, string | null> = {};
  if (inRow) {
    const size = node.size;
    if (size?.mode === 'auto') {
      style['flex'] = '0 1 auto';
      style['max-width'] = '100%';
    } else if (size?.mode === 'fixed' && size.value) {
      style['flex'] = `0 0 ${size.value}px`;
      style['max-width'] = '100%';
    } else {
      style['flex'] = `${size?.value || 1} 1 0`;
      style['min-width'] = `min(${MIN_SHARE_WIDTH}px, 100%)`;
    }
  }
  if (node.kind === 'block' && node.columns && hasColumns(node.part)) {
    style['--block-columns'] = `repeat(${node.columns}, minmax(0, 1fr))`;
  }
  return style;
}

/** Where a part is dropped beside another: on its left or right (side by side) or above or below it. */
export type DropSide = 'left' | 'right' | 'top' | 'bottom';

/** The indexes from the layout down to the node, or null when it is not in it. */
export type LayoutPath = readonly number[];

/** The path to the block of {@code part}, or null when the layout does not place it. */
export function pathOf(node: SheetLayoutNode, part: string): number[] | null {
  if (node.kind === 'block') {
    return node.part === part ? [] : null;
  }
  for (let i = 0; i < node.children.length; i++) {
    const below = pathOf(node.children[i], part);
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
    if (node.kind === 'block' || !node.children[i]) {
      return null;
    }
    node = node.children[i];
  }
  return node;
}

/** The layout with the node at {@code path} replaced by what {@code change} makes of it (null: taken out). */
function replacedAt(
  node: SheetLayoutGroup,
  path: LayoutPath,
  change: (node: SheetLayoutNode) => SheetLayoutNode | SheetLayoutNode[] | null,
): SheetLayoutGroup {
  const [first, ...rest] = path;
  const children = node.children.flatMap((child, i) => {
    if (i !== first) {
      return [child];
    }
    const changed = rest.length
      ? child.kind === 'block'
        ? child
        : replacedAt(child, rest, change)
      : change(child);
    return changed === null ? [] : Array.isArray(changed) ? changed : [changed];
  });
  return { ...node, children };
}

/**
 * The layout tidied after a change: a row or column left empty goes, one left with a single part is replaced by it
 * (which takes its width), and a row in a row or a column in a column without a width of its own is merged into it.
 */
export function tidied(layout: SheetLayout): SheetLayout {
  const tidy = (node: SheetLayoutNode, parentKind: SheetLayoutGroup['kind']): SheetLayoutNode[] => {
    if (node.kind === 'block') {
      return [node];
    }
    const children = node.children.flatMap((child) => tidy(child, node.kind));
    if (!children.length) {
      return [];
    }
    if (children.length === 1) {
      const only = children[0];
      return [node.size ? { ...only, size: node.size } : withoutSize(only)];
    }
    if (node.kind === parentKind && !node.size) {
      return children;
    }
    return [{ ...node, children }];
  };
  return { ...layout, children: layout.children.flatMap((child) => tidy(child, 'column')) };
}

function withoutSize<T extends SheetLayoutNode>(node: T): T {
  const { size: _size, ...rest } = node;
  return rest as T;
}

/** The layout without the block of {@code part}: a skill group taken off goes back into Skills. */
export function removePart(layout: SheetLayout, part: string): SheetLayout {
  const path = pathOf(layout, part);
  return path ? tidied(replacedAt(layout, path, () => null)) : layout;
}

/**
 * The layout with the block of {@code part} (moved, or new) placed beside the block of {@code target}: in the row or
 * column the target is in when that goes the same way, else together with the target in a new row or column, which
 * takes the target's width. Dropped on itself, nothing changes.
 */
export function placePart(
  layout: SheetLayout,
  part: string,
  target: string,
  side: DropSide,
): SheetLayout {
  if (part === target) {
    return layout;
  }
  const path = pathOf(layout, part);
  const moving =
    (path && (nodeAt(layout, path) as SheetLayoutBlock | null)) ??
    (block(part) as SheetLayoutBlock);
  const without = path ? replacedAt(layout, path, () => null) : layout;
  const targetPath = pathOf(without, target);
  if (!targetPath) {
    return layout;
  }
  const kind: SheetLayoutGroup['kind'] = side === 'left' || side === 'right' ? 'row' : 'column';
  const before = side === 'left' || side === 'top';
  const parentPath = targetPath.slice(0, -1);
  const parent = nodeAt(without, parentPath) as SheetLayoutGroup;
  const placed = withoutSize(moving);
  let changed: SheetLayout;
  if (parent.kind === kind) {
    changed = replacedAt(without, targetPath, (t) => (before ? [placed, t] : [t, placed]));
  } else {
    changed = replacedAt(without, targetPath, (t) => {
      const group = {
        kind,
        children: before ? [placed, withoutSize(t)] : [withoutSize(t), placed],
      };
      return t.size ? { ...group, size: t.size } : group;
    });
  }
  return tidied(changed);
}

/** The layout with the block of {@code part} put last on the sheet, below everything. */
export function placeLast(layout: SheetLayout, part: string): SheetLayout {
  const path = pathOf(layout, part);
  const moving = path ? (nodeAt(layout, path) as SheetLayoutBlock) : block(part);
  const without = path ? replacedAt(layout, path, () => null) : layout;
  return tidied({ ...without, children: [...without.children, withoutSize(moving)] });
}

/**
 * The layout with the block of {@code part} moved one place back ({@code -1}) or on ({@code 1}) among the parts of its
 * row or column; from the end of a row or column it moves out of it, beside it. At the ends of the sheet nothing
 * changes. This is how the keys move a block.
 */
export function movePart(layout: SheetLayout, part: string, step: -1 | 1): SheetLayout {
  const path = pathOf(layout, part);
  if (!path) {
    return layout;
  }
  const index = path[path.length - 1];
  const parentPath = path.slice(0, -1);
  const parent = nodeAt(layout, parentPath) as SheetLayoutGroup;
  const to = index + step;
  if (to >= 0 && to < parent.children.length) {
    return tidied(swapIn(layout, parentPath, index, to));
  }
  if (!parentPath.length) {
    return layout;
  }
  // Out of its row or column, beside it in the one around it.
  const moving = withoutSize(parent.children[index]);
  const without = replacedAt(layout, path, () => null);
  const changed = replacedAt(without, parentPath, (group) =>
    step < 0 ? [moving, group] : [group, moving],
  );
  return tidied(changed);
}

function swapIn(
  layout: SheetLayout,
  parentPath: LayoutPath,
  from: number,
  to: number,
): SheetLayout {
  const swap = (group: SheetLayoutGroup): SheetLayoutGroup => {
    const children = [...group.children];
    [children[from], children[to]] = [children[to], children[from]];
    return { ...group, children };
  };
  if (!parentPath.length) {
    return swap(layout);
  }
  return replacedAt(layout, parentPath, (group) => swap(group as SheetLayoutGroup));
}

/** The layout with the node at {@code path} given a width in its row (null: an equal share). */
export function sizeAt(
  layout: SheetLayout,
  path: LayoutPath,
  size: SheetLayoutSize | null,
): SheetLayout {
  if (!path.length) {
    return layout;
  }
  return replacedAt(layout, path, (node) => (size ? { ...node, size } : withoutSize(node)));
}

/** The layout with the block of {@code part} showing its items in {@code columns} (0: as many as fit). */
export function columnsOf(layout: SheetLayout, part: string, columns: number): SheetLayout {
  const path = pathOf(layout, part);
  if (!path) {
    return layout;
  }
  return replacedAt(layout, path, (node) => {
    const { columns: _columns, ...rest } = node as SheetLayoutBlock;
    return columns > 0 ? { ...rest, columns } : rest;
  });
}

/** Whether a node is in a row, where its width counts. */
export function inRow(layout: SheetLayout, path: LayoutPath): boolean {
  return path.length > 0 && nodeAt(layout, path.slice(0, -1))?.kind === 'row';
}

/** The order the layout's stats block shows the stats in (abbreviations), or null for the campaign's own. */
export function statOrder(layout: SheetLayout): string[] | null {
  const path = pathOf(layout, 'stats');
  const stats = path ? (nodeAt(layout, path) as SheetLayoutBlock) : null;
  return stats?.order?.length ? stats.order : null;
}

/**
 * The campaign's stats in the order the stats block shows them: those it names first (by abbreviation, ignoring
 * case), then the rest in the campaign's order.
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
 * The layout with the stats block showing the stats in {@code order} (abbreviations); an order that is the
 * campaign's own ({@code campaign}) is left out.
 */
export function withStatOrder(
  layout: SheetLayout,
  order: readonly string[],
  campaign: readonly string[],
): SheetLayout {
  const path = pathOf(layout, 'stats');
  if (!path) {
    return layout;
  }
  const own = order.length === campaign.length && order.every((a, i) => a === campaign[i]);
  return replacedAt(layout, path, (node) => {
    const { order: _order, ...rest } = node as SheetLayoutBlock;
    return own ? rest : { ...rest, order: [...order] };
  });
}

/**
 * The layout with the stat {@code moved} put before or after the stat {@code target} in the stats block, given the
 * order the block shows them in now.
 */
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

/**
 * The layout with the row or column at {@code path} going the other way: its parts side by side ({@code row}) or one
 * below the other ({@code column}). For the sheet itself (the empty path), which is always a column, rows put all
 * its parts in one row, which wraps, and a column takes them out of it again.
 */
export function withKind(
  layout: SheetLayout,
  path: LayoutPath,
  kind: SheetLayoutGroup['kind'],
): SheetLayout {
  if (path.length) {
    return replacedAt(layout, path, (node) => (node.kind === 'block' ? node : { ...node, kind }));
  }
  const only = layout.children.length === 1 ? layout.children[0] : null;
  if (kind === 'row') {
    return only?.kind === 'row' ? layout : { ...layout, children: [row(layout.children)] };
  }
  return only?.kind === 'row' && !only.size ? { ...layout, children: only.children } : layout;
}

/** How the parts at {@code path} go: the sheet itself counts as rows when all of it is in one row. */
export function kindOf(layout: SheetLayout, path: LayoutPath): SheetLayoutGroup['kind'] {
  if (!path.length) {
    return layout.children.length === 1 && layout.children[0].kind === 'row' ? 'row' : 'column';
  }
  const node = nodeAt(layout, path);
  return node && node.kind !== 'block' ? node.kind : 'column';
}
