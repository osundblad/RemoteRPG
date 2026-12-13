import { Component, computed, inject, input, output, signal } from '@angular/core';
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
  RESOURCE_PREFIX,
} from '../../core/sheet-layout';
import { valueOf } from '../../ui/dom-events';
import { Icon } from '../../ui/icon';
import { IconName } from '../../ui/icons';
import { DesignerLayout } from './designer-layout';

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

export interface PaletteGroup {
  heading: string;
  /** The kind of component the group holds, as the outline shows it. */
  icon: IconName;
  items: PaletteItem[];
}

function partItem(name: string): PaletteItem {
  return { key: name, label: partLabel(name), part: name, make: () => part(name) };
}

/** The components the palette offers for the campaign, by group. */
export function paletteOf(catalog: SheetCatalog): PaletteGroup[] {
  const groups: PaletteGroup[] = [
    { heading: 'Sections', icon: 'section', items: SHEET_SECTIONS.map(partItem) },
    {
      heading: 'Skill groups',
      icon: 'skills',
      items: skillGroupNames(catalog.skills).map((g) => partItem(groupPart(g))),
    },
    {
      heading: 'Stats',
      icon: 'stat',
      items: catalog.stats.map((s) => ({
        ...partItem(STAT_PREFIX + s.abbreviation),
        hint: s.name,
      })),
    },
    {
      heading: 'Derived values',
      icon: 'sigma',
      items: (catalog.derivedValues ?? []).map((v) => partItem(VALUE_PREFIX + v.name)),
    },
    { heading: 'Hit points', icon: 'heart', items: hpPartsOf(catalog.hitPoints).map(partItem) },
    {
      heading: 'Attributes',
      icon: 'tag',
      items: (catalog.fields ?? []).map((f) => ({
        ...partItem(FIELD_PREFIX + f.key),
        ...(f.label?.trim() ? { hint: f.label.trim() } : {}),
      })),
    },
    {
      heading: 'Resources',
      icon: 'pips',
      items: (catalog.resources ?? []).map((r) => partItem(RESOURCE_PREFIX + r.name)),
    },
    {
      heading: 'Text',
      icon: 'text',
      items: [
        { key: 'heading', label: 'Heading', make: () => text('Heading', 'heading') },
        { key: 'label', label: 'Label', make: () => text('Label', 'label') },
        { key: 'note', label: 'Note', make: () => text('A note', 'note') },
      ],
    },
    {
      heading: 'Presets',
      icon: 'preset',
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
      icon: 'row-box',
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

/** The groups with only the components whose name or hint has the words searched for (any case), and not those left empty. */
export function searched(groups: readonly PaletteGroup[], query: string): PaletteGroup[] {
  const words = query.trim().toLowerCase();
  if (!words) {
    return [...groups];
  }
  return groups
    .map((g) => ({
      ...g,
      items: g.items.filter((i) => `${i.label} ${i.hint ?? ''}`.toLowerCase().includes(words)),
    }))
    .filter((g) => g.items.length);
}

/**
 * The sheet designer's palette: the sections, skill groups, single stats, derived values and HP rows, texts, presets
 * (boxes laid out already; one with a part on the sheet moves it into the preset), boxes, spacers and dividers. One is
 * dragged onto the work area, or clicked (Enter) to go after the chosen component. A part already on the sheet is
 * ticked, its name in grey; clicking it chooses it there. Each group folds (remembered in this browser), and a search
 * keeps the components whose name or hint has the words, in their groups, shown open.
 */
@Component({
  selector: 'app-designer-palette',
  imports: [Icon],
  template: `
    <label class="search">
      <app-icon name="search" [size]="14" />
      <input
        type="search"
        name="paletteSearch"
        placeholder="Search components"
        aria-label="Search components"
        [value]="query()"
        (input)="query.set(valueOf($event))"
      />
    </label>
    @for (group of shown(); track group.heading) {
      <details
        class="group"
        [attr.aria-label]="group.heading"
        [open]="searching() || layout.isOpen(groupKey(group))"
        (toggle)="toggled(group, $event)"
      >
        <summary class="caps-label">
          <app-icon [name]="group.icon" [size]="14" />
          {{ group.heading }}
          <span class="count">{{ group.items.length }}</span>
        </summary>
        <ul class="plain-list">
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
      </details>
    } @empty {
      <p class="none">No component has "{{ query().trim() }}" in its name.</p>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    .search {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
      padding: 0 var(--space-xs);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      background: var(--field);
      color: var(--muted);
    }
    .search input {
      flex: 1;
      min-width: 0;
      border: none;
      background: none;
      padding: var(--space-2xs) 0;
      outline: none;
    }
    .search:focus-within {
      border-color: var(--accent);
    }
    summary {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
      margin-bottom: var(--space-2xs);
      font-weight: 600;
      cursor: pointer;
    }
    summary:hover {
      color: var(--text);
    }
    .count {
      margin-left: auto;
      font-weight: normal;
    }
    .none {
      margin: 0;
      color: var(--muted);
      font-size: var(--text-sm);
    }
    ul {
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

  /** Which groups are folded, shared with the page and remembered in this browser. */
  protected readonly layout = inject(DesignerLayout);
  protected readonly valueOf = valueOf;
  /** The words searched for. */
  protected readonly query = signal('');
  protected readonly searching = computed(() => this.query().trim() !== '');
  protected readonly groups = computed(() => paletteOf(this.catalog()));
  /** The groups shown: all, or those with a component the search finds, with only those. */
  protected readonly shown = computed(() => searched(this.groups(), this.query()));

  protected groupKey(group: PaletteGroup): string {
    return `palette:${group.heading}`;
  }

  /** A group folded or opened by the GM; not while searching, which opens every group it finds something in. */
  protected toggled(group: PaletteGroup, event: Event): void {
    if (!this.searching()) {
      this.layout.setOpen(this.groupKey(group), (event.target as HTMLDetailsElement).open);
    }
  }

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
