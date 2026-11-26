import {
  afterRenderEffect,
  Component,
  computed,
  effect,
  ElementRef,
  DestroyRef,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { TabItem, TabPanel, Tabs } from '../ui/tabs';
import { downloadText, sheetFileName } from '../core/download';
import { CharacterSheetPanel } from '../board/panels/character-sheet-panel';
import { BoardStore } from '../core/board.store';
import { CampaignCommands } from '../core/commands/campaign-commands';
import {
  fieldLabel,
  SheetLayout,
  SheetLayoutBox,
  SheetLayoutNode,
  SheetLayouts,
  SheetLayoutSource,
  Token,
} from '../core/models';
import { sameJson } from '../core/same-json';
import {
  DEFAULT_LAYOUT,
  DropSide,
  duplicateNode,
  effectiveLayout,
  fieldOfPart,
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
  shareOf,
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
import { stringify } from 'yaml';
import { layoutsFromText, SHEET_LAYOUT_TEMPLATES } from '../core/sheet-layout-templates';
import { LayoutFileNames, sheetLayoutToFile } from '../core/sheet-layout-yaml';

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
/** How wide the board's Sheet section draws a sheet, which the Panel tab draws it at. */
const PANEL_WIDTH = 320;
/** How wide the sheet window opens, which the Full sheet tab draws it at until its edge is dragged. */
const WINDOW_WIDTH = 960;
/** How narrow the sheet window gets. */
const MIN_WINDOW_WIDTH = 280;

/** Which layout the designer shows: the full sheet's or the Sheet panel's. */
type DesignTab = 'full' | 'panel';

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
  /** Whether the size has changed yet: a press that moves nothing changes nothing, nor adds a step to undo. */
  started: boolean;
}

/**
 * GM: designs how the campaign's sheets look, as Android Studio's layout editor lays out an app. On the left the
 * palette (the sheet's sections and skill groups, single stats, derived values and HP rows, texts, boxes, spacers and
 * dividers) and the outline (the tree of the sheet's components); in the middle the work area, which draws the real
 * sheet of a made-up character (or of a PC/NPC) as wide as the Sheet panel, the sheet window or the page; on the right
 * the properties of the chosen component.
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
    TabPanel,
    Tabs,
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
      >
        <!-- For both layouts at once, the full sheet's and the panel's: the page's, not a tab's. -->
        <div class="layout-actions" role="group" aria-label="Layouts">
          <label class="group">
            Start from
            <select #templateSelect (change)="useTemplate(valueOf($event), templateSelect)">
              <option value="">a template…</option>
              @for (template of templates; track template.key) {
                <option [value]="template.key">{{ template.name }}</option>
              }
            </select>
          </label>
          @if (copySources().length) {
            <label class="group">
              Copy
              <select #copySelect (change)="copyFrom(valueOf($event), copySelect)">
                <option value="">the layouts of…</option>
                @for (source of copySources(); track source.sessionId) {
                  <option [value]="source.sessionId">{{ source.name }}</option>
                }
              </select>
            </label>
          }
          <button
            type="button"
            class="small"
            title="Download the full sheet's and the panel's layouts as a file (YAML)"
            (click)="download()"
          >
            Download layout
          </button>
          <button
            type="button"
            class="small"
            title="Take the layouts of a layout file, or of a rules file (YAML); Save keeps them"
            (click)="layoutFile.click()"
          >
            Upload layout
          </button>
          <input
            #layoutFile
            type="file"
            accept=".yaml,.yml,application/yaml,text/yaml"
            hidden
            (change)="upload($event)"
          />
        </div>
      </app-page-header>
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
          <div class="tab-row">
            <app-tabs
              label="Which layout"
              idPrefix="layout"
              look="underline"
              [tabs]="tabs"
              [selected]="tab()"
              (chosen)="showTab($event)"
            />
            <!-- Not an edit: which character the layouts are drawn with; beside the tabs, as both choose what is seen. -->
            <label
              class="group preview"
              title="Which character's sheet the layout is drawn with; it changes nothing"
            >
              Preview with
              <!-- Selected per option: a value set on the select comes before its options have theirs. -->
              <select (change)="showSheetOf(valueOf($event))">
                <option [value]="sampleId" [selected]="token().id === sampleId">
                  A sample character
                </option>
                @for (choice of sheetChoices(); track choice.token.id) {
                  <option [value]="choice.token.id" [selected]="token().id === choice.token.id">
                    {{ choice.token.label }}
                  </option>
                }
              </select>
            </label>
          </div>
          <div class="tab-content" appTabPanel="layout" [tab]="tab()">
            @if (following()) {
              <p class="hint" role="status">
                The panel shows the full sheet's layout until you change something here; then it has
                one of its own, showing only what you place in it.
              </p>
            }
            <div class="toolbar" role="toolbar" aria-label="Sheet designer tools">
              <div class="group" role="group" aria-label="Edit">
                <button
                  type="button"
                  class="small"
                  [disabled]="!history().canUndo()"
                  title="Undo (Ctrl+Z)"
                  (click)="history().undo()"
                >
                  Undo
                </button>
                <button
                  type="button"
                  class="small"
                  [disabled]="!history().canRedo()"
                  title="Redo (Ctrl+Shift+Z)"
                  (click)="history().redo()"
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
              <div class="sheet" [style.width.px]="sheetWidth()">
                @if (tab() === 'full') {
                  <!-- The sheet window's right edge: dragged, the sheet is drawn as a window that wide shows it. -->
                  <span
                    class="window-edge"
                    role="slider"
                    tabindex="0"
                    aria-label="Width of the sheet window"
                    aria-orientation="horizontal"
                    [attr.aria-valuemin]="minWindowWidth"
                    [attr.aria-valuemax]="maxWindowWidth()"
                    [attr.aria-valuenow]="windowWidth()"
                    [attr.aria-valuetext]="windowWidth() + ' pixels'"
                    [title]="
                      'The sheet window, ' +
                      windowWidth() +
                      ' px wide: drag to draw it as a wider or narrower window shows it; double-click for the width it opens at'
                    "
                    (pointerdown)="edgeStart($event)"
                    (pointermove)="edgeMove($event)"
                    (pointerup)="edgeEnd($event)"
                    (pointercancel)="edgeEnd($event)"
                    (click)="$event.stopPropagation()"
                    (dblclick)="windowWidth.set(defaultWindowWidth)"
                    (keydown)="edgeKey($event)"
                  ></span>
                  <span class="window-width" aria-hidden="true">{{ windowWidth() }} px</span>
                }
                <app-character-sheet-panel
                  [token]="token()"
                  [stats]="campaign()?.stats ?? []"
                  [skills]="campaign()?.skills ?? []"
                  [hitPoints]="hitPoints()"
                  [fields]="campaign()?.fields ?? []"
                  [trackExperience]="campaign()?.trackExperience ?? false"
                  [modifierStyle]="campaign()?.statModifierStyle ?? 'CHEVRON'"
                  [library]="campaign()?.gear ?? []"
                  [layout]="full.draft()"
                  [panelLayout]="panel.draft()"
                  [view]="tab() === 'panel' ? 'panel' : 'window'"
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
              [dirty]="dirty()"
              [saving]="saveRun.saving()"
              [saved]="saveRun.saved()"
              [error]="saveRun.error()"
              (revert)="revert()"
              (save)="save()"
            >
              @if (tab() === 'panel') {
                <button
                  type="button"
                  [disabled]="following()"
                  title="The panel shows the full sheet's layout again"
                  (click)="followFullSheet()"
                >
                  Follow the full sheet
                </button>
              } @else {
                <button
                  type="button"
                  [disabled]="isDefault()"
                  title="The sections one below the other, as wide as the sheet"
                  (click)="useDefault()"
                >
                  Default layout
                </button>
              }
            </app-save-bar>
          </div>
        </section>

        <aside class="pane right" aria-labelledby="properties-heading">
          <h2 id="properties-heading">Properties</h2>
          @if (selectedNode(); as n) {
            <p class="chosen">{{ selectedName() }}</p>
          }
          <app-designer-inspector
            [node]="selectedNode()"
            [parent]="selectedParent()"
            [share]="selectedShare()"
            [isSheet]="selectedNode()?.id === draft().id"
            [defaultName]="selectedDefaultName()"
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
    .tab-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-xs) var(--space-sm);
      border-bottom: 1px solid var(--border);
      padding-bottom: var(--space-xs);
    }
    .tab-content {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      min-width: 0;
    }
    .layout-actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      align-items: center;
      gap: var(--space-xs) var(--space-sm);
    }
    .layout-actions .group {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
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
    .tab-row .preview {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
      margin-left: auto;
    }
    /* Only as wide as the longest name needs, up to a limit; the header and the tab row keep their room. */
    .layout-actions select,
    .tab-row .preview select {
      width: auto;
      max-width: 13rem;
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
      position: relative;
      max-width: 100%;
      margin: 0 auto;
    }
    /* The full sheet's right edge, dragged to draw it as a wider or narrower sheet window. */
    .window-edge {
      position: absolute;
      top: 0;
      bottom: 0;
      right: calc(-1 * var(--space-sm));
      width: var(--space-sm);
      cursor: ew-resize;
      touch-action: none;
      border-right: 2px dashed var(--border-strong);
      z-index: 1;
    }
    .window-edge:hover,
    .window-edge:focus-visible,
    .window-edge.active {
      border-right-color: var(--accent);
    }
    .window-width {
      position: absolute;
      top: calc(-1 * var(--space-md));
      right: calc(-1 * var(--space-sm));
      color: var(--muted);
      font-size: var(--text-xs);
      line-height: 1;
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
    fields: this.campaign()?.fields ?? [],
  }));

  /** The full sheet's layout as saved (with what it leaves out at the end) and as designed. */
  protected readonly full = new CampaignDraft<SheetLayout>(
    () => effectiveLayout(this.campaign()?.sheetLayout, this.catalog()),
    (layout) => structuredClone(layout),
  );
  /** The panel's own layout as saved and as designed; null while it shows the full sheet's. */
  protected readonly panel = new CampaignDraft<SheetLayout | null>(
    () => {
      const own = this.campaign()?.sheetPanelLayout;
      return own ? effectiveLayout(own, this.catalog(), { complete: false }) : null;
    },
    (layout) => structuredClone(layout),
  );
  /** Each change to the full sheet is completed as the sheets draw it: a section taken off goes back to the end. */
  private readonly fullHistory = new DesignHistory(this.full.draft, (layout) =>
    effectiveLayout(layout, this.catalog()),
  );
  /** The panel's own layout shows only what it places: nothing is added to it. */
  private readonly panelHistory = new DesignHistory<SheetLayout | null>(
    this.panel.draft,
    (layout) => (layout ? effectiveLayout(layout, this.catalog(), { complete: false }) : null),
  );
  /** Which layout is designed: the full sheet's, in the sheet window, or the Sheet panel's. */
  protected readonly tab = signal<DesignTab>('full');
  protected readonly tabs: TabItem<DesignTab>[] = [
    { id: 'full', label: 'Full sheet', title: 'The sheet window, where sheets are also edited' },
    {
      id: 'panel',
      label: 'Panel',
      title: 'The Sheet section on the left of the board, for play',
    },
  ];
  /** The layout of the tab shown, as it is drawn: the panel's while it follows is the full sheet's. */
  protected readonly draft = computed<SheetLayout>(() =>
    this.tab() === 'panel' ? (this.panel.draft() ?? this.full.draft()) : this.full.draft(),
  );
  /** The panel tab, while the panel shows the full sheet's layout. */
  protected readonly following = computed(
    () => this.tab() === 'panel' && this.panel.draft() === null,
  );
  protected readonly history = computed<{
    canUndo(): boolean;
    canRedo(): boolean;
    undo(): void;
    redo(): void;
    checkpoint(): void;
  }>(() => (this.tab() === 'panel' ? this.panelHistory : this.fullHistory));
  protected readonly dirty = computed(() => this.full.dirty() || this.panel.dirty());
  protected readonly templates = SHEET_LAYOUT_TEMPLATES;
  protected readonly saveRun = new SaveRun();

  protected readonly selection = signal<ReadonlySet<string>>(new Set());
  protected readonly emptySelection: ReadonlySet<string> = new Set();
  protected readonly defaultWindowWidth = WINDOW_WIDTH;
  protected readonly minWindowWidth = MIN_WINDOW_WIDTH;
  /** How wide the Full sheet tab draws the sheet: the sheet window's width, dragged by its edge. */
  protected readonly windowWidth = signal(WINDOW_WIDTH);
  /** As wide as the work area has room for, as a window cannot be wider than the screen. */
  protected readonly maxWindowWidth = signal(MAX_FIXED_WIDTH);
  /** How wide the tab shown draws the sheet: the Sheet section's width, or the sheet window's. */
  protected readonly sheetWidth = computed(() =>
    this.tab() === 'panel' ? PANEL_WIDTH : this.windowWidth(),
  );
  /** The edge being dragged: where the pointer and the width were when it was pressed. */
  private edgeDrag: { x: number; width: number } | null = null;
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
  /** The PCs and NPCs with a sheet the GM can pick to see the layout with, by name. */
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
      })
      .sort((a, b) => a.token.label.localeCompare(b.token.label, undefined, { numeric: true }));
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
  /** What the sheet calls the chosen part without a display name: an attribute by its label. */
  protected readonly selectedDefaultName = computed(() => {
    const node = this.selectedNode();
    if (node?.kind !== 'part') {
      return '';
    }
    const key = fieldOfPart(node.part)?.toLowerCase();
    const field = this.catalog().fields?.find((f) => f.key.toLowerCase() === key);
    return field ? fieldLabel(field) : partLabel(node.part);
  });
  /** The chosen component's weight and its row's, when it fills a row. */
  protected readonly selectedShare = computed(() => {
    const node = this.selectedNode();
    return node ? shareOf(this.draft(), node.id) : null;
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
  protected readonly removeTitle = computed(() =>
    this.tab() === 'panel'
      ? 'Take the chosen components off the panel (Delete); what is not on it is in the full sheet'
      : 'Take the chosen components off the sheet (Delete); a section taken off goes back to the end of the sheet',
  );

  constructor() {
    // Leaving the page in the middle of a resize: its listeners on the document go with it
    inject(DestroyRef).onDestroy(() => this.stopResizing());
    // What is saved changed (here or elsewhere): the draft starts again from it, and so does the history.
    effect(() => {
      this.full.stored();
      this.panel.stored();
      untracked(() => {
        this.fullHistory.clear();
        this.panelHistory.clear();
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
      this.sheetWidth();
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

  /** Changes the layout of the tab shown; the panel's first change gives it a layout of its own. */
  private change(change: (layout: SheetLayout) => SheetLayout): void {
    if (this.tab() === 'panel') {
      this.panelHistory.apply((own) => change(own ?? structuredClone(this.full.draft())));
    } else {
      this.fullHistory.apply(change);
    }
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

  /** Copies the layouts of another of the GM's campaigns (see {@link takeLayouts}). */
  protected copyFrom(sessionId: string, select: HTMLSelectElement): void {
    select.value = '';
    const source = this.copySources().find((s) => s.sessionId === sessionId);
    if (source) {
      this.takeLayouts(
        { layout: source.layout, panelLayout: source.panelLayout },
        `the layouts of ${source.name}`,
        [],
      );
    }
  }

  /** Starts from a template (see {@link takeLayouts}); a system's is read against this campaign's names. */
  protected useTemplate(key: string, select: HTMLSelectElement): void {
    select.value = '';
    const template = this.templates.find((t) => t.key === key);
    if (template) {
      const ignored: string[] = [];
      const layouts = template.read(this.fileNames(), ignored);
      this.takeLayouts(layouts, `the template ${template.name}`, ignored);
    }
  }

  /** The names a layout file of this campaign may use: its skill groups and its stats' abbreviations. */
  private fileNames(): LayoutFileNames {
    return {
      groups: this.catalog()
        .skills.filter((s) => s.group)
        .map((s) => s.name),
      stats: this.catalog().stats.map((s) => s.abbreviation),
    };
  }

  /**
   * Takes layouts into the drafts, each as a change that can be undone in its tab: the full sheet's (null: the
   * default) and the panel's (null: as the full sheet), each only when given. What this campaign does not have (a
   * skill group, a stat, a value or a hit location) is left out, and said so, with what the file could not use.
   */
  private takeLayouts(layouts: Partial<SheetLayouts>, from: string, ignored: string[]): void {
    const wanted = [layouts.layout, layouts.panelLayout].flatMap((l) => (l ? placedParts(l) : []));
    if ('layout' in layouts) {
      this.fullHistory.apply(() => structuredClone(layouts.layout ?? DEFAULT_LAYOUT));
    }
    if ('panelLayout' in layouts) {
      this.panelHistory.apply(() => structuredClone(layouts.panelLayout ?? null));
    }
    const kept = new Set(
      [this.full.draft(), this.panel.draft()].flatMap((l) =>
        l ? placedParts(l).map((p) => p.toLowerCase()) : [],
      ),
    );
    const left = [
      ...new Set([...wanted.filter((p) => !kept.has(p.toLowerCase())).map(partLabel), ...ignored]),
    ];
    this.saveRun.error.set(null);
    this.copied.set(
      `Took ${from}.` +
        (left.length ? ` Left out, as this campaign does not have them: ${left.join(', ')}.` : ''),
    );
    this.selection.set(new Set());
  }

  /** Downloads both layouts as a file, as the rules file has them. */
  protected download(): void {
    const file: Record<string, unknown> = {};
    if (!sameJson(this.full.draft(), DEFAULT_LAYOUT)) {
      file['sheet layout'] = sheetLayoutToFile(withoutEmptyBoxes(this.full.draft()));
    }
    const own = this.panel.draft();
    if (own) {
      file['sheet panel layout'] = sheetLayoutToFile(withoutEmptyBoxes(own));
    }
    downloadText(
      sheetFileName(`${this.campaign()?.sessionName ?? 'Campaign'} sheet layout`),
      Object.keys(file).length ? stringify(file) : 'sheet layout:\n',
    );
  }

  /** Takes the layouts of a layout file, or of a rules file, into the drafts. */
  protected async upload(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) {
      return;
    }
    const ignored: string[] = [];
    const layouts = layoutsFromText(await file.text(), this.fileNames(), ignored);
    if (!layouts) {
      this.copied.set(null);
      this.saveRun.error.set(`${file.name} has no sheet layout.`);
      return;
    }
    this.takeLayouts(layouts, `the layouts of ${file.name}`, ignored);
  }

  /** The room the work area has for the sheet, inside its padding. */
  private room(): number {
    const canvas = this.canvas().nativeElement;
    const style = getComputedStyle(canvas);
    const inner =
      canvas.clientWidth -
      parseFloat(style.paddingLeft || '0') -
      parseFloat(style.paddingRight || '0');
    return inner > 0 ? Math.min(Math.floor(inner), MAX_FIXED_WIDTH) : MAX_FIXED_WIDTH;
  }

  /** A width for the sheet window within what a window can be and the work area has room for. */
  private windowWidthWithin(px: number): number {
    const most = Math.max(MIN_WINDOW_WIDTH, this.room());
    this.maxWindowWidth.set(most);
    return Math.round(Math.min(Math.max(px, MIN_WINDOW_WIDTH), most));
  }

  protected edgeStart(event: PointerEvent): void {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    (event.currentTarget as HTMLElement).classList.add('active');
    this.edgeDrag = { x: event.clientX, width: this.windowWidth() };
  }

  /**
   * The sheet is centred, so it grows on both sides: twice what the pointer moved keeps the edge under the pointer.
   */
  protected edgeMove(event: PointerEvent): void {
    if (this.edgeDrag) {
      this.windowWidth.set(
        this.windowWidthWithin(this.edgeDrag.width + 2 * (event.clientX - this.edgeDrag.x)),
      );
    }
  }

  protected edgeEnd(event: PointerEvent): void {
    (event.currentTarget as HTMLElement).classList.remove('active');
    this.edgeDrag = null;
  }

  /** The left and right arrows narrow and widen the window by 20 pixels (100 with Shift); Home sets the width it opens at. */
  protected edgeKey(event: KeyboardEvent): void {
    const step = event.shiftKey ? 100 : 20;
    const by: Record<string, number> = { ArrowLeft: -step, ArrowRight: step };
    if (event.key in by) {
      this.windowWidth.set(this.windowWidthWithin(this.windowWidth() + by[event.key]));
    } else if (event.key === 'Home') {
      this.windowWidth.set(this.windowWidthWithin(WINDOW_WIDTH));
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  /** Shows a tab, at the width it is drawn at on the board, with nothing chosen. */
  protected showTab(tab: DesignTab): void {
    if (this.tab() !== tab) {
      this.tab.set(tab);
      this.selection.set(new Set());
      this.copied.set(null);
    }
  }

  /** The panel shows the full sheet's layout again. */
  protected followFullSheet(): void {
    this.panelHistory.apply(() => null);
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
    this.full.revert();
    this.panel.revert();
    this.fullHistory.clear();
    this.panelHistory.clear();
    this.saveRun.error.set(null);
  }

  /**
   * Saves both layouts for everybody; the default full layout is saved as none, so sections added later go where they
   * belong, and so is a panel that follows the full sheet.
   */
  protected async save(): Promise<void> {
    const layout = withoutEmptyBoxes(this.full.draft());
    const own = this.panel.draft();
    await this.saveRun.run(
      () =>
        this.campaignCommands.saveSheetLayouts({
          layout: sameJson(layout, DEFAULT_LAYOUT) ? null : layout,
          panelLayout: own ? withoutEmptyBoxes(own) : null,
        }),
      'Could not save the sheet layouts.',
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
        this.history().redo();
      } else {
        this.history().undo();
      }
    } else if (ctrl && key === 'y') {
      this.history().redo();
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
    this.resizing = {
      id: node.id,
      axis,
      pointerId: event.pointerId,
      start: axis === 'width' ? event.clientX : event.clientY,
      size: axis === 'width' ? frame.width : frame.height,
      started: false,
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
    const resized = (layout: SheetLayout) =>
      setAttributes(layout, resize.id, {
        [resize.axis]: { mode: 'fixed', value },
        ...(resize.axis === 'width' ? { weight: null } : {}),
      });
    if (sameJson(resized(this.draft()), this.draft())) {
      return;
    }
    if (!resize.started) {
      // The first change of the size is the one step back: on a panel that follows the full sheet, back to following
      resize.started = true;
      if (this.following()) {
        this.panelHistory.apply(() => structuredClone(this.full.draft()));
      } else {
        this.history().checkpoint();
      }
    }
    (this.tab() === 'panel' ? this.panel.draft : this.full.draft).set(resized(this.draft()));
  };

  private readonly onResizeEnd = (event: PointerEvent): void => {
    if (this.resizing?.pointerId === event.pointerId) {
      this.stopResizing();
    }
  };

  /** Ends the resize under way, if any, and stops listening to the pointer. */
  private stopResizing(): void {
    this.resizing = null;
    document.removeEventListener('pointermove', this.onResizeMove);
    document.removeEventListener('pointerup', this.onResizeEnd);
    document.removeEventListener('pointercancel', this.onResizeEnd);
  }

  /** A double-click on a handle: back to filling, or to the content's height. */
  protected resetSize(axis: 'width' | 'height'): void {
    this.setSelected({ [axis]: null });
  }
}
