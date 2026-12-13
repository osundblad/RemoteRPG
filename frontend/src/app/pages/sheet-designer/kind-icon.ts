import { SheetLayoutNode } from '../../core/models';
import {
  FIELD_PREFIX,
  GROUP_PREFIX,
  HP_PREFIX,
  RESOURCE_PREFIX,
  STAT_PREFIX,
  VALUE_PREFIX,
} from '../../core/sheet-layout';
import { IconName } from '../../ui/icons';

/**
 * The icon of a part of the sheet, by what it shows: a skill group, a single stat, derived value, HP row, attribute or
 * resource, or else one of the sheet's sections.
 */
export function partIcon(part: string): IconName {
  const name = part.toLowerCase();
  return name.startsWith(GROUP_PREFIX)
    ? 'skills'
    : name.startsWith(STAT_PREFIX)
      ? 'stat'
      : name.startsWith(VALUE_PREFIX)
        ? 'sigma'
        : name.startsWith(HP_PREFIX)
          ? 'heart'
          : name.startsWith(FIELD_PREFIX)
            ? 'tag'
            : name.startsWith(RESOURCE_PREFIX)
              ? 'pips'
              : 'section';
}

/**
 * The icon of a component of a layout, the same in the palette, the outline and the properties: a box by which way
 * it lays out its components, the sheet itself (the outermost box) as a sheet.
 */
export function nodeIcon(node: SheetLayoutNode, sheetId?: string): IconName {
  switch (node.kind) {
    case 'box':
      return node.id === sheetId ? 'sheet' : node.orientation === 'row' ? 'row-box' : 'column-box';
    case 'part':
      return partIcon(node.part);
    case 'text':
      return 'text';
    case 'spacer':
      return 'spacer';
    case 'divider':
      return 'divider';
  }
}
