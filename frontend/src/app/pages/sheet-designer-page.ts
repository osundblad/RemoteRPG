import { FileButton } from '../ui/file-button';
import {
  afterNextRender,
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
  SheetLayoutNode,
  SheetLayouts,
  SheetLayoutSource,
  Token,
} from '../core/models';
import { sameJson } from '../core/same-json';
import {
  DEFAULT_LAYOUT,
  duplicateNode,
  effectiveLayout,
  fieldOfPart,
  findNode,
  findPart,
  groupNodes,
  idsOf,
  MAX_FIXED_WIDTH,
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
import { DesignerPane } from './sheet-designer/designer-pane';
import {
  Frame,
  insertAfter,
  nodeIdAt,
  SheetCanvasGestures,
} from './sheet-designer/canvas-gestures';
import { SAMPLE_TOKEN, sampleSheet } from './sheet-designer/sample-sheet';
import { SheetPreview } from './sheet-designer/sheet-preview';
import { SheetWindowEdge } from './sheet-designer/window-edge';
import { DesignerLayout } from './sheet-designer/designer-layout';
import { copiedNodes, freshCopies, partsMovedBy } from './sheet-designer/clipboard';
import { nodeIcon } from './sheet-designer/kind-icon';
import { Icon } from '../ui/icon';
import { IconName } from '../ui/icons';
import { Menu, MenuItem } from '../ui/menu';
import { PanelResizer } from '../ui/panel-resizer';
import { SelectionBar } from './sheet-designer/selection-bar';
import { stringify } from 'yaml';
import {
  layoutFileProblem,
  layoutsFromText,
  SHEET_LAYOUT_TEMPLATES,
} from '../core/sheet-layout-templates';
import { FadingMessage } from '../core/fading-message';
import { LayoutFileNames, sheetLayoutToFile } from '../core/sheet-layout-yaml';

/** How wide the board's Sheet section draws a sheet, which the Panel tab draws it at. */
const PANEL_WIDTH = 320;
/** Which layout the designer shows: the full sheet's or the Sheet panel's. */
type DesignTab = 'full' | 'panel';
/** The undo history of a tab's layout, whichever it is. */
type TabHistory = Pick<
  DesignHistory<SheetLayout | null>,
  'canUndo' | 'canRedo' | 'undo' | 'redo' | 'undoJoint' | 'redoJoint' | 'checkpoint'
>;

/**
 * GM: designs how the campaign's sheets look, as Android Studio's layout editor lays out an app. At the top, for both
 * layouts at once, Undo and Redo, Import / Export (templates, another campaign's layouts, a layout file), Revert and
 * Save. On the left the palette (the sheet's sections and skill groups, single stats, derived values and HP rows, texts,
 * presets, boxes, spacers and dividers; searched, in groups that fold) and the outline (the tree of the sheet's
 * components); in the middle the work area, which draws the real sheet of a made-up character (or of a PC/NPC) as wide
 * as the Sheet panel or the sheet window, or as play shows it in Preview; on the right what is chosen, what can be done
 * with it, and its properties. Both sides can be resized and put away ({@link DesignerLayout}).
 *
 * Components are dragged from the palette or within the sheet onto a component's edge (beside, above or below it) or
 * into a box; chosen by a click (Shift or Ctrl for several, to group them in a box); resized by the handles on the
 * chosen one's right and bottom edges (a double-click on one goes back to filling, or to the content's height). The
 * keys: Ctrl+Z and Ctrl+Shift+Z (or Ctrl+Y) undo and redo, Ctrl+G groups, Ctrl+Shift+G ungroups, Ctrl+D duplicates,
 * Ctrl+C, Ctrl+X and Ctrl+V copy, cut and paste (in either tab), Delete takes off, Alt and the arrows move, Escape
 * forgets the choice. A section taken off goes back to the end of the sheet: the sheet always shows them all. Saved for
 * the whole campaign; leaving with changes unsaved asks first.
 */
@Component({
  selector: 'app-sheet-designer-page',
  providers: [
    UnsavedDrafts,
    SheetPreview,
    { provide: BoardActions, useExisting: SheetPreview },
    DesignerLayout,
  ],
  imports: [
    FileButton,
    Icon,
    Menu,
    MenuItem,
    PanelResizer,
    SelectionBar,
    TabPanel,
    Tabs,
    CharacterSheetPanel,
    DesignerInspector,
    DesignerOutline,
    DesignerPalette,
    DesignerPane,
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
        <!--
          The main bar, for both layouts at once (the full sheet's and the panel's): the page's, not a tab's. Undo and
          Redo, used all along, as icons; what is seldom needed in a menu; Revert and Save last, as on every page.
        -->
        <app-save-bar
          class="main-bar"
          [dirty]="dirty()"
          [saving]="saveRun.saving()"
          [saved]="saveRun.saved()"
          [error]="saveRun.error()"
          (revert)="revert()"
          (save)="save()"
        >
          <div class="edit" role="group" aria-label="Undo and redo">
            <button
              type="button"
              class="icon"
              aria-label="Undo"
              title="Undo (Ctrl+Z)"
              [disabled]="!history().canUndo()"
              (click)="undo()"
            >
              <app-icon name="revert" [size]="18" />
            </button>
            <button
              type="button"
              class="icon"
              aria-label="Redo"
              title="Redo (Ctrl+Shift+Z)"
              [disabled]="!history().canRedo()"
              (click)="redo()"
            >
              <app-icon name="redo" [size]="18" />
            </button>
          </div>
          <app-menu
            label="Import / Export"
            icon="import"
            title="Start from a template, copy the layouts of another campaign, or download and upload a layout file"
          >
            <div role="group" aria-label="Start from a template">
              <p class="menu-heading" aria-hidden="true">Start from a template</p>
              @for (template of templates; track template.key) {
                <button appMenuItem (click)="useTemplate(template.key)">{{ template.name }}</button>
              }
            </div>
            @if (copySources().length) {
              <div role="separator"></div>
              <div role="group" aria-label="Copy the layouts of">
                <p class="menu-heading" aria-hidden="true">Copy the layouts of</p>
                @for (source of copySources(); track source.sessionId) {
                  <button appMenuItem (click)="copyFrom(source.sessionId)">
                    {{ source.name }}
                  </button>
                }
              </div>
            }
            <div role="separator"></div>
            <button
              appMenuItem
              title="Download the full sheet's and the panel's layouts as a file (YAML)"
              (click)="download()"
            >
              <app-icon name="export" [size]="16" /> Download layout
            </button>
            <button
              appMenuItem
              appFileButton
              accept=".yaml,.yml,application/yaml,text/yaml"
              fileInputName="layoutFile"
              title="Take the layouts of a layout file, or of a rules file (YAML); Save keeps them"
              (picked)="upload($event)"
            >
              <app-icon name="import" [size]="16" /> Upload layout
            </button>
          </app-menu>
        </app-save-bar>
      </app-page-header>
      <div
        class="designer"
        [class.previewing]="previewing()"
        [style.--left-width.px]="layout.leftWidth()"
        [style.--right-width.px]="layout.rightWidth()"
      >
        @if (layout.leftOpen()) {
          <!-- Inert in Preview: nothing is added or moved while the sheet is seen as the players see it. -->
          <aside class="left" [inert]="previewing()">
            <app-designer-pane
              class="palette"
              heading="Components"
              headingId="palette-heading"
              foldKey="pane:components"
            >
              <button
                paneActions
                type="button"
                class="icon"
                aria-label="Hide the components and the outline"
                title="Hide the components and the outline, for more room for the sheet"
                (click)="layout.leftOpen.set(false)"
              >
                <app-icon name="sidebar-left" [size]="16" />
              </button>
              <app-designer-palette
                [catalog]="catalog()"
                [placed]="placed()"
                (add)="addAfterSelection($event)"
                (pick)="pickPart($event)"
                (dragStarted)="gestures.dragNew($event)"
                (dragEnded)="gestures.dragEnd()"
              />
            </app-designer-pane>
            <app-designer-pane
              class="outline"
              heading="Outline"
              headingId="outline-heading"
              foldKey="pane:outline"
            >
              <app-designer-outline
                #outline
                [layout]="draft()"
                [selected]="selection()"
                (chosen)="select($event.id, $event.add)"
                (moved)="outlineMoved($event)"
              />
            </app-designer-pane>
          </aside>
          <app-panel-resizer
            side="left"
            label="Resize the components and the outline"
            [(width)]="layout.leftWidth"
            [min]="layout.widths.left.min"
            [max]="layout.widths.left.max"
            [defaultWidth]="layout.widths.left.default"
          />
        } @else {
          <div class="rail">
            <button
              type="button"
              class="icon"
              aria-label="Show the components and the outline"
              title="Show the components and the outline"
              (click)="layout.leftOpen.set(true)"
            >
              <app-icon name="sidebar-left" [size]="18" />
            </button>
          </div>
        }

        <section class="work" aria-label="Work area">
          <div class="tab-row">
            <app-tabs
              label="Which layout"
              idPrefix="layout"
              look="underline"
              [tabs]="tabs()"
              [selected]="tab()"
              (chosen)="showTab($event)"
            />
            <!-- The shown tab's layout as a whole, beside its tab: rare, so in words. -->
            <div class="tab-layout" role="group" aria-label="This tab's layout">
              @if (tab() === 'panel') {
                <button
                  type="button"
                  class="small"
                  [disabled]="following() || previewing()"
                  [title]="followTitle()"
                  (click)="followFullSheet()"
                >
                  Follow the full sheet
                </button>
              } @else {
                <button
                  type="button"
                  class="small"
                  [disabled]="isDefault() || previewing()"
                  [title]="defaultTitle()"
                  (click)="useDefault()"
                >
                  Default layout
                </button>
              }
            </div>
            <!-- What is seen, not edits: the character the layouts are drawn with, and Preview. -->
            <div class="view" role="group" aria-label="View">
              <label
                class="group"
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
              <button
                type="button"
                class="icon"
                aria-label="Preview"
                [class.active]="previewing()"
                [attr.aria-pressed]="previewing()"
                [title]="
                  previewing()
                    ? 'Back to designing'
                    : 'Preview: the sheet as it is shown in play, without the marks of the designer; nothing is changed until you are back'
                "
                (click)="togglePreview()"
              >
                <app-icon name="eye" [size]="18" />
              </button>
            </div>
          </div>
          <div class="tab-content" appTabPanel="layout" [tab]="tab()">
            @if (following()) {
              <p class="hint" role="status">
                The panel shows the full sheet's layout until you change something here; then it has
                one of its own, showing only what you place in it.
              </p>
            }
            @if (copied(); as text) {
              <p class="hint" role="status">{{ text }}</p>
            }
            @if (refusal.text(); as text) {
              <p
                class="problem"
                role="alert"
                [class.fading-away]="refusal.fading()"
                (mouseenter)="refusal.hold()"
                (mouseleave)="refusal.release()"
              >
                {{ text }}
              </p>
            }
            <div
              #canvas
              class="canvas"
              tabindex="0"
              role="application"
              aria-label="The sheet: click a component to choose it, drag it to move it; the outline does the same with keys"
              (click)="canvasClicked($event)"
              (keydown.escape)="selection.set(emptySelection)"
              (dragstart)="gestures.dragStart($event)"
              (dragend)="gestures.dragEnd()"
              (dragover)="previewing() || gestures.dragOver($event)"
              (dragleave)="gestures.dragLeave($event)"
              (drop)="previewing() || gestures.dropped($event)"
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
                    [attr.aria-valuemin]="edge.min"
                    [attr.aria-valuemax]="edge.max()"
                    [attr.aria-valuenow]="edge.width()"
                    [attr.aria-valuetext]="edge.width() + ' pixels'"
                    [title]="
                      'The sheet window, ' +
                      edge.width() +
                      ' px wide: drag to draw it as a wider or narrower window shows it; double-click for the width it opens at'
                    "
                    (pointerdown)="edge.start($event)"
                    (pointermove)="edge.move($event)"
                    (pointerup)="edge.end($event)"
                    (pointercancel)="edge.end($event)"
                    (click)="$event.stopPropagation()"
                    (dblclick)="edge.reset()"
                    (keydown)="edge.key($event)"
                  ></span>
                  <span class="window-width" aria-hidden="true">{{ edge.width() }} px</span>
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
                  [design]="!previewing()"
                  [selected]="previewing() ? emptySelection : selection()"
                  [drop]="previewing() ? null : gestures.drop()"
                />
              </div>
              @if (previewing()) {
                <!-- Nothing to choose or resize while the sheet is seen as it is shown in play. -->
              } @else if (frame(); as f) {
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
                    (pointerdown)="gestures.resizeStart($event, 'width')"
                    (dblclick)="resetSize('width')"
                  ></span>
                  <span
                    class="handle bottom"
                    role="separator"
                    aria-orientation="horizontal"
                    title="Drag for a fixed height (scrolling inside); double-click for the content's height"
                    (pointerdown)="gestures.resizeStart($event, 'height')"
                    (dblclick)="resetSize('height')"
                  ></span>
                </div>
              }
            </div>
          </div>
        </section>

        @if (layout.rightOpen()) {
          <app-panel-resizer
            side="right"
            label="Resize the properties"
            [(width)]="layout.rightWidth"
            [min]="layout.widths.right.min"
            [max]="layout.widths.right.max"
            [defaultWidth]="layout.widths.right.default"
          />
          <aside class="pane right" aria-labelledby="properties-heading" [inert]="previewing()">
            <div class="pane-head">
              <h2 id="properties-heading">Properties</h2>
              <button
                type="button"
                class="icon"
                aria-label="Hide the properties"
                title="Hide the properties, for more room for the sheet"
                (click)="layout.rightOpen.set(false)"
              >
                <app-icon name="sidebar-right" [size]="16" />
              </button>
            </div>
            <!-- What is chosen, and what can be done with it: only while something is chosen. -->
            @if (selection().size && !previewing()) {
              <app-selection-bar
                [count]="selection().size"
                [name]="selectedName()"
                [icon]="selectedIcon()"
                [canGroup]="canGroup()"
                [canUngroup]="canUngroup()"
                [canDuplicate]="canDuplicate()"
                [canRemove]="canRemove()"
                [groupTitle]="groupTitle()"
                [duplicateTitle]="duplicateTitle()"
                [removeTitle]="removeTitle()"
                (group)="group()"
                (ungroup)="ungroup()"
                (duplicate)="duplicate()"
                (remove)="remove()"
              />
            }
            <app-designer-inspector
              [node]="selectedNode()"
              [parent]="selectedParent()"
              [parentWraps]="selectedParentWraps()"
              [share]="selectedShare()"
              [isSheet]="selectedNode()?.id === draft().id"
              [defaultName]="selectedDefaultName()"
              [count]="selection().size"
              [canGroup]="canGroup()"
              [stats]="shownStats()"
              [campaignStyle]="campaign()?.statModifierStyle ?? 'CHEVRON'"
              (attributesChange)="setSelected($event)"
              (statOrder)="setStatOrder($event)"
            />
          </aside>
        } @else {
          <div class="rail">
            <button
              type="button"
              class="icon"
              aria-label="Show the properties"
              title="Show the properties"
              (click)="layout.rightOpen.set(true)"
            >
              <app-icon name="sidebar-right" [size]="18" />
            </button>
          </div>
        }
      </div>
    </main>
  `,
  styles: `
    main {
      --page-width: 1700px;
      padding-top: var(--space-lg);
    }
    /* The palette and outline, the work area and the properties side by side; each side can be resized or put away. */
    .designer {
      display: flex;
      gap: var(--space-sm);
      align-items: flex-start;
    }
    app-panel-resizer {
      align-self: stretch;
      border-radius: var(--radius-sm);
    }
    h2 {
      margin: 0;
      font-size: var(--text-sm);
    }
    .pane {
      padding: var(--space-sm);
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: var(--radius);
    }
    .pane-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-xs);
      margin-bottom: var(--space-xs);
    }
    .pane-head button.icon,
    .rail button.icon {
      color: var(--muted);
    }
    .left,
    .right {
      flex: 0 0 auto;
      position: sticky;
      top: var(--space-md);
      max-height: calc(100vh - 2 * var(--space-md));
      overflow: auto;
      box-sizing: border-box;
    }
    .left {
      width: var(--left-width);
      display: flex;
      flex-direction: column;
      gap: var(--space-md);
    }
    .right {
      width: var(--right-width);
    }
    /* A sidebar put away: a slim rail with the button that brings it back. */
    .rail {
      flex: 0 0 auto;
      position: sticky;
      top: var(--space-md);
      padding: var(--space-xs) 0;
    }
    /* Preview: the sidebars stay where they are, faded, so that nothing jumps when it ends. */
    .previewing .left,
    .previewing .right {
      opacity: 0.45;
    }
    .work {
      flex: 1 1 0;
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
    /* As small as the tab's own button beside the tabs: the view is seldom changed. */
    .tab-row .view {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      margin-left: auto;
      font-size: var(--text-sm);
    }
    .tab-row .group {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
    }
    /* Only as wide as the longest name needs, up to a limit; the tab row keeps its room. */
    .tab-row select {
      width: auto;
      max-width: 11rem;
      padding: var(--space-xs) var(--space-sm);
    }
    .tab-content {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      min-width: 0;
    }
    .tab-content > .hint {
      margin: 0;
    }
    .main-bar {
      justify-content: flex-end;
    }
    .main-bar .edit {
      display: flex;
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
    .canvas [data-node-id]:hover {
      outline: 1px dashed var(--border-strong);
      outline-offset: 1px;
    }
    .canvas [data-node-id].selected {
      outline: 2px solid var(--accent);
      outline-offset: 1px;
    }
    .canvas [data-node-id][data-drop]::after {
      content: '';
      position: absolute;
      background: var(--accent);
      border-radius: 2px;
      pointer-events: none;
      z-index: 2;
    }
    .canvas [data-node-id][data-drop='left']::after {
      left: -3px;
      top: 0;
      bottom: 0;
      width: 4px;
    }
    .canvas [data-node-id][data-drop='right']::after {
      right: -3px;
      top: 0;
      bottom: 0;
      width: 4px;
    }
    .canvas [data-node-id][data-drop='top']::after {
      top: -3px;
      left: 0;
      right: 0;
      height: 4px;
    }
    .canvas [data-node-id][data-drop='bottom']::after {
      bottom: -3px;
      left: 0;
      right: 0;
      height: 4px;
    }
    .canvas [data-node-id][data-drop='inside']::after {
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
  /** The outline, while the left sidebar shows it. */
  private readonly outline = viewChild<DesignerOutline>('outline');
  /** How the GM has arranged the designer: the sidebars' widths, which are shown, and which groups are open. */
  protected readonly layout = inject(DesignerLayout);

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
  /** The tabs, each marked while its layout has changes not saved. */
  protected readonly tabs = computed<TabItem<DesignTab>[]>(() => [
    {
      id: 'full',
      label: 'Full sheet',
      title: 'The sheet window, where sheets are also edited',
      changed: this.full.dirty(),
    },
    {
      id: 'panel',
      label: 'Panel',
      title: 'The Sheet section on the left of the board, for play',
      changed: this.panel.dirty(),
    },
  ]);
  /** The layout of the tab shown, as it is drawn: the panel's while it follows is the full sheet's. */
  protected readonly draft = computed<SheetLayout>(() =>
    this.tab() === 'panel' ? (this.panel.draft() ?? this.full.draft()) : this.full.draft(),
  );
  /** The panel tab, while the panel shows the full sheet's layout. */
  protected readonly following = computed(
    () => this.tab() === 'panel' && this.panel.draft() === null,
  );
  protected readonly history = computed<TabHistory>(() =>
    this.tab() === 'panel' ? this.panelHistory : this.fullHistory,
  );
  /** The history of the tab not shown, which takes back (or makes again) its part of a joint step with the shown one. */
  private readonly otherHistory = computed<TabHistory>(() =>
    this.tab() === 'panel' ? this.fullHistory : this.panelHistory,
  );
  /** The number of the last joint step, a change to both layouts at once (Revert, a template), which Undo takes back in both. */
  private jointSteps = 0;
  protected readonly dirty = computed(() => this.full.dirty() || this.panel.dirty());
  protected readonly templates = SHEET_LAYOUT_TEMPLATES;
  protected readonly saveRun = new SaveRun();

  protected readonly selection = signal<ReadonlySet<string>>(new Set());
  protected readonly emptySelection: ReadonlySet<string> = new Set();
  /** The sheet window's edge, which the Full sheet tab draws the sheet as wide as. */
  protected readonly edge = new SheetWindowEdge(() => this.room());
  /** How wide the tab shown draws the sheet: the Sheet section's width, or the sheet window's. */
  protected readonly sheetWidth = computed(() =>
    this.tab() === 'panel' ? PANEL_WIDTH : this.edge.width(),
  );
  /** How wide the work area is, as last seen; the sheet is centred in it, so the frame moves with it. */
  private readonly canvasWidth = signal(0);
  /** Where the chosen component is drawn, for its frame and handles. */
  protected readonly frame = signal<Frame | null>(null);
  /** Dragging components onto the work area, and resizing the chosen one by its handles. */
  protected readonly gestures = new SheetCanvasGestures({
    canvas: () => this.canvas().nativeElement,
    draft: () => this.draft(),
    change: (change) => this.change(change),
    select: (id) => this.select(id),
    selectedNode: () => this.selectedNode(),
    frame: () => this.frame(),
    startStep: () => {
      if (this.following()) {
        this.panelHistory.apply(() => structuredClone(this.full.draft()));
      } else {
        this.history().checkpoint();
      }
    },
    setDraft: (layout) => (this.tab() === 'panel' ? this.panel.draft : this.full.draft).set(layout),
  });

  /**
   * Preview: the sheet drawn as it is shown in play (empty boxes and sections with nothing to show left out), without
   * the designer's marks, and nothing changed until it ends; Save, Undo and Redo still work.
   */
  protected readonly previewing = signal(false);
  /** The components copied (Ctrl+C) or cut (Ctrl+X), to paste (Ctrl+V) in either tab; this page's own. */
  private readonly clipboard = signal<readonly SheetLayoutNode[]>([]);

  /** Whose sheet the work area shows. */
  protected readonly token = signal<Token>(SAMPLE_TOKEN);
  /** The GM's other campaigns with a layout of their own, to copy one from. */
  protected readonly copySources = signal<readonly SheetLayoutSource[]>([]);
  /** What the last copy, template, upload or Revert did, said above the work area until the next change. */
  protected readonly copied = signal<string | null>(null);
  /** Why an uploaded file was refused, said above the work area for a while. */
  protected readonly refusal = new FadingMessage();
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

  /** The parts on the sheet, in lower case, which the palette ticks. */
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
  /** The icon of the chosen component, as the outline and the palette show it. */
  protected readonly selectedIcon = computed<IconName>(() => {
    const node = this.selectedNode();
    return node ? nodeIcon(node, this.draft().id) : 'sheet';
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
  /** Whether the box the chosen component is in wraps (a column, or the sheet itself, counts as wrapping). */
  protected readonly selectedParentWraps = computed(() => {
    const node = this.selectedNode();
    return (node ? parentOf(this.draft(), node.id)?.wrap : undefined) !== false;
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

  /** Follow the full sheet's tooltip: what it does, or why it is off. */
  protected readonly followTitle = computed(() =>
    this.following()
      ? "The panel shows the full sheet's layout already"
      : "The panel shows the full sheet's layout again, dropping its own (Undo takes it back)",
  );
  /** Default layout's tooltip: what it does, or why it is off. */
  protected readonly defaultTitle = computed(() =>
    this.isDefault()
      ? 'The full sheet has the default layout already'
      : "Replace the full sheet's layout with the sections one below the other (Undo takes it back)",
  );

  constructor() {
    // Leaving the page in the middle of a resize: its listeners on the document go with it
    inject(DestroyRef).onDestroy(() => {
      this.gestures.stopResizing();
      this.refusal.stop();
    });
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
    // The work area's width: a sidebar put away, shown or resized, or the window resized, moves the sheet in it.
    const destroyed = inject(DestroyRef);
    afterNextRender(() => {
      if (typeof ResizeObserver === 'undefined') {
        return;
      }
      const canvas = this.canvas().nativeElement;
      const observer = new ResizeObserver(() => this.canvasWidth.set(canvas.clientWidth));
      observer.observe(canvas);
      destroyed.onDestroy(() => observer.disconnect());
    });
    // The frame and handles follow the chosen component wherever it is drawn.
    afterRenderEffect(() => {
      this.draft();
      this.selection();
      this.sheetWidth();
      this.canvasWidth();
      const measured = this.gestures.measure();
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
    const id = nodeIdAt(event.target);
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
    this.refusal.clear();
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
    this.change((layout) => insertAfter(layout, node, chosen?.id ?? null));
    this.select(node.id);
  }

  // ---- copy and paste ----

  /** Copies the chosen components (not the sheet itself) for a paste; true when there was something to copy. */
  protected copy(): boolean {
    const copied = copiedNodes(this.draft(), this.selection());
    if (copied.length) {
      this.clipboard.set(copied);
    }
    return copied.length > 0;
  }

  /** Copies the chosen components and takes them off, as Delete does. */
  protected cut(): void {
    if (this.canRemove() && this.copy()) {
      this.remove();
    }
  }

  /**
   * Puts fresh copies of what was copied where a palette's component goes: after the chosen component, in it when it is
   * a box (beside it when it is the box copied), or at the end of the sheet. A part of the sheet is placed once, so a part the layout has already moves into
   * the copy, which is said.
   */
  protected paste(): void {
    const layout = this.draft();
    const copies = freshCopies(layout, this.clipboard());
    if (!copies.length) {
      return;
    }
    const moved = partsMovedBy(layout, copies);
    const chosen = this.selectedNode();
    // A box pasted while it is still chosen (copied a moment ago) goes beside itself, not into itself.
    const beside = this.clipboard().some((n) => n.id === chosen?.id);
    this.change((l) =>
      copies.reduce<SheetLayout>(
        (into, node, i) =>
          insertAfter(
            into,
            node,
            i === 0 ? (chosen?.id ?? null) : copies[i - 1].id,
            i > 0 || beside,
          ),
        l,
      ),
    );
    this.selection.set(new Set(copies.map((c) => c.id)));
    if (moved.length) {
      this.copied.set(
        `Pasted; moved into the copy, as a part of the sheet is placed once: ${moved.map(partLabel).join(', ')}.`,
      );
    }
  }

  protected togglePreview(): void {
    this.previewing.update((on) => !on);
    this.gestures.dragEnd();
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
  protected copyFrom(sessionId: string): void {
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
  protected useTemplate(key: string): void {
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
   * Takes layouts into the drafts as one joint step, which Undo takes back in both tabs: the full sheet's (null: the
   * default) and the panel's (null: as the full sheet), each only when given. What this campaign does not have (a
   * skill group, a stat, a value or a hit location) is left out, and said so, with what the file could not use.
   */
  private takeLayouts(layouts: Partial<SheetLayouts>, from: string, ignored: string[]): void {
    const wanted = [layouts.layout, layouts.panelLayout].flatMap((l) => (l ? placedParts(l) : []));
    const joint = ++this.jointSteps;
    if ('layout' in layouts) {
      this.fullHistory.apply(() => structuredClone(layouts.layout ?? DEFAULT_LAYOUT), joint);
    }
    if ('panelLayout' in layouts) {
      this.panelHistory.apply(() => structuredClone(layouts.panelLayout ?? null), joint);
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
    this.refusal.clear();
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
  protected async upload(files: File[]): Promise<void> {
    const [file] = files;
    if (!file) {
      return;
    }
    const ignored: string[] = [];
    const text = await file.text();
    const layouts = layoutsFromText(text, this.fileNames(), ignored);
    if (!layouts) {
      this.copied.set(null);
      this.refusal.show(
        {
          unreadable: `${file.name} is not a layout file or game system file (YAML).`,
          newer: `${file.name} is from a newer version of RemoteRPG than this one.`,
          none: `${file.name} has no sheet layout.`,
        }[layoutFileProblem(text) ?? 'none'],
      );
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

  /** Both layouts go back to what is saved, as one joint step, which Undo takes back in both tabs. */
  protected revert(): void {
    const joint = ++this.jointSteps;
    this.fullHistory.apply(() => structuredClone(this.full.stored()), joint);
    this.panelHistory.apply(() => structuredClone(this.panel.stored()), joint);
    const ids = idsOf(this.draft());
    this.selection.update((s) => new Set([...s].filter((id) => ids.has(id))));
    this.saveRun.error.set(null);
    this.refusal.clear();
    this.copied.set('Both layouts went back to what is saved; Undo takes that back.');
  }

  /** Takes back the last change to the tab's layout; a joint step (Revert, a template) in the other tab's too. */
  protected undo(): void {
    const joint = this.history().undo();
    if (joint !== undefined) {
      this.otherHistory().undoJoint(joint);
    }
    this.copied.set(null);
  }

  /** Makes the change taken back again; a joint step (Revert, a template) in the other tab's too. */
  protected redo(): void {
    const joint = this.history().redo();
    if (joint !== undefined) {
      this.otherHistory().redoJoint(joint);
    }
    this.copied.set(null);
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
    const editing = ctrl && ['z', 'y'].includes(key);
    if (this.previewing() && !editing) {
      // Preview changes nothing: only Undo and Redo, which change what is previewed.
      return;
    }
    if (ctrl && key === 'c') {
      // Text marked on the page is the browser's to copy.
      if (!this.textMarked() && this.copy()) {
        event.preventDefault();
      }
      return;
    } else if (ctrl && key === 'x') {
      if (this.textMarked() || !this.canRemove()) {
        return;
      }
      this.cut();
    } else if (ctrl && key === 'v') {
      if (!this.clipboard().length) {
        return;
      }
      this.paste();
    } else if (ctrl && key === 'z') {
      if (event.shiftKey) {
        this.redo();
      } else {
        this.undo();
      }
    } else if (ctrl && key === 'y') {
      this.redo();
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
      this.outline()?.focus(node.id);
    } else {
      return;
    }
    event.preventDefault();
  }

  /** Whether text is marked on the page, which Ctrl+C and Ctrl+X then copy as the browser does. */
  private textMarked(): boolean {
    const marked = typeof getSelection === 'function' ? getSelection() : null;
    return !!marked && !marked.isCollapsed && marked.toString().trim() !== '';
  }

  /** A double-click on a handle: back to filling, or to the content's height. */
  protected resetSize(axis: 'width' | 'height'): void {
    this.setSelected({ [axis]: null });
  }
}
