import { Component, computed, input, output } from '@angular/core';
import { SheetLayoutNode } from '../../core/models';
import {
  column,
  divider,
  groupPart,
  hpPartsOf,
  part,
  partLabel,
  row,
  SHEET_SECTIONS,
  SheetCatalog,
  skillGroupNames,
  spacer,
  STAT_PREFIX,
  text,
  VALUE_PREFIX,
  FIELD_PREFIX,
} from '../../core/sheet-layout';

/** A component the palette offers: a part of the sheet (placed once) or a box, text, spacer or divider (any number). */
export interface PaletteItem {
  key: string;
  label: string;
  /** The part it places; none for the components there can be several of. */
  part?: string;
  /** A new component for the sheet. */
  make: () => SheetLayoutNode;
  hint?: string;
}

interface PaletteGroup {
  heading: string;
  items: PaletteItem[];
}

function partItem(name: string): PaletteItem {
  return { key: name, label: partLabel(name), part: name, make: () => part(name) };
}

/** The components the palette offers for the campaign, by group. */
export function paletteOf(catalog: SheetCatalog): PaletteGroup[] {
  const groups: PaletteGroup[] = [
    { heading: 'Sections', items: SHEET_SECTIONS.map(partItem) },
    {
      heading: 'Skill groups',
      items: skillGroupNames(catalog.skills).map((g) => partItem(groupPart(g))),
    },
    {
      heading: 'Stats',
      items: catalog.stats.map((s) => ({
        ...partItem(STAT_PREFIX + s.abbreviation),
        hint: s.name,
      })),
    },
    {
      heading: 'Derived values',
      items: (catalog.derivedValues ?? []).map((v) => partItem(VALUE_PREFIX + v.name)),
    },
    { heading: 'Hit points', items: hpPartsOf(catalog.hitPoints).map(partItem) },
    {
      heading: 'Attributes',
      items: (catalog.fields ?? []).map((f) => ({
        ...partItem(FIELD_PREFIX + f.key),
        ...(f.label?.trim() ? { hint: f.label.trim() } : {}),
      })),
    },
    {
      heading: 'Text',
      items: [
        { key: 'heading', label: 'Heading', make: () => text('Heading', 'heading') },
        { key: 'label', label: 'Label', make: () => text('Label', 'label') },
        { key: 'note', label: 'Note', make: () => text('A note', 'note') },
      ],
    },
    {
      heading: 'Presets',
      items: [
        {
          key: 'two-columns',
          label: 'Two columns',
          hint: 'Side by side, to drop into',
          make: () => row([column([]), column([])]),
        },
        {
          key: 'three-columns',
          label: 'Three columns',
          make: () => row([column([]), column([]), column([])]),
        },
        {
          key: 'wide-narrow',
          label: 'Wide and narrow',
          hint: '2 + 1, to drop into',
          make: () => row([column([], { weight: 2 }), column([])]),
        },
        {
          key: 'narrow-wide',
          label: 'Narrow and wide',
          hint: '1 + 2, to drop into',
          make: () => row([column([]), column([], { weight: 2 })]),
        },
        {
          key: 'framed-box',
          label: 'Framed box',
          hint: 'With a title',
          make: () => column([], { title: 'Title', frame: 'line' }),
        },
        {
          key: 'stats-weapons',
          label: 'Stats beside weapons',
          make: () => row([part('stats', { columns: 2 }), part('weapons', { weight: 2 })]),
        },
        {
          key: 'hp-gear',
          label: 'Hit points beside gear',
          make: () => row([part('hp'), part('gear')]),
        },
      ],
    },
    {
      heading: 'Layout',
      items: [
        { key: 'row', label: 'Row box', hint: 'Side by side', make: () => row([]) },
        { key: 'column', label: 'Column box', hint: 'One below the other', make: () => column([]) },
        { key: 'spacer', label: 'Spacer', make: () => spacer() },
        { key: 'divider', label: 'Divider', make: () => divider() },
      ],
    },
  ];
  return groups.filter((g) => g.items.length);
}

/**
 * The sheet designer's palette: the sections, skill groups, single stats, derived values and HP rows, texts, presets
 * (boxes laid out already; one with a part on the sheet moves it into the preset), boxes, spacers and dividers. One is
 * dragged onto the work area, or clicked (Enter) to go after the chosen component. A part already on the sheet is
 * ticked, its name in grey; clicking it chooses it there.
 */
@Component({
  selector: 'app-designer-palette',
  template: `
    @for (group of groups(); track group.heading) {
      <section class="group" [attr.aria-label]="group.heading">
        <h3>{{ group.heading }}</h3>
        <ul>
          @for (item of group.items; track item.key) {
            <li>
              <button
                type="button"
                class="item"
                [class.placed]="isPlaced(item)"
                [attr.draggable]="isPlaced(item) ? null : 'true'"
                [title]="titleOf(item)"
                (dragstart)="dragStart($event, item)"
                (dragend)="dragEnded.emit()"
                (click)="clicked(item, $event)"
              >
                @if (isPlaced(item)) {
                  <span class="tick" aria-hidden="true">✓</span>
                }
                {{ item.label }}
                @if (item.hint) {
                  <span class="hint">{{ item.hint }}</span>
                }
              </button>
            </li>
          }
        </ul>
      </section>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    h3 {
      margin: 0 0 var(--space-2xs);
      color: var(--muted);
      font-size: var(--text-xs);
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2xs);
    }
    .item {
      padding: 0.1rem var(--space-xs);
      font-size: var(--text-sm);
      cursor: grab;
    }
    /* On the sheet already: ticked and in grey, but not looking off, as a click chooses it there. */
    .item.placed {
      color: var(--muted);
      cursor: pointer;
    }
    .tick {
      color: var(--accent);
    }
    .hint {
      color: var(--muted);
      font-size: var(--text-xs);
    }
  `,
})
export class DesignerPalette {
  readonly catalog = input.required<SheetCatalog>();
  /** The parts on the sheet, in lower case. */
  readonly placed = input<ReadonlySet<string>>(new Set());
  /** A click (or Enter) on a component not on the sheet: add it after the chosen one. */
  readonly add = output<PaletteItem>();
  /** A click on a part on the sheet: choose it there. */
  readonly pick = output<string>();
  readonly dragStarted = output<PaletteItem>();
  readonly dragEnded = output<void>();

  protected readonly groups = computed(() => paletteOf(this.catalog()));

  protected isPlaced(item: PaletteItem): boolean {
    return !!item.part && this.placed().has(item.part.toLowerCase());
  }

  protected titleOf(item: PaletteItem): string {
    return this.isPlaced(item)
      ? `${item.label} is on the sheet: click to choose it there`
      : `Drag ${item.label} onto the sheet, or click to put it after the chosen component`;
  }

  /**
   * Adds the component, or chooses the part where it is on the sheet. The second click of a double-click (detail 2)
   * does nothing, so a habit of double-clicking adds a box once.
   */
  protected clicked(item: PaletteItem, event: MouseEvent): void {
    if (event.detail > 1) {
      return;
    }
    if (this.isPlaced(item)) {
      this.pick.emit(item.part!);
    } else {
      this.add.emit(item);
    }
  }

  protected dragStart(event: DragEvent, item: PaletteItem): void {
    if (this.isPlaced(item)) {
      event.preventDefault();
      return;
    }
    event.dataTransfer?.setData('application/x-rrpg-sheet-new', item.key);
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'copy';
    }
    this.dragStarted.emit(item);
  }
}
