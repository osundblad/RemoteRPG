import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { BoardStore } from '../core/board.store';
import { CampaignCommands } from '../core/commands/campaign-commands';
import { HitPoints, SheetLayout, SheetLayoutNode, SheetLayoutSize } from '../core/models';
import { sameJson } from '../core/same-json';
import {
  cellStyle,
  columnsOf,
  DEFAULT_LAYOUT,
  DropSide,
  effectiveLayout,
  groupOfPart,
  hasColumns,
  inRow,
  isSkillsPart,
  kindOf,
  LayoutPath,
  MAX_BLOCK_COLUMNS,
  MAX_FIXED_WIDTH,
  MAX_SHARE,
  MIN_FIXED_WIDTH,
  movePart,
  moveStat,
  nodeAt,
  orderedStats,
  partLabel,
  partsOf,
  pathOf,
  placedParts,
  placeLast,
  placePart,
  removePart,
  sizeAt,
  skillGroups,
  statOrder,
  withKind,
} from '../core/sheet-layout';
import { valueOf } from '../ui/dom-events';
import { SaveBar } from '../ui/save-bar';
import { CampaignDraft } from './campaign-draft';
import { SaveRun } from './save-run';

/** What is chosen in the designer: a part's block, or a row or column by where it is. */
type Selection = { part: string } | { path: LayoutPath };

/** The types of a dragged part and a dragged stat on the page's drags, so only the designer's own drops count. */
const DRAG_TYPE = 'application/x-rrpg-sheet-part';
const STAT_DRAG_TYPE = 'application/x-rrpg-sheet-stat';

/** How wide the preview is: as the Sheet section on the board, or as the sheet window. */
type PreviewWidth = 'panel' | 'window';
const PREVIEW_WIDTHS: Record<PreviewWidth, number> = { panel: 320, window: 940 };

/** At most this many of a part's items are shown in its box. */
const SAMPLE_ITEMS = 8;

/**
 * GM: lays out the campaign's sheets, as in a simple UI designer. The sheet is drawn as boxes, one per part, in its
 * rows and columns as wide as they will be; a box is dragged by its grip onto another's left, right, top or bottom
 * edge to go there, or onto the sheet's bottom to go last. A box chosen (clicked) gets its width in its row, its
 * items' columns, and whether the parts around it go one below the other or side by side, in the bar above; the stats
 * in the Stats box are dragged among each other (or moved with Alt and the arrow keys) to change the order the sheets
 * show them in. Alt and the arrow keys move a box among the parts of its row or column, and Delete
 * takes a skill group off the sheet (its skills go back into Skills). The sections always stay on the sheet. Edited as
 * a draft and saved for the whole campaign; Default layout puts the sections back one below the other.
 */
@Component({
  selector: 'app-campaign-sheet-layout-editor',
  imports: [NgTemplateOutlet, SaveBar],
  template: `
    <p class="hint">
      Drag a part by its grip onto another part's edge to put it beside, above or below it; a row
      wraps when its parts do not fit, as in the narrow Sheet section on the board. Choose a part to
      set its width and columns, and whether the parts around it go in a column or a row; Alt+arrow
      keys move it, Delete takes a skill group off. Drag the stats in Stats to reorder them.
    </p>
    <div class="toolbar">
      <div class="widths" role="group" aria-label="Preview width">
        <button
          type="button"
          class="small"
          [class.pressed]="width() === 'window'"
          [attr.aria-pressed]="width() === 'window'"
          title="As in the sheet window over the board"
          (click)="width.set('window')"
        >
          Window
        </button>
        <button
          type="button"
          class="small"
          [class.pressed]="width() === 'panel'"
          [attr.aria-pressed]="width() === 'panel'"
          title="As in the Sheet section on the left of the board"
          (click)="width.set('panel')"
        >
          Panel
        </button>
      </div>
      @if (unplaced().length) {
        <div class="chips" role="group" aria-label="Skill groups not on their own">
          <span class="hint">In Skills:</span>
          @for (part of unplaced(); track part) {
            <button
              type="button"
              class="chip small"
              draggable="true"
              [title]="'Drag onto the sheet, or click to put ' + partLabel(part) + ' last'"
              (dragstart)="dragStart($event, part)"
              (dragend)="dragEnd()"
              (click)="putLast(part)"
            >
              {{ partLabel(part) }}
            </button>
          }
        </div>
      }
    </div>

    @if (selectedNode(); as node) {
      <div class="settings" role="group" [attr.aria-label]="'Settings of ' + selectedName()">
        <strong>{{ selectedName() }}</strong>
        @if (arrangePath(); as path) {
          <label>
            {{ arrangeLabel() }}
            <select [value]="kindOf(draft(), path)" (change)="arrange(path, valueOf($event))">
              <option value="column">Column, one below the other</option>
              <option value="row">Row, side by side</option>
            </select>
          </label>
        }
        @if (selectedInRow()) {
          <label>
            Width
            <select [value]="node.size?.mode ?? 'share'" (change)="setWidthMode(valueOf($event))">
              <option value="share">Share of the row</option>
              <option value="auto">As wide as needed</option>
              <option value="fixed">Fixed</option>
            </select>
          </label>
          @if ((node.size?.mode ?? 'share') === 'share') {
            <label>
              Share
              <input
                type="number"
                min="1"
                [max]="maxShare"
                [value]="node.size?.value ?? 1"
                (change)="setWidthValue(valueOf($event))"
              />
            </label>
          } @else if (node.size?.mode === 'fixed') {
            <label>
              Pixels
              <input
                type="number"
                [min]="minFixed"
                [max]="maxFixed"
                step="10"
                [value]="node.size.value ?? 240"
                (change)="setWidthValue(valueOf($event))"
              />
            </label>
          }
        }
        @if (node.kind === 'block' && hasColumns(node.part)) {
          <label>
            Columns
            <select
              [value]="'' + (node.columns ?? 0)"
              (change)="setColumns(node.part, valueOf($event))"
            >
              <option value="0">Automatic</option>
              @for (n of columnChoices; track n) {
                <option [value]="'' + n">{{ n }}</option>
              }
            </select>
          </label>
        }
        @if (selectedParent(); as parent) {
          <button type="button" class="small" (click)="selection.set({ path: parent })">
            Its {{ kindAt(parent) }}
          </button>
        }
        @if (node.kind === 'block' && groupOfPart(node.part)) {
          <button type="button" class="small" (click)="remove(node.part)">Back into Skills</button>
        }
        @if (!selectedInRow() && !(node.kind === 'block' && hasColumns(node.part))) {
          <span class="hint">As wide as the sheet; put it in a row to give it a width.</span>
        }
      </div>
    }

    <div class="preview-frame">
      <div
        class="preview"
        aria-label="Sheet layout"
        role="group"
        [style.max-width.px]="previewWidth()"
      >
        <ng-container *ngTemplateOutlet="layoutNode; context: { $implicit: draft(), path: [] }" />
        <div
          class="last"
          [class.over]="overLast()"
          (dragover)="dragOverLast($event)"
          (dragleave)="overLast.set(false)"
          (drop)="dropLast($event)"
        >
          Drop here to put it last
        </div>
      </div>
    </div>

    <ng-template #layoutNode let-node let-path="path">
      @if (node.kind === 'block') {
        <div
          class="box"
          tabindex="0"
          role="button"
          [class.selected]="isSelected(path)"
          [class.dragged]="dragged() === node.part"
          [attr.data-drop]="drop()?.part === node.part ? drop()!.side : null"
          [attr.aria-pressed]="isSelected(path)"
          [attr.aria-label]="partLabel(node.part)"
          (click)="select(node.part, $event)"
          (keydown)="key($event, node.part)"
          (dragover)="dragOver($event, node.part)"
          (dragleave)="dragLeave(node.part)"
          (drop)="dropOn($event, node.part)"
        >
          <div class="box-head">
            <span
              class="grip"
              draggable="true"
              [title]="'Drag ' + partLabel(node.part) + ' elsewhere'"
              (dragstart)="dragStart($event, node.part)"
              (dragend)="dragEnd()"
              >⠿</span
            >
            <span class="label">{{ partLabel(node.part) }}</span>
          </div>
          @if (node.part === 'stats') {
            <div class="items" role="list" aria-label="Order of the stats">
              @for (stat of shownStats(); track stat) {
                <span
                  class="item stat"
                  role="listitem"
                  tabindex="0"
                  draggable="true"
                  [class.dragged]="statDragged() === stat"
                  [attr.data-drop]="
                    statDrop()?.stat === stat ? (statDrop()!.after ? 'after' : 'before') : null
                  "
                  [title]="'Drag ' + stat + ' before or after another stat, or Alt+arrow keys'"
                  (dragstart)="statDragStart($event, stat)"
                  (dragend)="statDragEnd()"
                  (dragover)="statDragOver($event, stat)"
                  (drop)="statDropOn($event, stat)"
                  (keydown)="statKey($event, stat)"
                  >{{ stat }}</span
                >
              }
            </div>
          } @else {
            <div class="items list">
              @for (item of sampleOf(node.part); track $index) {
                <span class="item">{{ item }}</span>
              }
            </div>
          }
        </div>
      } @else {
        <div
          class="group"
          [class.row]="node.kind === 'row'"
          [class.selected]="path.length && isSelected(path)"
          [attr.data-layout]="node.kind"
        >
          @for (child of node.children; track $index; let i = $index) {
            <div class="cell" [style]="cellStyle(child, node.kind === 'row')">
              <ng-container
                *ngTemplateOutlet="
                  layoutNode;
                  context: { $implicit: child, path: childPath(path, i) }
                "
              />
            </div>
          }
        </div>
      }
    </ng-template>

    <app-save-bar
      [dirty]="layout.dirty()"
      [saving]="saveRun.saving()"
      [saved]="saveRun.saved()"
      [error]="saveRun.error()"
      (revert)="revert()"
      (save)="save()"
    >
      <button
        type="button"
        [disabled]="isDefault()"
        title="The sections one below the other, as wide as the sheet"
        (click)="useDefault()"
      >
        Default layout
      </button>
    </app-save-bar>
  `,
  styles: `
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-sm) var(--space-lg);
      margin-bottom: var(--space-sm);
    }
    .widths,
    .chips {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-xs);
    }
    .pressed {
      border-color: var(--accent);
      color: var(--accent);
    }
    .chip {
      cursor: grab;
    }
    .settings {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-sm) var(--space-md);
      margin-bottom: var(--space-sm);
      padding: var(--space-xs) var(--space-sm);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      font-size: var(--text-sm);
    }
    .settings label {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
    }
    .settings input {
      width: 5rem;
    }
    .preview-frame {
      overflow-x: auto;
      margin-bottom: var(--space-sm);
    }
    .preview {
      width: 100%;
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      padding: var(--space-sm);
      border: 1px dashed var(--border-strong);
      border-radius: var(--radius);
      box-sizing: border-box;
    }
    .group {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      min-width: 0;
      border-radius: var(--radius-sm);
    }
    .group.row {
      flex-direction: row;
      flex-wrap: wrap;
      align-items: flex-start;
    }
    .group.selected {
      outline: 2px dashed var(--accent);
      outline-offset: 2px;
    }
    .cell {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .box {
      position: relative;
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      padding: var(--space-xs) var(--space-sm) var(--space-sm);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-sm);
      background: var(--panel);
      cursor: pointer;
      font-size: var(--text-sm);
    }
    .box.selected {
      border-color: var(--accent);
      box-shadow: 0 0 0 1px var(--accent);
    }
    .box.dragged {
      opacity: 0.5;
    }
    /* Where a dragged part would go: a bar along the edge it is dropped on. */
    .box[data-drop]::after {
      content: '';
      position: absolute;
      background: var(--accent);
      border-radius: 2px;
    }
    .box[data-drop='left']::after {
      left: -4px;
      top: 0;
      bottom: 0;
      width: 4px;
    }
    .box[data-drop='right']::after {
      right: -4px;
      top: 0;
      bottom: 0;
      width: 4px;
    }
    .box[data-drop='top']::after {
      top: -4px;
      left: 0;
      right: 0;
      height: 4px;
    }
    .box[data-drop='bottom']::after {
      bottom: -4px;
      left: 0;
      right: 0;
      height: 4px;
    }
    .box-head {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
      font-weight: 600;
    }
    .grip {
      cursor: grab;
      color: var(--muted);
      user-select: none;
    }
    .items {
      display: grid;
      grid-template-columns: var(--block-columns, repeat(auto-fill, minmax(3.5rem, 1fr)));
      gap: var(--space-2xs) var(--space-sm);
      color: var(--muted);
    }
    .items.list {
      grid-template-columns: var(--block-columns, minmax(0, 1fr));
    }
    .item {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .stat {
      padding: 0 var(--space-2xs);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      text-align: center;
      cursor: grab;
    }
    .stat.dragged {
      opacity: 0.5;
    }
    .stat[data-drop='before'] {
      box-shadow: inset 3px 0 0 var(--accent);
    }
    .stat[data-drop='after'] {
      box-shadow: inset -3px 0 0 var(--accent);
    }
    .last {
      padding: var(--space-xs);
      text-align: center;
      color: var(--muted);
      font-size: var(--text-xs);
      border: 1px dashed transparent;
      border-radius: var(--radius-sm);
    }
    .last.over {
      border-color: var(--accent);
      color: var(--accent);
    }
  `,
})
export class CampaignSheetLayoutEditor {
  private readonly board = inject(BoardStore);
  private readonly campaignCommands = inject(CampaignCommands);

  private readonly skills = computed(() => this.board.board()?.skills ?? []);
  /** The layout as saved (with what it leaves out at the end, as the sheets show it) and as edited. */
  protected readonly layout = new CampaignDraft<SheetLayout>(
    () => effectiveLayout(this.board.board()?.sheetLayout, this.skills()),
    (layout) => structuredClone(layout),
  );
  protected readonly draft = this.layout.draft;
  protected readonly saveRun = new SaveRun();

  protected readonly width = signal<PreviewWidth>('window');
  protected readonly previewWidth = computed(() => PREVIEW_WIDTHS[this.width()]);
  protected readonly selection = signal<Selection | null>(null);
  /** The part being dragged, and where it would go when dropped. */
  protected readonly dragged = signal<string | null>(null);
  protected readonly drop = signal<{ part: string; side: DropSide } | null>(null);
  protected readonly overLast = signal(false);
  /** The stat being dragged in the Stats box, and which stat it would go before or after. */
  protected readonly statDragged = signal<string | null>(null);
  protected readonly statDrop = signal<{ stat: string; after: boolean } | null>(null);

  protected readonly cellStyle = cellStyle;
  protected readonly partLabel = partLabel;
  protected readonly hasColumns = hasColumns;
  protected readonly groupOfPart = groupOfPart;
  protected readonly valueOf = valueOf;
  protected readonly kindOf = kindOf;
  protected readonly maxShare = MAX_SHARE;
  protected readonly minFixed = MIN_FIXED_WIDTH;
  protected readonly maxFixed = MAX_FIXED_WIDTH;
  protected readonly columnChoices = Array.from({ length: MAX_BLOCK_COLUMNS }, (_, i) => i + 1);

  /** The skill groups not on the sheet on their own: their skills are in Skills. */
  protected readonly unplaced = computed(() => {
    const placed = new Set(placedParts(this.draft()));
    return partsOf(this.skills()).filter((p) => groupOfPart(p) !== null && !placed.has(p));
  });
  protected readonly isDefault = computed(() => sameJson(this.draft(), DEFAULT_LAYOUT));

  protected readonly selectedPath = computed<LayoutPath | null>(() => {
    const selection = this.selection();
    if (!selection) {
      return null;
    }
    return 'part' in selection ? pathOf(this.draft(), selection.part) : selection.path;
  });
  protected readonly selectedNode = computed<SheetLayoutNode | null>(() => {
    const path = this.selectedPath();
    return path && path.length ? nodeAt(this.draft(), path) : null;
  });
  protected readonly selectedName = computed(() => {
    const node = this.selectedNode();
    if (!node) {
      return '';
    }
    return node.kind === 'block'
      ? partLabel(node.part)
      : `The ${node.kind} of ${placedParts(node).map(partLabel).join(', ')}`;
  });
  /**
   * The row or column whose parts the bar arranges: the one chosen, or the one around the chosen part (the sheet
   * itself at the top).
   */
  protected readonly arrangePath = computed<LayoutPath | null>(() => {
    const path = this.selectedPath();
    const node = this.selectedNode();
    if (!path || !node) {
      return null;
    }
    return node.kind === 'block' ? path.slice(0, -1) : path;
  });
  protected readonly arrangeLabel = computed(() => {
    const path = this.arrangePath();
    if (!path) {
      return '';
    }
    if (this.selectedNode()?.kind !== 'block') {
      return 'Its parts in a';
    }
    return path.length ? 'The parts around it in a' : "The sheet's parts in a";
  });
  /** The campaign's stats by abbreviation, in their order and as the Stats box shows them. */
  private readonly campaignStats = computed(() =>
    (this.board.board()?.stats ?? []).map((s) => s.abbreviation),
  );
  protected readonly shownStats = computed(() =>
    orderedStats(
      this.campaignStats().map((abbreviation) => ({ abbreviation })),
      statOrder(this.draft()),
    ).map((s) => s.abbreviation),
  );

  protected readonly selectedInRow = computed(() => {
    const path = this.selectedPath();
    return !!path && inRow(this.draft(), path);
  });
  /** The row or column around the chosen part, unless that is the sheet itself. */
  protected readonly selectedParent = computed<LayoutPath | null>(() => {
    const path = this.selectedPath();
    return path && path.length > 1 ? path.slice(0, -1) : null;
  });

  /** Names for the items a part's box shows, as samples of what the sheets will have there. */
  private readonly samples = computed(() => {
    const board = this.board.board();
    const placedGroups = new Set(
      placedParts(this.draft())
        .map(groupOfPart)
        .filter((g): g is string => g !== null),
    );
    const groups = skillGroups(this.skills());
    const skills = new Map<string, string[]>();
    for (const skill of this.skills().filter((s) => !s.group)) {
      const group = groups.get(skill.name.toLowerCase()) ?? null;
      const part = group !== null && placedGroups.has(group) ? `skills:${group}` : 'skills';
      skills.set(part, [...(skills.get(part) ?? []), skill.name]);
    }
    // A campaign loaded from an older server may lack hit points.
    const hitPoints: HitPoints | undefined = board?.hitPoints;
    const table = hitPoints?.tables[0];
    return {
      skills,
      hp: [
        'Total HP',
        ...(hitPoints?.hitLocationsUsed ? (table?.locations ?? []) : []).map((l) => l.name),
      ],
    };
  });

  protected sampleOf(part: string): string[] {
    const samples = this.samples();
    let items: string[];
    if (isSkillsPart(part)) {
      items = samples.skills.get(part) ?? ['Skill', 'Skill'];
    } else if (part === 'hp') {
      items = samples.hp;
    } else if (part === 'gear') {
      items = ['Armor', 'Ring'];
    } else if (part === 'weapons') {
      items = ['Sword', 'Bow'];
    } else {
      items = ['The character’s description'];
    }
    return items.length > SAMPLE_ITEMS ? [...items.slice(0, SAMPLE_ITEMS - 1), '…'] : items;
  }

  protected childPath(path: LayoutPath, index: number): LayoutPath {
    return [...path, index];
  }

  protected kindAt(path: LayoutPath): string {
    return nodeAt(this.draft(), path)?.kind ?? 'row';
  }

  protected isSelected(path: LayoutPath): boolean {
    return sameJson(this.selectedPath(), path);
  }

  protected select(part: string, event: Event): void {
    event.stopPropagation();
    this.selection.set({ part });
  }

  private change(layout: SheetLayout): void {
    this.draft.set(layout);
    this.saveRun.error.set(null);
  }

  /** Alt and the arrow keys move a part, Delete takes a skill group off, Enter or Space chooses it. */
  protected key(event: KeyboardEvent, part: string): void {
    if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowLeft')) {
      this.change(movePart(this.draft(), part, -1));
    } else if (event.altKey && (event.key === 'ArrowDown' || event.key === 'ArrowRight')) {
      this.change(movePart(this.draft(), part, 1));
    } else if ((event.key === 'Delete' || event.key === 'Backspace') && groupOfPart(part)) {
      this.remove(part);
    } else if (event.key === 'Enter' || event.key === ' ') {
      this.selection.set({ part });
    } else {
      return;
    }
    event.preventDefault();
    if (pathOf(this.draft(), part)) {
      this.selection.set({ part });
      // The box is drawn anew where it went: the focus follows it.
      setTimeout(() =>
        document
          .querySelector<HTMLElement>(`.box[aria-label="${CSS.escape(partLabel(part))}"]`)
          ?.focus(),
      );
    }
  }

  protected remove(part: string): void {
    this.change(removePart(this.draft(), part));
    this.selection.set(null);
  }

  protected putLast(part: string): void {
    this.change(placeLast(this.draft(), part));
    this.selection.set({ part });
  }

  protected setColumns(part: string, value: string): void {
    this.change(columnsOf(this.draft(), part, Number(value) || 0));
  }

  protected setWidthMode(mode: string): void {
    const path = this.selectedPath();
    const node = this.selectedNode();
    if (!path || !node) {
      return;
    }
    const size: SheetLayoutSize | null =
      mode === 'auto'
        ? { mode: 'auto' }
        : mode === 'fixed'
          ? { mode: 'fixed', value: node.size?.mode === 'fixed' ? node.size.value : 240 }
          : null;
    this.change(sizeAt(this.draft(), path, size));
  }

  protected setWidthValue(value: string): void {
    const path = this.selectedPath();
    const node = this.selectedNode();
    const n = Math.round(Number(value));
    if (!path || !node || !Number.isFinite(n)) {
      return;
    }
    const fixed = node.size?.mode === 'fixed';
    const clamped = fixed
      ? Math.min(MAX_FIXED_WIDTH, Math.max(MIN_FIXED_WIDTH, n))
      : Math.min(MAX_SHARE, Math.max(1, n));
    const size: SheetLayoutSize | null = fixed
      ? { mode: 'fixed', value: clamped }
      : clamped === 1
        ? null
        : { mode: 'share', value: clamped };
    this.change(sizeAt(this.draft(), path, size));
  }

  protected dragStart(event: DragEvent, part: string): void {
    event.stopPropagation();
    event.dataTransfer?.setData(DRAG_TYPE, part);
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
    }
    this.dragged.set(part);
  }

  protected dragEnd(): void {
    this.dragged.set(null);
    this.drop.set(null);
    this.overLast.set(false);
  }

  /** Over a part: the edge the pointer is nearest is where the dragged part would go. */
  protected dragOver(event: DragEvent, part: string): void {
    const dragged = this.dragged();
    if (!dragged || dragged === part) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.drop.set({ part, side: nearestSide(event.clientX, event.clientY, rect) });
  }

  protected dragLeave(part: string): void {
    if (this.drop()?.part === part) {
      this.drop.set(null);
    }
  }

  protected dropOn(event: DragEvent, part: string): void {
    const dragged = this.dragged();
    const drop = this.drop();
    event.preventDefault();
    event.stopPropagation();
    if (dragged && drop && drop.part === part) {
      this.change(placePart(this.draft(), dragged, part, drop.side));
      this.selection.set({ part: dragged });
    }
    this.dragEnd();
  }

  protected dragOverLast(event: DragEvent): void {
    if (this.dragged()) {
      event.preventDefault();
      this.overLast.set(true);
    }
  }

  protected dropLast(event: DragEvent): void {
    event.preventDefault();
    const dragged = this.dragged();
    if (dragged) {
      this.putLast(dragged);
    }
    this.dragEnd();
  }

  protected arrange(path: LayoutPath, kind: string): void {
    this.change(withKind(this.draft(), path, kind === 'row' ? 'row' : 'column'));
  }

  protected statDragStart(event: DragEvent, stat: string): void {
    event.stopPropagation();
    event.dataTransfer?.setData(STAT_DRAG_TYPE, stat);
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
    }
    this.statDragged.set(stat);
  }

  protected statDragEnd(): void {
    this.statDragged.set(null);
    this.statDrop.set(null);
  }

  /** Over a stat: the half the pointer is on says whether the dragged stat goes before or after it. */
  protected statDragOver(event: DragEvent, stat: string): void {
    const dragged = this.statDragged();
    if (!dragged || dragged === stat) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.statDrop.set({ stat, after: event.clientX > rect.left + rect.width / 2 });
  }

  protected statDropOn(event: DragEvent, stat: string): void {
    const dragged = this.statDragged();
    const drop = this.statDrop();
    event.preventDefault();
    event.stopPropagation();
    if (dragged && drop?.stat === stat) {
      this.change(
        moveStat(this.draft(), this.shownStats(), this.campaignStats(), dragged, stat, drop.after),
      );
    }
    this.statDragEnd();
  }

  /** Alt and the arrow keys move a stat one place back or on; the box's own keys are left alone. */
  protected statKey(event: KeyboardEvent, stat: string): void {
    const back = event.key === 'ArrowLeft' || event.key === 'ArrowUp';
    const on = event.key === 'ArrowRight' || event.key === 'ArrowDown';
    event.stopPropagation();
    if (!event.altKey || (!back && !on)) {
      return;
    }
    event.preventDefault();
    const shown = this.shownStats();
    const target = shown[shown.indexOf(stat) + (back ? -1 : 1)];
    if (target) {
      this.change(moveStat(this.draft(), shown, this.campaignStats(), stat, target, on));
      setTimeout(() =>
        document.querySelector<HTMLElement>(`.stat[title^="Drag ${CSS.escape(stat)} "]`)?.focus(),
      );
    }
  }

  protected useDefault(): void {
    this.change(structuredClone(DEFAULT_LAYOUT));
    this.selection.set(null);
  }

  protected revert(): void {
    this.layout.revert();
    this.saveRun.error.set(null);
  }

  /** Saves the layout for everybody; the default one is saved as none, so later sections show where they belong. */
  protected async save(): Promise<void> {
    const draft = this.draft();
    await this.saveRun.run(
      () => this.campaignCommands.saveSheetLayout(sameJson(draft, DEFAULT_LAYOUT) ? null : draft),
      'Could not save the sheet layout.',
    );
  }
}

/** The edge of {@code rect} nearest to the point: left or right, top or bottom, by distance relative to its size. */
export function nearestSide(x: number, y: number, rect: DOMRect): DropSide {
  const fx = rect.width ? (x - rect.left) / rect.width : 0.5;
  const fy = rect.height ? (y - rect.top) / rect.height : 0.5;
  const distances: [DropSide, number][] = [
    ['left', fx],
    ['right', 1 - fx],
    ['top', fy],
    ['bottom', 1 - fy],
  ];
  return distances.reduce((best, d) => (d[1] < best[1] ? d : best))[0];
}
