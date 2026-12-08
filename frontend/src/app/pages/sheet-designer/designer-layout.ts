import { effect, Injectable, signal } from '@angular/core';
import { isRecord } from '../../core/plain-values';
import { readJson, writeJson } from '../../core/storage';

/** Where the sheet designer's own layout is remembered, in this browser. */
export const DESIGNER_LAYOUT_KEY = 'rrpg.sheetDesigner';

/**
 * The widths, in pixels, the sheet designer's sidebars start at and may be dragged between: the components and the
 * outline on the left, the properties on the right.
 */
export const DESIGNER_WIDTHS = {
  left: { default: 240, min: 180, max: 480 },
  right: { default: 272, min: 220, max: 480 },
} as const;

type Side = keyof typeof DESIGNER_WIDTHS;

/** A width as stored, kept within its side's bounds; the default when there is none or it is not a number. */
function widthOf(stored: Record<string, unknown>, side: Side): number {
  const { default: fallback, min, max } = DESIGNER_WIDTHS[side];
  const width = stored[`${side}Width`];
  return typeof width === 'number' && Number.isFinite(width)
    ? Math.min(max, Math.max(min, Math.round(width)))
    : fallback;
}

/** Whether a sidebar is open as stored: open unless put away. */
function openOf(stored: Record<string, unknown>, side: Side): boolean {
  return stored[`${side}Open`] !== false;
}

/** The groups whose open state was changed from their default, as stored: true open, false folded. */
function groupsOf(stored: Record<string, unknown>): Record<string, boolean> {
  const groups = isRecord(stored['groups']) ? stored['groups'] : {};
  return Object.fromEntries(
    Object.entries(groups).filter(
      (entry): entry is [string, boolean] => typeof entry[1] === 'boolean',
    ),
  );
}

/**
 * How the GM has arranged the sheet designer, remembered across page loads in this browser: how wide each sidebar is,
 * whether it is open or put away to give the sheet room, and which groups (of the palette and of the properties) are
 * open or folded. Provided by the designer page, for its palette and properties to share; nothing of it is the
 * campaign's.
 */
@Injectable()
export class DesignerLayout {
  readonly widths = DESIGNER_WIDTHS;

  private readonly stored = readJson(DESIGNER_LAYOUT_KEY, isRecord, {});
  /** The sidebars' widths, as dragged. */
  readonly leftWidth = signal(widthOf(this.stored, 'left'));
  readonly rightWidth = signal(widthOf(this.stored, 'right'));
  /** Whether each sidebar is shown; put away, it leaves a slim rail with a button to show it again. */
  readonly leftOpen = signal(openOf(this.stored, 'left'));
  readonly rightOpen = signal(openOf(this.stored, 'right'));
  /** The groups opened or folded, by key, where that is not their default. */
  private readonly groups = signal<Readonly<Record<string, boolean>>>(groupsOf(this.stored));

  constructor() {
    effect(() => {
      writeJson(DESIGNER_LAYOUT_KEY, {
        leftWidth: this.leftWidth(),
        rightWidth: this.rightWidth(),
        leftOpen: this.leftOpen(),
        rightOpen: this.rightOpen(),
        groups: this.groups(),
      });
    });
  }

  /** Whether a group is open: as the GM left it, else {@code byDefault}. */
  isOpen(key: string, byDefault = true): boolean {
    return this.groups()[key] ?? byDefault;
  }

  /** Opens or folds a group; its default needs no remembering. */
  setOpen(key: string, open: boolean, byDefault = true): void {
    this.groups.update((groups) => {
      const { [key]: _, ...others } = groups;
      return open === byDefault ? others : { ...others, [key]: open };
    });
  }
}
