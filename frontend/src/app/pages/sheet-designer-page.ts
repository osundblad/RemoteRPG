import {
  afterRenderEffect,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { CharacterSheetPanel } from '../board/panels/character-sheet-panel';
import { BoardStore } from '../core/board.store';
import { CampaignCommands } from '../core/commands/campaign-commands';
import {
  SheetLayout,
  SheetLayoutBox,
  SheetLayoutNode,
  SheetLayoutSource,
  Token,
} from '../core/models';
import { sameJson } from '../core/same-json';
import {
  DEFAULT_LAYOUT,
  DropSide,
  duplicateNode,
  effectiveLayout,
  findNode,
  findPart,
  groupNodes,
  idsOf,
  insertNode,
  MAX_FIXED_HEIGHT,
  MAX_FIXED_WIDTH,
  MIN_FIXED_HEIGHT,
  MIN_FIXED_WIDTH,
  moveNode,
  moveSibling,
  moveStep,
  orderedStats,
  parentOf,
  partLabel,
  placedItems,
  placedParts,
  removeNode,
  setAttributes,
  SheetCatalog,
  statOrder,
  ungroupNode,
  withoutEmptyBoxes,
  withoutPartsOf,
  withStatOrder,
} from '../core/sheet-layout';
import { BoardActions } from './board/board-actions';
import { BackLink, PageHeader } from '../ui/page-header';
import { SaveBar } from '../ui/save-bar';
import { HasUnsavedChanges, UnsavedDrafts } from '../ui/unsaved-drafts';
import { valueOf } from '../ui/dom-events';
import { CampaignDraft } from './campaign-draft';
import { SaveRun } from './save-run';
import { DesignHistory } from './sheet-designer/design-history';
import { DesignerInspector } from './sheet-designer/designer-inspector';
import { DesignerOutline, nodeLabel, OutlinePlace } from './sheet-designer/designer-outline';
import { DesignerPalette, PaletteItem } from './sheet-designer/designer-palette';
import { dropSideAt } from './sheet-designer/drop-side';
import { SAMPLE_TOKEN, sampleSheet } from './sheet-designer/sample-sheet';
import { SheetPreview } from './sheet-designer/sheet-preview';

/**
 * The layout with a new component (from the palette) put beside {@code target}: a part it shows that is on the sheet
 * already moves into it (a preset's Stats, say). When the target was such a part, it goes at the end of the sheet.
 */
export function insertNew(
  layout: SheetLayout,
  node: SheetLayoutNode,
  target: string,
  side: DropSide,
): SheetLayout {
  const without = withoutPartsOf(layout, node);
  return findNode(without, target)
    ? insertNode(without, node, target, side)
    : insertNode(without, node, without.id, 'inside');
}

/** How wide the work area draws the sheet: as the Sheet panel on the board, as the sheet window, or the room there is. */
type PreviewWidth = 'panel' | 'window' | 'fit';
const PREVIEW_WIDTHS: Record<PreviewWidth, number | null> = { panel: 320, window: 960, fit: null };

/** What is being dragged onto the work area: a component from the palette, or one of the sheet's. */
type Dragging = { kind: 'new'; item: PaletteItem } | { kind: 'move'; id: string };

/** Where the chosen component is drawn in the work area, for its resize handles. */
interface Frame {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** A handle being dragged: which way, from where, and the size the component had. */
interface Resize {
  id: string;
  axis: 'width' | 'height';
  pointerId: number;
  start: number;
  size: number;
}

/**
 * GM: designs how the campaign's sheets look, as Android Studio's layout editor lays out an app. On the left the
 * palette (the sheet's sections and skill groups, single stats, derived values and HP rows, texts, boxes, spacers and
 * dividers) and the outline (the tree of the sheet's components); in the middle the work area, which draws the real
 * sheet of a made-up character (or of a PC/NPC) as wide as the Sheet panel, the sheet window or the page; on the right
 * the attributes of the chosen component.
 *
 * Components are dragged from the palette or within the sheet onto a component's edge (beside, above or below it) or
 * into a box; chosen by a click (Shift or Ctrl for several, to group them in a box); resized by the handles on the
 * chosen one's right and bottom edges (a double-click on one goes back to filling, or to the content's height). The
 * keys: Ctrl+Z and Ctrl+Shift+Z (or Ctrl+Y) undo and redo, Ctrl+G groups, Ctrl+Shift+G ungroups, Ctrl+D duplicates,
 * Delete takes off, Alt and the arrows move, Escape forgets the choice. A section taken off goes back to the end of
 * the sheet: the sheet always shows them all. Saved for the whole campaign; leaving with changes unsaved asks first.
 */
@Component({
  selector: 'app-sheet-designer-page',
  providers: [UnsavedDrafts, SheetPreview, { provide: BoardActions, useExisting: SheetPreview }],
  imports: [
    CharacterSheetPanel,
    DesignerInspector,
    DesignerOutline,
    DesignerPalette,
    PageHeader,
    SaveBar,
  ],
  host: { '(keydown)': 'key($event)' },
  template: `
    <main class="page">
      <app-page-header
        heading="Sheet designer"
        subtitle="How every PC and NPC sheet of the campaign is laid out."
        [back]="backLink"
      />
      <div class="designer">
        <aside class="left">
          <section class="pane palette" aria-labelledby="palette-heading">
            <h2 id="palette-heading">Components</h2>
            <app-designer-palette
              [catalog]="catalog()"
              [placed]="placed()"
              (add)="addAfterSelection($event)"
              (pick)="pickPart($event)"
              (dragStarted)="dragging = { kind: 'new', item: $event }"
              (dragEnded)="dragEnd()"
            />
          </section>
          <section class="pane outline" aria-labelledby="outline-heading">
            <h2 id="outline-heading">Outline</h2>
            <app-designer-outline
              #outline
              [layout]="draft()"
              [selected]="selection()"
              (chosen)="select($event.id, $event.add)"
              (moved)="outlineMoved($event)"
            />
          </section>
        </aside>

        <section class="work" aria-label="Work area">
          <div class="toolbar" role="toolbar" aria-label="Sheet designer tools">
            <div class="group" role="group" aria-label="Width">
              @for (w of widths; track w.value) {
                <button
                  type="button"
                  class="small"
                  [class.pressed]="width() === w.value"
                  [attr.aria-pressed]="width() === w.value"
                  [title]="w.title"
                  (click)="width.set(w.value)"
                >
                  {{ w.label }}
                </button>
              }
            </div>
            <div class="group" role="group" aria-label="Edit">
              <button
                type="button"
                class="small"
                [disabled]="!history.canUndo()"
                title="Undo (Ctrl+Z)"
                (click)="history.undo()"
              >
                Undo
              </button>
              <button
                type="button"
                class="small"
                [disabled]="!history.canRedo()"
                title="Redo (Ctrl+Shift+Z)"
                (click)="history.redo()"
              >
                Redo
              </button>
              <button
                type="button"
                class="small"
                [disabled]="!canGroup()"
                [title]="groupTitle()"
                (click)="group()"
              >
                Group in box
              </button>
              <button
                type="button"
                class="small"
                [disabled]="!canUngroup()"
                title="Put what is in the box in its place (Ctrl+Shift+G)"
                (click)="ungroup()"
              >
                Ungroup
              </button>
              <button
                type="button"
                class="small"
                [disabled]="!canDuplicate()"
                [title]="duplicateTitle()"
                (click)="duplicate()"
              >
                Duplicate
              </button>
              <button
                type="button"
                class="small"
                [disabled]="!canRemove()"
                [title]="removeTitle()"
                (click)="remove()"
              >
                Delete
              </button>
            </div>
            @if (copySources().length) {
              <label class="group">
                Copy
                <select #copySelect (change)="copyFrom(valueOf($event), copySelect)">
                  <option value="">the layout of…</option>
                  @for (source of copySources(); track source.sessionId) {
                    <option [value]="source.sessionId">{{ source.name }}</option>
                  }
                </select>
              </label>
            }
            <label class="group">
              Show
              <select [value]="token().id" (change)="showSheetOf(valueOf($event))">
                <option [value]="sampleId">A sample character</option>
                @for (choice of sheetChoices(); track choice.token.id) {
                  <option [value]="choice.token.id">{{ choice.token.label }}</option>
                }
              </select>
            </label>
          </div>
          @if (copied(); as text) {
            <p class="hint" role="status">{{ text }}</p>
          }
          <div
            #canvas
            class="canvas"
            tabindex="0"
            role="application"
            aria-label="The sheet: click a component to choose it, drag it to move it; the outline does the same with keys"
            (click)="canvasClicked($event)"
            (keydown.escape)="selection.set(emptySelection)"
            (dragstart)="canvasDragStart($event)"
            (dragend)="dragEnd()"
            (dragover)="canvasDragOver($event)"
            (dragleave)="canvasDragLeave($event)"
            (drop)="canvasDrop($event)"
          >
            <div class="sheet" [style.width]="sheetWidth()">
              <app-character-sheet-panel
                [token]="token()"
                [stats]="campaign()?.stats ?? []"
                [skills]="campaign()?.skills ?? []"
                [hitPoints]="hitPoints()"
                [trackExperience]="campaign()?.trackExperience ?? false"
                [modifierStyle]="campaign()?.statModifierStyle ?? 'CHEVRON'"
                [library]="campaign()?.gear ?? []"
                [layout]="draft()"
                [readOnly]="true"
                [design]="true"
                [selected]="selection()"
                [drop]="drop()"
              />
            </div>
            @if (frame(); as f) {
              <div
                class="frame"
                [style.left.px]="f.left"
                [style.top.px]="f.top"
                [style.width.px]="f.width"
                [style.height.px]="f.height"
              >
                <span class="frame-name">{{ selectedName() }}</span>
                <span
                  class="handle right"
                  role="separator"
                  aria-orientation="vertical"
                  title="Drag for a fixed width; double-click to fill again"
                  (pointerdown)="resizeStart($event, 'width')"
                  (dblclick)="resetSize('width')"
                ></span>
                <span
                  class="handle bottom"
                  role="separator"
                  aria-orientation="horizontal"
                  title="Drag for a fixed height (scrolling inside); double-click for the content's height"
                  (pointerdown)="resizeStart($event, 'height')"
                  (dblclick)="resetSize('height')"
                ></span>
              </div>
            }
          </div>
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
        </section>

        <aside class="pane right" aria-labelledby="attributes-heading">
          <h2 id="attributes-heading">Attributes</h2>
          @if (selectedNode(); as n) {
            <p class="chosen">{{ selectedName() }}</p>
          }
          <app-designer-inspector
            [node]="selectedNode()"
            [parent]="selectedParent()"
            [isSheet]="selectedNode()?.id === draft().id"
            [count]="selection().size"
            [canGroup]="canGroup()"
            [stats]="shownStats()"
            (attributesChange)="setSelected($event)"
            (statOrder)="setStatOrder($event)"
            (group)="group()"
            (ungroup)="ungroup()"
          />
        </aside>
      </div>
    </main>
  `,
  styles: `
    main {
      --page-width: 1700px;
      padding-top: var(--space-lg);
    }
    .designer {
      display: grid;
      grid-template-columns: 15rem minmax(0, 1fr) 17rem;
      gap: var(--space-md);
      align-items: start;
    }
    h2 {
      margin: 0 0 var(--space-xs);
      font-size: var(--text-sm);
    }
    .pane {
      padding: var(--space-sm);
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: var(--radius);
    }
    .left {
      display: flex;
      flex-direction: column;
      gap: var(--space-md);
      position: sticky;
      top: var(--space-md);
      max-height: calc(100vh - 2 * var(--space-md));
      overflow: auto;
    }
    .right {
      position: sticky;
      top: var(--space-md);
    }
    .chosen {
      margin: 0 0 var(--space-xs);
      font-weight: 600;
    }
    .work {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      min-width: 0;
    }
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-sm) var(--space-lg);
    }
    .toolbar .group {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-xs);
    }
    .pressed {
      border-color: var(--accent);
      color: var(--accent);
    }
    .canvas {
      position: relative;
      overflow: auto;
      padding: var(--space-md);
      min-height: 24rem;
      background: var(--bg, var(--panel));
      border: 1px dashed var(--border-strong);
      border-radius: var(--radius);
    }
    .sheet {
      max-width: 100%;
      margin: 0 auto;
    }
    /* The components of the sheet, marked as the designer sees them. */
    .canvas :is([data-node-id]):hover {
      outline: 1px dashed var(--border-strong);
      outline-offset: 1px;
    }
    .canvas :is([data-node-id].selected) {
      outline: 2px solid var(--accent);
      outline-offset: 1px;
    }
    .canvas :is([data-node-id])[data-drop]::after {
      content: '';
      position: absolute;
      background: var(--accent);
      border-radius: 2px;
      pointer-events: none;
      z-index: 2;
    }
    .canvas :is([data-node-id])[data-drop='left']::after {
      left: -3px;
      top: 0;
      bottom: 0;
      width: 4px;
    }
    .canvas :is([data-node-id])[data-drop='right']::after {
      right: -3px;
      top: 0;
      bottom: 0;
      width: 4px;
    }
    .canvas :is([data-node-id])[data-drop='top']::after {
      top: -3px;
      left: 0;
      right: 0;
      height: 4px;
    }
    .canvas :is([data-node-id])[data-drop='bottom']::after {
      bottom: -3px;
      left: 0;
      right: 0;
      height: 4px;
    }
    .canvas :is([data-node-id])[data-drop='inside']::after {
      inset: 0;
      background: color-mix(in srgb, var(--accent) 15%, transparent);
      border: 2px dashed var(--accent);
    }
    .frame {
      position: absolute;
      pointer-events: none;
      z-index: 3;
    }
    .frame-name {
      position: absolute;
      left: 0;
      top: -1.35rem;
      padding: 0 var(--space-xs);
      border-radius: var(--radius-sm) var(--radius-sm) 0 0;
      background: var(--accent);
      color: #fff;
      font-size: var(--text-xs);
      white-space: nowrap;
    }
    .handle {
      position: absolute;
      pointer-events: auto;
      background: var(--accent);
      border: 2px solid var(--panel);
      border-radius: 3px;
      touch-action: none;
    }
    .handle.right {
      right: -6px;
      top: 50%;
      width: 10px;
      height: 28px;
      margin-top: -14px;
      cursor: ew-resize;
    }
    .handle.bottom {
      bottom: -6px;
      left: 50%;
      width: 28px;
      height: 10px;
      margin-left: -14px;
      cursor: ns-resize;
    }
  `,
})
export class SheetDesignerPage implements HasUnsavedChanges {
  private readonly store = inject(BoardStore);
  private readonly campaignCommands = inject(CampaignCommands);
  private readonly preview = inject(SheetPreview);
  private readonly drafts = inject(UnsavedDrafts, { self: true });
  private readonly canvas = viewChild.required<ElementRef<HTMLElement>>('canvas');
  private readonly outline = viewChild.required<DesignerOutline>('outline');

  protected readonly valueOf = valueOf;
  protected readonly backLink: BackLink = {
    label: 'Campaign',
    route: '/campaign',
    ariaLabel: 'Back to the campaign',
  };
  protected readonly sampleId = SAMPLE_TOKEN.id;
  protected readonly widths: { value: PreviewWidth; label: string; title: string }[] = [
    {
      value: 'panel',
      label: 'Panel',
      title: 'As wide as the Sheet section on the left of the board',
    },
    { value: 'window', label: 'Window', title: 'As wide as the sheet window over the board' },
    { value: 'fit', label: 'Fit', title: 'As wide as there is room here' },
  ];

  protected readonly campaign = computed(() => this.store.board());
  protected readonly hitPoints = computed(
    () =>
      this.campaign()?.hitPoints ?? {
        enabled: false,
        totalHpUsed: true,
        hitLocationsUsed: false,
        tables: [],
        locationsReduceTotal: false,
      },
  );
  protected readonly catalog = computed<SheetCatalog>(() => ({
    stats: this.campaign()?.stats ?? [],
    skills: this.campaign()?.skills ?? [],
    derivedValues: this.campaign()?.derivedValues ?? [],
    hitPoints: this.hitPoints(),
  }));

  /** The layout as saved (with what it leaves out at the end) and as designed. */
  protected readonly layout = new CampaignDraft<SheetLayout>(
    () => effectiveLayout(this.campaign()?.sheetLayout, this.catalog()),
    (layout) => structuredClone(layout),
  );
  protected readonly draft = this.layout.draft;
  /** Each change is completed as the sheets draw it: a section taken off goes back to the end. */
  protected readonly history = new DesignHistory(this.draft, (layout) =>
    effectiveLayout(layout, this.catalog()),
  );
  protected readonly saveRun = new SaveRun();

  protected readonly selection = signal<ReadonlySet<string>>(new Set());
  protected readonly emptySelection: ReadonlySet<string> = new Set();
  protected readonly width = signal<PreviewWidth>('window');
  protected readonly sheetWidth = computed(() => {
    const px = PREVIEW_WIDTHS[this.width()];
    return px === null ? '100%' : `${px}px`;
  });
  /** Where a drag would drop what it drags. */
  protected readonly drop = signal<{ id: string; side: DropSide } | null>(null);
  protected dragging: Dragging | null = null;
  /** Where the chosen component is drawn, for its frame and handles. */
  protected readonly frame = signal<Frame | null>(null);
  private resizing: Resize | null = null;

  /** Whose sheet the work area shows. */
  protected readonly token = signal<Token>(SAMPLE_TOKEN);
  /** The GM's other campaigns with a layout of their own, to copy one from. */
  protected readonly copySources = signal<readonly SheetLayoutSource[]>([]);
  /** What the last copy did, said above the work area until the next change. */
  protected readonly copied = signal<string | null>(null);
  /** The PCs and NPCs with a sheet the GM can pick to see the layout with. */
  protected readonly sheetChoices = computed(() => {
    const tokens = (this.campaign()?.maps ?? []).flatMap((m) => m.tokens);
    const seen = new Set<string>();
    return this.store
      .sheets()
      .map((sheet) => ({ sheet, token: tokens.find((t) => sheet.tokenIds.includes(t.id)) }))
      .filter((c): c is { sheet: typeof c.sheet; token: Token } => {
        if (!c.token || seen.has(c.sheet.characterId)) {
          return false;
        }
        seen.add(c.sheet.characterId);
        return true;
      });
  });

  /** The parts on the sheet, in lower case, which the palette dims. */
  protected readonly placed = computed(
    () => new Set(placedParts(this.draft()).map((p) => p.toLowerCase())),
  );
  protected readonly selectedIds = computed(() => [...this.selection()]);
  protected readonly selectedNode = computed<SheetLayoutNode | null>(() => {
    const ids = this.selectedIds();
    return ids.length === 1 ? findNode(this.draft(), ids[0]) : null;
  });
  protected readonly selectedName = computed(() => {
    const node = this.selectedNode();
    return node ? nodeLabel(node, this.draft()) : '';
  });
  protected readonly selectedParent = computed(() => {
    const node = this.selectedNode();
    return node ? (parentOf(this.draft(), node.id)?.orientation ?? null) : null;
  });
  /** The stats the Stats part lists, in its order: those not placed on their own. */
  protected readonly shownStats = computed(() => {
    const placed = placedItems(this.draft()).stats;
    return orderedStats(this.catalog().stats, statOrder(this.draft()))
      .map((s) => s.abbreviation)
      .filter((a) => !placed.has(a.toLowerCase()));
  });
  protected readonly isDefault = computed(() => sameJson(this.draft(), DEFAULT_LAYOUT));

  protected readonly canGroup = computed(() => {
    const ids = this.selectedIds();
    return ids.length > 0 && !ids.includes(this.draft().id) && !!groupNodes(this.draft(), ids);
  });
  protected readonly groupTitle = computed(() =>
    this.canGroup()
      ? 'Put the chosen components in a box of their own (Ctrl+G)'
      : 'Choose components in the same box (Shift+click) to put them in a box of their own',
  );
  protected readonly canUngroup = computed(() => {
    const node = this.selectedNode();
    return node?.kind === 'box' && node.id !== this.draft().id;
  });
  protected readonly canDuplicate = computed(() => {
    const node = this.selectedNode();
    return !!node && !!duplicateNode(this.draft(), node.id);
  });
  protected readonly duplicateTitle = computed(() =>
    this.canDuplicate()
      ? 'Copy the chosen component after it (Ctrl+D)'
      : 'Texts, spacers, dividers and boxes of them can be copied; a part of the sheet is placed once',
  );
  protected readonly canRemove = computed(
    () => this.selection().size > 0 && !this.selection().has(this.draft().id),
  );
  protected readonly removeTitle = computed(
    () =>
      'Take the chosen components off the sheet (Delete); a section taken off goes back to the end of the sheet',
  );

  constructor() {
    // What is saved changed (here or elsewhere): the draft starts again from it, and so does the history.
    effect(() => {
      this.layout.stored();
      untracked(() => {
        this.history.clear();
        const ids = idsOf(this.draft());
        this.selection.update((s) => new Set([...s].filter((id) => ids.has(id))));
      });
    });
    // The sample character follows the campaign's stats, skills, hit points and gear.
    effect(() => {
      const sheet = sampleSheet(this.campaign());
      untracked(() => this.preview.show(SAMPLE_TOKEN.id, sheet));
    });
    // The layouts of the GM's other campaigns, to copy one from; none when they cannot be had.
    this.campaignCommands
      .otherSheetLayouts()
      .then((sources) => this.copySources.set(sources))
      .catch(() => this.copySources.set([]));
    // The PCs and NPCs to pick from: their sheets, loaded once the board is there.
    effect(() => {
      const tokens = (this.campaign()?.maps ?? []).flatMap((m) => m.tokens.map((t) => t.id));
      if (tokens.length) {
        untracked(() => void this.store.ensureSheets(tokens).catch(() => undefined));
      }
    });
    // The frame and handles follow the chosen component wherever it is drawn.
    afterRenderEffect(() => {
      this.draft();
      this.selection();
      this.width();
      const measured = this.measure();
      untracked(() => {
        if (!sameJson(measured, this.frame())) {
          this.frame.set(measured);
        }
      });
    });
  }

  hasUnsavedChanges(): boolean {
    return this.drafts.any();
  }

  // ---- choosing ----

  protected select(id: string, add = false): void {
    this.selection.update((s) => {
      if (!add) {
        return new Set([id]);
      }
      const next = new Set(s);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  protected pickPart(name: string): void {
    const found = findPart(this.draft(), name);
    if (found) {
      this.select(found.id);
    }
  }

  protected canvasClicked(event: MouseEvent): void {
    const id = this.nodeIdAt(event.target);
    if (id) {
      this.select(id, event.shiftKey || event.ctrlKey || event.metaKey);
    } else {
      this.selection.set(new Set());
    }
  }

  // ---- changing ----

  private change(change: (layout: SheetLayout) => SheetLayout): void {
    this.history.apply(change);
    this.saveRun.error.set(null);
    this.copied.set(null);
  }

  protected setSelected(attributes: Record<string, unknown>): void {
    const node = this.selectedNode();
    if (node) {
      this.change((layout) => setAttributes(layout, node.id, attributes));
    }
  }

  protected setStatOrder(order: string[]): void {
    const campaign = this.catalog().stats.map((s) => s.abbreviation);
    const placed = placedItems(this.draft()).stats;
    // The stats placed on their own keep their places in the order, after those listed.
    const full = [...order, ...campaign.filter((a) => placed.has(a.toLowerCase()))];
    this.change((layout) => withStatOrder(layout, full, campaign));
  }

  /** Adds a palette's component after the chosen one (into it when it is a box), or at the end of the sheet. */
  protected addAfterSelection(item: PaletteItem): void {
    const node = item.make();
    const chosen = this.selectedNode();
    this.change((layout) => {
      if (!chosen || chosen.id === layout.id) {
        return insertNew(layout, node, layout.id, 'inside');
      }
      if (chosen.kind === 'box') {
        return insertNew(layout, node, chosen.id, 'inside');
      }
      const parent = parentOf(layout, chosen.id);
      return insertNew(layout, node, chosen.id, parent?.orientation === 'row' ? 'right' : 'bottom');
    });
    this.select(node.id);
  }

  /** A row of the outline dragged onto another: its component goes just before or after it, or into the box. */
  protected outlineMoved(move: { id: string; target: string; place: OutlinePlace }): void {
    this.change((layout) =>
      move.place === 'inside'
        ? moveNode(layout, move.id, move.target, 'inside')
        : moveSibling(layout, move.id, move.target, move.place === 'after'),
    );
    this.select(move.id);
  }

  /**
   * Copies the layout of another of the GM's campaigns, as a change that can be undone; what this campaign does not
   * have (a skill group, a stat, a value or a hit location) is left out, and said so.
   */
  protected copyFrom(sessionId: string, select: HTMLSelectElement): void {
    select.value = '';
    const source = this.copySources().find((s) => s.sessionId === sessionId);
    if (!source) {
      return;
    }
    const wanted = placedParts(source.layout);
    this.change(() => structuredClone(source.layout));
    const kept = new Set(placedParts(this.draft()).map((p) => p.toLowerCase()));
    const left = wanted.filter((p) => !kept.has(p.toLowerCase())).map(partLabel);
    this.copied.set(
      `Copied the layout of ${source.name}.` +
        (left.length ? ` Left out, as this campaign does not have them: ${left.join(', ')}.` : ''),
    );
    this.selection.set(new Set());
  }

  protected group(): void {
    const grouped = groupNodes(this.draft(), this.selectedIds());
    if (grouped && this.canGroup()) {
      this.change(() => grouped.layout);
      this.select(grouped.id);
    }
  }

  protected ungroup(): void {
    const node = this.selectedNode();
    if (node?.kind === 'box' && node.id !== this.draft().id) {
      const children = node.children.map((c) => c.id);
      this.change((layout) => ungroupNode(layout, node.id));
      this.selection.set(new Set(children));
    }
  }

  protected duplicate(): void {
    const node = this.selectedNode();
    const copied = node ? duplicateNode(this.draft(), node.id) : null;
    if (copied) {
      this.change(() => copied.layout);
      this.select(copied.id);
    }
  }

  protected remove(): void {
    if (!this.canRemove()) {
      return;
    }
    const ids = this.selectedIds();
    this.change((layout) => ids.reduce((l, id) => removeNode(l, id), layout));
    this.selection.set(new Set());
  }

  protected useDefault(): void {
    this.change(() => structuredClone(DEFAULT_LAYOUT));
    this.selection.set(new Set());
  }

  protected revert(): void {
    this.layout.revert();
    this.history.clear();
    this.saveRun.error.set(null);
  }

  /** Saves the layout for everybody; the default one is saved as none, so sections added later go where they belong. */
  protected async save(): Promise<void> {
    const layout = withoutEmptyBoxes(this.draft());
    await this.saveRun.run(
      () => this.campaignCommands.saveSheetLayout(sameJson(layout, DEFAULT_LAYOUT) ? null : layout),
      'Could not save the sheet layout.',
    );
  }

  /** Shows the layout with a PC's or NPC's sheet, or the sample character's. */
  protected showSheetOf(tokenId: string): void {
    const choice = this.sheetChoices().find((c) => c.token.id === tokenId);
    if (choice) {
      this.preview.show(choice.token.id, choice.sheet);
      this.token.set(choice.token);
    } else {
      this.token.set(SAMPLE_TOKEN);
    }
  }

  // ---- keys ----

  protected key(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null;
    if (target?.closest('input, textarea, select, [contenteditable]')) {
      return;
    }
    const ctrl = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (ctrl && key === 'z') {
      if (event.shiftKey) {
        this.history.redo();
      } else {
        this.history.undo();
      }
    } else if (ctrl && key === 'y') {
      this.history.redo();
    } else if (ctrl && key === 'g') {
      if (event.shiftKey) {
        this.ungroup();
      } else {
        this.group();
      }
    } else if (ctrl && key === 'd') {
      this.duplicate();
    } else if (key === 'delete' || key === 'backspace') {
      this.remove();
    } else if (key === 'escape') {
      this.selection.set(new Set());
    } else if (event.altKey && key.startsWith('arrow')) {
      const node = this.selectedNode();
      if (!node) {
        return;
      }
      const back = key === 'arrowup' || key === 'arrowleft';
      this.change((layout) => moveStep(layout, node.id, back ? -1 : 1));
      this.outline().focus(node.id);
    } else {
      return;
    }
    event.preventDefault();
  }

  // ---- dragging ----

  /** The id of the sheet's component an element is in, or null outside the sheet. */
  private nodeIdAt(target: EventTarget | null): string | null {
    const element =
      target instanceof Element ? target.closest<HTMLElement>('[data-node-id]') : null;
    return element?.dataset['nodeId'] ?? null;
  }

  protected canvasDragStart(event: DragEvent): void {
    const id = this.nodeIdAt(event.target);
    if (!id || id === this.draft().id) {
      return;
    }
    event.stopPropagation();
    event.dataTransfer?.setData('application/x-rrpg-sheet-node', id);
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
    }
    this.dragging = { kind: 'move', id };
  }

  protected canvasDragOver(event: DragEvent): void {
    if (!this.dragging) {
      return;
    }
    const element =
      event.target instanceof Element ? event.target.closest<HTMLElement>('[data-node-id]') : null;
    const id = element?.dataset['nodeId'] ?? this.draft().id;
    const target = findNode(this.draft(), id);
    if (!target) {
      return;
    }
    event.preventDefault();
    const moving = this.dragging.kind === 'move' ? this.dragging.id : null;
    if (
      moving &&
      (moving === id || findNode(findNode(this.draft(), moving) as SheetLayoutBox, id))
    ) {
      this.drop.set(null);
      return;
    }
    const side = element
      ? dropSideAt(
          event.clientX,
          event.clientY,
          element.getBoundingClientRect(),
          target.kind === 'box',
          id === this.draft().id,
        )
      : 'inside';
    if (this.drop()?.id !== id || this.drop()?.side !== side) {
      this.drop.set({ id, side });
    }
  }

  protected canvasDragLeave(event: DragEvent): void {
    if (event.target === this.canvas().nativeElement) {
      this.drop.set(null);
    }
  }

  protected canvasDrop(event: DragEvent): void {
    const drop = this.drop();
    const dragging = this.dragging;
    event.preventDefault();
    this.dragEnd();
    if (!drop || !dragging) {
      return;
    }
    if (dragging.kind === 'new') {
      const node = dragging.item.make();
      this.change((layout) => insertNew(layout, node, drop.id, drop.side));
      this.select(node.id);
    } else {
      this.change((layout) => moveNode(layout, dragging.id, drop.id, drop.side));
      this.select(dragging.id);
    }
  }

  protected dragEnd(): void {
    this.dragging = null;
    this.drop.set(null);
  }

  // ---- resizing ----

  /** Where the chosen component is drawn in the work area, or null when one component is not chosen. */
  private measure(): Frame | null {
    const node = this.selectedNode();
    if (!node || node.id === this.draft().id) {
      return null;
    }
    const canvas = this.canvas().nativeElement;
    const element = canvas.querySelector<HTMLElement>(`[data-node-id="${CSS.escape(node.id)}"]`);
    if (!element) {
      return null;
    }
    const outer = canvas.getBoundingClientRect();
    const rect = element.getBoundingClientRect();
    return {
      left: rect.left - outer.left + canvas.scrollLeft,
      top: rect.top - outer.top + canvas.scrollTop,
      width: rect.width,
      height: rect.height,
    };
  }

  protected resizeStart(event: PointerEvent, axis: 'width' | 'height'): void {
    const node = this.selectedNode();
    const frame = this.frame();
    if (!node || !frame || event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    this.history.checkpoint();
    this.resizing = {
      id: node.id,
      axis,
      pointerId: event.pointerId,
      start: axis === 'width' ? event.clientX : event.clientY,
      size: axis === 'width' ? frame.width : frame.height,
    };
    document.addEventListener('pointermove', this.onResizeMove);
    document.addEventListener('pointerup', this.onResizeEnd);
    document.addEventListener('pointercancel', this.onResizeEnd);
  }

  private readonly onResizeMove = (event: PointerEvent): void => {
    const resize = this.resizing;
    if (!resize || resize.pointerId !== event.pointerId) {
      return;
    }
    const moved = (resize.axis === 'width' ? event.clientX : event.clientY) - resize.start;
    const [min, max] =
      resize.axis === 'width'
        ? [MIN_FIXED_WIDTH, MAX_FIXED_WIDTH]
        : [MIN_FIXED_HEIGHT, MAX_FIXED_HEIGHT];
    const value = Math.min(max, Math.max(min, Math.round((resize.size + moved) / 10) * 10));
    const changed = setAttributes(this.draft(), resize.id, {
      [resize.axis]: { mode: 'fixed', value },
      ...(resize.axis === 'width' ? { weight: null } : {}),
    });
    if (!sameJson(changed, this.draft())) {
      this.draft.set(changed);
    }
  };

  private readonly onResizeEnd = (event: PointerEvent): void => {
    if (this.resizing?.pointerId === event.pointerId) {
      this.resizing = null;
      document.removeEventListener('pointermove', this.onResizeMove);
      document.removeEventListener('pointerup', this.onResizeEnd);
      document.removeEventListener('pointercancel', this.onResizeEnd);
    }
  };

  /** A double-click on a handle: back to filling, or to the content's height. */
  protected resetSize(axis: 'width' | 'height'): void {
    this.setSelected({ [axis]: null });
  }
}
