import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
} from '@angular/core';
import { Campaign } from '../core/board-state';
import { Note, Token, TokenSnap } from '../core/models';
import { BoardActions } from '../pages/board/board-actions';
import { DEFAULT_WALL_PALETTE } from '../core/settings.service';
import { Icon } from '../ui/icon';
import { IconName } from '../ui/icons';
import { ColorPalette, paletteStep, seedRecent } from './color-palette';
import { gridStep } from './grid-step';
import { NoteList } from './note-list';
import { CharacterSheetPanel } from './panels/character-sheet-panel';
import { FloorPanel } from './panels/floor-panel';
import { SectionDock } from './panels/section-dock';
import { SectionStrip, StripSection } from './panels/section-strip';
import { ctrlSnapTarget, snapsToGridByDefault, Tool } from './pixi-board';
import { isFloorTool } from './pixi/tools';
import { usesArrowKeys } from './typing';
import { valueOf } from '../ui/dom-events';

/** A button that picks a board tool. */
interface ToolButton {
  tool: Tool;
  label: string;
  icon: IconName;
  title: string;
  /** How to use the tool, in a few words, shown under the tool row while it is picked. */
  hint: string;
}

/** The modifier keys of a line, wall or door tool, in parentheses, worded from the board's own snapping rules. */
export function modifierHint(tool: Tool, plural: string): string {
  const angle = `horizontal, vertical and 45° ${plural}`;
  const ctrl = `Ctrl to snap to the end of a ${ctrlSnapTarget(tool)}`;
  return snapsToGridByDefault(tool)
    ? `(hold Alt for free placement, Alt and Shift for free ${angle}, ${ctrl})`
    : `(hold Alt to snap to the grid, Shift for ${angle}, ${ctrl})`;
}

/** The tools that draw; the erasers are added after them. */
const DRAW_BUTTONS: readonly ToolButton[] = [
  {
    tool: 'pen',
    label: 'Draw',
    icon: 'draw',
    title: 'Draw freehand on the board',
    hint: 'drag on the board to draw freehand.',
  },
  {
    tool: 'line',
    label: 'Line',
    icon: 'line',
    title: `Straight lines: click to drop connected segments; press Escape or your end-line key (Space by default) to finish ${modifierHint('line', 'lines')}`,
    hint: 'click to drop connected segments; Escape ends the line.',
  },
  {
    tool: 'grid-line',
    label: 'Grid line',
    icon: 'grid-line',
    title: `Grid lines: click to drop connected straight segments that snap to the grid like walls; press Escape or your end-line key (Space by default) to finish ${modifierHint('grid-line', 'lines')}`,
    hint: 'like Line, with the ends snapped to the grid.',
  },
];

/** The tools that build walls and doors; the wall erasers are added after them. */
const WALL_BUTTONS: readonly ToolButton[] = [
  {
    tool: 'wall',
    label: 'Wall',
    icon: 'wall',
    title: `Wall: click to drop connected wall segments that block vision; press Escape or your end-wall key (Space by default) to finish ${modifierHint('wall', 'walls')}. Each segment can be erased on its own`,
    hint: 'click to drop connected wall segments; Escape ends the wall.',
  },
  {
    tool: 'circle-wall',
    label: 'Circle wall',
    icon: 'circle-wall',
    title: `Circle wall: click the centre, then a point on the edge; press Escape or your end-wall key (Space by default) to cancel (hold Alt for free placement, Ctrl to snap to the end of a wall). The ring is made of wall segments that can be erased on their own, e.g. for a doorway`,
    hint: 'click the centre, then a point on the edge.',
  },
  {
    tool: 'door',
    label: 'Door',
    icon: 'door',
    title: `Door: click where it starts and where it ends; press Escape or your end-wall key (Space by default) to cancel ${modifierHint('door', 'doors')}. Players see it once it is explored; click it with Move to open or close it`,
    hint: 'click where it starts and where it ends.',
  },
  {
    tool: 'secret',
    label: 'Secret door',
    icon: 'secret-door',
    title: `Secret door: click where it starts and where it ends, like a door ${modifierHint('secret', 'doors')}; it is drawn dashed. Hidden from players until you click it with Move to reveal it; it then works as a door but stays dashed`,
    hint: 'like a door, hidden from players until you click it with Move.',
  },
  {
    tool: 'window',
    label: 'Window',
    icon: 'window',
    title: `Window: click where it starts and where it ends, like a door ${modifierHint('window', 'windows')}. Players see it once it is explored; click it with Move to open it (vision passes through) or close its shutters (vision is blocked)`,
    hint: 'like a door; open, it lets vision through.',
  },
];

const WALL_ERASER: ToolButton = {
  tool: 'wall-eraser',
  label: 'Erase walls',
  icon: 'eraser',
  title:
    'Click a wall or door to erase it; hold Shift for Erase wall parts. While building walls or doors, hold your end-wall key (Space by default) to erase until you let go, with or without Shift',
  hint: 'click a wall or door to erase it; Shift erases parts of walls.',
};

const WALL_PART_ERASER: ToolButton = {
  tool: 'wall-part-eraser',
  label: 'Erase wall parts',
  icon: 'part-eraser',
  title:
    'Click a wall to erase the stretch between the walls crossing it, or drag over the parts of walls to erase, each marked in its own color (hold Alt to erase whole half squares); the rest of them stays, and doors and windows are left alone. Hold Shift for Erase walls',
  hint: 'click a stretch between crossing walls, or drag over the parts to erase; Alt for half squares, Shift for whole walls.',
};

/** The tools that lay floors, and the one that edits them. */
const FLOOR_BUTTONS: readonly ToolButton[] = [
  {
    tool: 'floor-rect',
    label: 'Rectangular floor',
    icon: 'floor-rect',
    title:
      'Rectangular floor: drag from one corner to the other (hold Alt for free placement, Ctrl to snap to the end of a wall or a corner of a floor)',
    hint: 'drag from one corner to the other.',
  },
  {
    tool: 'floor',
    label: 'Floor',
    icon: 'floor-polygon',
    title:
      'Floor: click its corners; it closes where its outline meets itself, and lines drawn before that go. Double-click, Enter or your end-line key (Space by default) closes it, Backspace takes back a corner, Escape drops it (hold Alt for free placement, Alt and Shift for free horizontal, vertical and 45° lines, Ctrl to snap to the end of a wall or a corner of a floor)',
    hint: 'click its corners; it closes where it meets itself. Backspace takes one back.',
  },
  {
    tool: 'floor-fill',
    label: 'Fill a room',
    icon: 'floor-fill',
    title:
      'Fill a room: click in a room closed by walls and doors (open or not), and the floor takes its shape',
    hint: 'click in a room closed by walls and doors.',
  },
  {
    tool: 'floor-edit',
    label: 'Edit floors',
    icon: 'floor-edit',
    title:
      'Edit floors: click a floor to select it, drag its corners, the middle of a side for a new corner, or inside it to move it; Delete takes away the corner pressed last',
    hint: 'drag corners, the middle of a side for a new one, or inside to move. Delete removes the corner pressed last.',
  },
];

const NOTE_BUTTON: ToolButton = {
  tool: 'note',
  label: 'Add note',
  icon: 'note',
  title:
    'Add note: click the board to drop a note. Notes stay hidden from players until you reveal them',
  hint: 'click the board to drop a note; players see it once you reveal it.',
};

/** A button that sets where tokens may be put down. */
interface SnapButton {
  snap: TokenSnap;
  label: string;
  icon: IconName;
  title: string;
}

/** The GM's choices of where everybody's tokens may be put down, shown under Move. */
export const SNAP_BUTTONS: readonly SnapButton[] = [
  {
    snap: 'FREE',
    label: 'Free movement',
    icon: 'snap-free',
    title: 'Free movement: tokens are put down anywhere (Alt while dragging snaps to half squares)',
  },
  {
    snap: 'HALF',
    label: 'Half grid',
    icon: 'snap-half',
    title:
      "Half grid: everybody's tokens are put down on half squares, on the middle, a corner or an edge of a square",
  },
  {
    snap: 'GRID',
    label: 'Grid',
    icon: 'snap-grid',
    title: "Grid: everybody's tokens are put down in the middle of a square",
  },
];

const DRAW_TOOLS: readonly Tool[] = DRAW_BUTTONS.map((b) => b.tool);
const WALL_TOOLS: readonly Tool[] = WALL_BUTTONS.map((b) => b.tool);
/** The tools a floor is drawn with. */
const FLOOR_DRAW_TOOLS: readonly Tool[] = FLOOR_BUTTONS.map((b) => b.tool).filter(
  (tool) => tool !== 'floor-edit',
);

/** How a tool is shown outside the toolbar, and which color it puts on the board, if any. */
export interface ToolDisplay {
  label: string;
  icon: IconName;
  color: 'pen' | 'wall' | null;
}

const MOVE_DISPLAY: ToolDisplay = { label: 'Move', icon: 'pointer', color: null };

export function toolDisplay(tool: Tool): ToolDisplay {
  if (tool === 'eraser') {
    return { label: 'Erase drawings', icon: 'eraser', color: null };
  }
  if (tool === 'part-eraser') {
    return { label: 'Erase parts', icon: 'part-eraser', color: null };
  }
  const button = [
    ...DRAW_BUTTONS,
    ...WALL_BUTTONS,
    WALL_ERASER,
    WALL_PART_ERASER,
    ...FLOOR_BUTTONS,
    NOTE_BUTTON,
  ].find((b) => b.tool === tool);
  if (!button) {
    return MOVE_DISPLAY;
  }
  const color = DRAW_TOOLS.includes(tool) ? 'pen' : WALL_TOOLS.includes(tool) ? 'wall' : null;
  return { label: button.label, icon: button.icon, color };
}

/** The eraser that holding the end-line key swaps to from {@code tool}, or null outside the draw and wall tools. */
export function heldEraserFor(tool: Tool, canDraw: boolean, seesAsGm: boolean): Tool | null {
  if (DRAW_TOOLS.includes(tool) && canDraw) {
    return 'eraser';
  }
  if (WALL_TOOLS.includes(tool) && seesAsGm) {
    return 'wall-eraser';
  }
  return null;
}

/** What the Move button's title says of where tokens go, for each token snap. */
const SNAP_HINTS: Record<TokenSnap, string> = {
  FREE: 'Hold Alt while dragging to snap to the grid.',
  HALF: 'Tokens snap to half squares, as the GM set it.',
  GRID: 'Tokens snap to the middle of squares, as the GM set it.',
};

/** The tool grids have four buttons a row (see {@code .compact button}). */
const TOOL_COLUMNS = 4;

export type ToolSection = 'Play' | 'Draw' | 'Walls' | 'Floors' | 'Notes' | 'Sheet';
const SECTION_NAMES: readonly ToolSection[] = ['Play', 'Draw', 'Walls', 'Floors', 'Notes', 'Sheet'];

/** The left strip's sections, with the icons that stand for them. */
export const TOOL_SECTIONS: Record<ToolSection, StripSection<ToolSection>> = {
  Play: { id: 'Play', label: 'Play', icon: 'pointer' },
  Draw: { id: 'Draw', label: 'Draw', icon: 'draw' },
  Walls: { id: 'Walls', label: 'Walls', icon: 'walls' },
  Floors: { id: 'Floors', label: 'Floors', icon: 'floor-tiles' },
  Notes: { id: 'Notes', label: 'Notes', icon: 'note' },
  Sheet: { id: 'Sheet', label: 'Sheet', icon: 'sheet' },
};

/**
 * Left column: one section at a time, picked with the icons on its left edge, which can be dragged into another order. Play has moving and the view (and the
 * fog of war for the GM), Draw the drawing tools (everybody who may draw), Walls and Floors are the GM's. Notes lists the notes of
 * the map, in alphabetical order, to open with a double-click: every note for the GM, who also adds them there, and
 * the published ones for players; the GM also reveals, hides and deletes them there. Sheet shows
 * the sheet of the PC/NPC last selected whose sheet the viewer may see, read only, until another one is selected.
 */
@Component({
  selector: 'app-board-toolbar',
  imports: [
    CharacterSheetPanel,
    ColorPalette,
    FloorPanel,
    Icon,
    NgTemplateOutlet,
    NoteList,
    SectionStrip,
  ],
  template: `
    <app-section-strip
      side="left"
      label="Tool sections"
      [sections]="strip()"
      [active]="dock.shown()"
      [pinned]="dock.pinned() ? 'Play' : null"
      pinnedPlace="above"
      [reorderable]="true"
      (picked)="dock.pick($event)"
      (moved)="dock.move($event.id, $event.target, $event.after)"
    />

    @if (dock.open()) {
      <div class="column" [class.sheet]="dock.shown() === 'Sheet'">
        @if (dock.pinned()) {
          <div class="content dock" role="region" aria-label="Play">
            <div class="head">
              <h2 class="title">Play</h2>
              <ng-container *ngTemplateOutlet="playPin" />
            </div>
            <ng-container *ngTemplateOutlet="playTools" />
          </div>
        }
        @if (dock.shown(); as section) {
          <div class="content" role="region" [attr.aria-label]="section">
            <div class="head">
              @if (section === 'Sheet' && sheetToken()) {
                <!-- The PC/NPC shown, and its buttons, in the place of the section's name. -->
                <h2
                  class="title ellipsis editable"
                  tabindex="0"
                  [title]="sheetName() + ': double-click to edit the sheet'"
                  (dblclick)="editSheet()"
                  (keydown.f2)="editSheet()"
                >
                  {{ sheetName() }}
                </h2>
                <span class="head-buttons">
                  <button
                    type="button"
                    class="icon"
                    aria-label="Open the sheet in a window"
                    title="Open the sheet in a window of its own, wide enough for the campaign's layout"
                    (click)="openSheet()"
                  >
                    <app-icon name="pop-out" [size]="16" />
                  </button>
                  <button
                    type="button"
                    class="icon"
                    aria-label="Edit sheet"
                    title="Edit the sheet: description, stats, skills, hit points, gear and weapons"
                    (click)="editSheet()"
                  >
                    <app-icon name="edit" [size]="16" />
                  </button>
                </span>
              } @else {
                <h2 class="title">{{ section }}</h2>
              }
              @if (section === 'Play') {
                <ng-container *ngTemplateOutlet="playPin" />
              }
            </div>
            @if (section === 'Play') {
              <ng-container *ngTemplateOutlet="playTools" />
              <p class="hint">
                @if (touchScreen) {
                  Pinch with two fingers to zoom, and drag the background to pan. Hold a finger
                  still on the board to ping.
                } @else {
                  Scroll to zoom. Drag the background (or use the right mouse button) to pan. Ctrl+Z
                  (Cmd+Z on a Mac) undoes what you did last: a move, a drawing, a wall or a
                  deletion.
                }
              </p>
            }

            @if (section === 'Draw') {
              <div class="group">
                <div class="tools compact">
                  @for (b of drawButtons(); track b.tool) {
                    <ng-container *ngTemplateOutlet="toolButton; context: { $implicit: b }" />
                  }
                </div>
                <ng-container
                  *ngTemplateOutlet="toolCaption; context: { $implicit: drawButtons() }"
                />
                <app-color-palette
                  [(color)]="penColor"
                  [presetColors]="presetColors()"
                  [(recent)]="penRecent"
                  alpha
                  (picked)="pickDrawTool()"
                />
                <label class="field"
                  >Width {{ penWidth() }}
                  <input
                    type="range"
                    min="1"
                    [max]="maxPenWidth()"
                    [value]="penWidth()"
                    (input)="penWidth.set(+valueOf($event))"
                  />
                </label>
                <div class="clear-row" role="group" aria-label="Clear drawings">
                  <span class="clear-label">Clear drawings</span>
                  <button
                    type="button"
                    class="small"
                    aria-label="Clear my drawings"
                    [disabled]="!hasMyDrawings()"
                    (click)="clearMyDrawings.emit()"
                    title="Clear my drawings: remove everything you have drawn on this map"
                  >
                    Mine
                  </button>
                  <button
                    type="button"
                    class="small"
                    aria-label="Clear player drawings"
                    [disabled]="!hasPlayerDrawings()"
                    (click)="clearPlayerDrawings.emit()"
                    title="Clear player drawings: remove everything the players have drawn on this map"
                  >
                    Players'
                  </button>
                  @if (isGm()) {
                    <button
                      type="button"
                      class="small"
                      aria-label="Clear all drawings"
                      [disabled]="!hasDrawings()"
                      (click)="clearAllDrawings.emit()"
                      title="Clear all drawings: remove every drawing on this map, yours and the players'"
                    >
                      All
                    </button>
                  }
                </div>
              </div>
            }

            @if (section === 'Walls') {
              <div class="group">
                <div class="tools compact">
                  @for (b of wallButtons; track b.tool) {
                    <ng-container *ngTemplateOutlet="toolButton; context: { $implicit: b }" />
                  }
                </div>
                <ng-container
                  *ngTemplateOutlet="toolCaption; context: { $implicit: wallButtons }"
                />
                <app-color-palette
                  label="Wall color"
                  [(color)]="wallColor"
                  [presetColors]="wallPresetColors()"
                  [(recent)]="wallRecent"
                  (picked)="pickWallTool()"
                />
              </div>
            }

            @if (section === 'Floors') {
              <div class="group">
                <div class="tools compact">
                  @for (b of floorButtons; track b.tool) {
                    <ng-container *ngTemplateOutlet="toolButton; context: { $implicit: b }" />
                  }
                </div>
                <ng-container
                  *ngTemplateOutlet="toolCaption; context: { $implicit: floorButtons }"
                />
                <app-floor-panel
                  (drawRequested)="pickFloorTool()"
                  (editRequested)="tool.set('floor-edit')"
                />
              </div>
            }

            @if (section === 'Notes') {
              @if (isGm()) {
                <button
                  type="button"
                  class="add-note"
                  [attr.data-tool]="noteButton.tool"
                  [class.active]="tool() === noteButton.tool"
                  [attr.aria-pressed]="tool() === noteButton.tool"
                  [title]="noteButton.title"
                  (click)="tool.set(noteButton.tool)"
                >
                  <app-icon [name]="noteButton.icon" [size]="16" /> Add note
                </button>
                @if (tool() === noteButton.tool) {
                  <p class="tool-caption" role="status">
                    <strong>{{ noteButton.label }}:</strong> {{ noteButton.hint }}
                  </p>
                }
              }
              <app-note-list
                [notes]="notes()"
                [isGm]="isGm()"
                (opened)="noteOpened.emit($event)"
                (revealChange)="noteRevealChange.emit($event)"
                (deleteRequested)="noteDeleteRequested.emit($event)"
              />
            }

            @if (section === 'Sheet') {
              @if (sheetToken(); as token) {
                @if (board(); as b) {
                  <app-character-sheet-panel
                    [token]="token"
                    [stats]="b.stats"
                    [skills]="b.skills"
                    [hitPoints]="b.hitPoints"
                    [fields]="b.fields ?? []"
                    [trackExperience]="b.trackExperience ?? false"
                    [modifierStyle]="b.statModifierStyle ?? 'CHEVRON'"
                    [library]="b.gear ?? []"
                    [layout]="b.sheetLayout"
                    [panelLayout]="b.sheetPanelLayout"
                    view="panel"
                    [bare]="true"
                  />
                }
              } @else {
                <p class="hint">
                  Select a PC or NPC to show its sheet here: stats, skills, hit points, gear and
                  weapons.
                </p>
              }
            }
          </div>
        }
        <!-- The page's resize handle, on the column's inner edge. -->
        <ng-content select="app-panel-resizer" />
      </div>
    }

    <!-- Move, Fit view and the fog buttons: the Play section, or pinned at the top above the section shown. -->
    <ng-template #playTools>
      <div class="tools view-tools">
        <button
          type="button"
          class="grow"
          [class.active]="tool() === 'select'"
          (click)="tool.set('select')"
          [title]="moveTitle()"
        >
          Move
        </button>
        <button
          type="button"
          class="icon"
          aria-label="Fit view"
          (click)="fitView.emit()"
          title="Fit the whole board in the window"
        >
          <app-icon name="fit-view" />
        </button>
      </div>
      @if (isGm()) {
        <div class="tools compact snap-tools" role="group" aria-label="Token movement">
          @for (b of snapButtons; track b.snap) {
            <button
              type="button"
              class="icon"
              [attr.aria-label]="b.label"
              [attr.aria-pressed]="tokenSnap() === b.snap"
              [class.active]="tokenSnap() === b.snap"
              [title]="b.title"
              (click)="setTokenSnap(b.snap)"
            >
              <app-icon [name]="b.icon" />
            </button>
          }
        </div>
      }
      @if (isGm() && fogEnabled() && !autoRecalculateFog()) {
        <div class="tools fow-tools">
          <button
            type="button"
            class="icon"
            aria-label="Update FoW"
            (click)="recalculateFog.emit()"
            title="Recalculate the field of vision and explored areas from where the PCs stand now"
          >
            <app-icon name="update-fog" />
          </button>
        </div>
      }
    </ng-template>

    <!-- Pins Play at the top, above whichever section is shown, or takes it back among the sections. -->
    <ng-template #playPin>
      <button
        type="button"
        class="small pin"
        [class.active]="dock.pinned()"
        [attr.aria-pressed]="dock.pinned()"
        aria-label="Keep Play in view"
        [title]="
          dock.pinned()
            ? 'Unpin: Play becomes a section like the others again'
            : 'Pin: keep Play in view above whichever section is shown'
        "
        (click)="dock.setPinned(!dock.pinned())"
      >
        <app-icon name="pin" [size]="14" /> {{ dock.pinned() ? 'Unpin' : 'Pin' }}
      </button>
    </ng-template>

    <!-- How to use the picked tool of a section's tool row, or a nudge to pick one. -->
    <ng-template #toolCaption let-buttons>
      <p class="tool-caption" role="status">
        @if (pickedOf(buttons); as b) {
          <strong>{{ b.label }}:</strong> {{ b.hint }}
        } @else {
          Pick a tool above; hover one to read what it does.
        }
      </p>
    </ng-template>

    <ng-template #toolButton let-b>
      <button
        type="button"
        class="icon"
        [attr.aria-label]="b.label"
        [attr.data-tool]="b.tool"
        [class.active]="tool() === b.tool"
        (click)="tool.set(b.tool)"
        [title]="b.title"
      >
        <app-icon [name]="b.icon" />
      </button>
    </ng-template>
  `,
  styles: `
    :host {
      display: flex;
      flex-shrink: 0;
      min-height: 0;
      background: var(--panel);
    }

    /*
     * The section lies over the board instead of narrowing it, so the map stays where it is as the panel opens,
     * closes or is resized; it is as wide whichever section it shows.
     */
    :host {
      position: relative;
    }
    .column {
      position: absolute;
      top: 0;
      bottom: 0;
      left: 100%;
      z-index: var(--z-flyout);
      display: flex;
      flex-direction: column;
      width: var(--toolbar-width, 150px);
      max-width: calc(100vw - 7rem);
      min-height: 0;
      background: var(--panel);
      box-shadow: var(--shadow-popover);
    }

    .content {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      flex: 1 1 auto;
      min-height: 0;
      padding: var(--space-md);
      overflow-y: auto;
    }

    /* Pinned Play: as tall as its buttons, above the section shown. */
    .dock {
      flex: 0 0 auto;
      border-bottom: 1px solid var(--border);
    }

    /* Alone in the column: the page's resize handle beside it is no div. */
    .dock:only-of-type {
      flex: 1 1 auto;
      border-bottom: none;
    }

    .head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-xs);
    }

    .pin {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs);
    }

    .title {
      margin: 0;
      font-size: var(--text-md);
    }

    .title.editable {
      min-width: 0;
      cursor: pointer;
      user-select: none;
    }

    .head-buttons {
      display: inline-flex;
      flex: 0 0 auto;
    }

    .head-buttons .icon {
      border-color: transparent;
      color: var(--muted);
    }

    .head-buttons .icon:hover {
      color: var(--text);
    }

    .group {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }

    .tools {
      display: flex;
      gap: var(--space-sm);
    }

    .view-tools .grow {
      flex: 1;
    }

    .fow-tools button {
      flex: 1;
      min-width: 0;
    }

    .view-tools .icon {
      flex: 0 0 auto;
      width: 2.4rem;
    }

    /* Tool rows hold four equal buttons and wrap onto more lines when there are more. */
    .compact {
      flex-wrap: wrap;
      gap: var(--space-xs);
    }

    .compact button {
      flex: 0 0 calc((100% - 0.75rem) / 4);
      min-width: 0;
      padding-inline: 0;
    }

    .icon {
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .tool-caption,
    .clear-label {
      margin: 0;
      font-size: var(--text-sm);
      color: var(--muted);
    }

    .clear-row,
    .add-note {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-xs);
    }

    .add-note {
      justify-content: center;
    }

    .clear-label {
      flex-basis: 100%;
    }
  `,
  host: {
    '[class.collapsed]': '!dock.open()',
  },
})
export class BoardToolbar {
  /** Not required: the page reads the dock (which depends on it) before the inputs are set. */
  readonly isGm = input(false);
  readonly fogEnabled = input(false);
  /** The fog follows the PCs by itself, so there is nothing to recalculate by hand. */
  readonly autoRecalculateFog = input(false);
  /** The GM can always draw; players only when the rule allows it. */
  readonly canDraw = input(false);
  readonly tool = model<Tool>('select');
  readonly penColor = model('#ff3b30');
  readonly penWidth = model(4);
  readonly maxPenWidth = input(100);
  /** Whether there is anything for the buttons to clear; the buttons are greyed out otherwise. */
  readonly hasDrawings = input(false);
  readonly hasPlayerDrawings = input(false);
  readonly hasMyDrawings = input(false);
  readonly clearMyDrawings = output<void>();
  readonly clearPlayerDrawings = output<void>();
  readonly clearAllDrawings = output<void>();
  readonly fitView = output<void>();
  /** Where the GM lets tokens be put down; the GM sets it with the buttons under Move. */
  readonly tokenSnap = input<TokenSnap>('FREE');
  /** Whether pressing and holding on the board pings, as the user chose on the settings page. */
  readonly pingOnHold = input(true);
  readonly recalculateFog = output<void>();
  /** The PC/NPC whose sheet the Sheet section shows; null until one is selected. */
  readonly sheetToken = input<Token | null>(null);
  /** The name of the PC/NPC whose sheet the Sheet section shows, and its type, as its heading. */
  protected readonly sheetName = computed(() => {
    const token = this.sheetToken();
    return token ? `${token.label} (${token.type})` : '';
  });
  private readonly actions = inject(BoardActions);

  /** Opens the sheet shown in a window of its own, over the board. */
  protected openSheet(): void {
    const token = this.sheetToken();
    if (token) {
      this.actions.openSheetWindow(token.id);
    }
  }

  /** Edits the sheet shown: in the full sheet's window, which opens with its form. */
  protected editSheet(): void {
    const token = this.sheetToken();
    if (token) {
      this.actions.openSheetWindow(token.id, { edit: true });
    }
  }
  /**
   * The campaign's stats, skills, HP rules and gear, for the sheet: the board without its maps, so moves on them do
   * not draw the toolbar again.
   */
  readonly board = input<Campaign | null>(null);
  /** The notes of the map shown; for players the server only sends the published ones. */
  readonly notes = input<readonly Note[]>([]);
  /** A note of the list was double-clicked (or Enter pressed on it): open its window. */
  readonly noteOpened = output<string>();
  /** GM: the eye of a note was clicked, to publish it to the players or hide it again. */
  readonly noteRevealChange = output<{ id: string; revealed: boolean }>();
  /** GM: the trash can of a note was clicked; the note is deleted at once, and Undo (or Ctrl+Z) brings it back. */
  readonly noteDeleteRequested = output<string>();

  /** First row of the draw palette; customizable on the settings page. */
  readonly presetColors = input<readonly string[]>([
    '#000000',
    '#ffffff',
    '#ff0000',
    '#008000',
    '#0000ff',
  ]);
  /** GM only: the color new walls, doors and secret doors are drawn in. */
  readonly wallColor = model(DEFAULT_WALL_PALETTE[0]);
  /** First row of the wall palette; customizable on the settings page. */
  readonly wallPresetColors = input<readonly string[]>(DEFAULT_WALL_PALETTE);

  protected readonly drawButtons = computed<readonly ToolButton[]>(() => [
    ...DRAW_BUTTONS,
    {
      tool: 'eraser',
      label: 'Erase drawings',
      icon: 'eraser',
      title:
        (this.isGm()
          ? 'Click a drawing to erase it'
          : 'Click a drawing made by a player to erase it') +
        '; hold Shift for Erase parts. While drawing, hold your end-line key (Space by default) to erase until you let go, with or without Shift',
      hint: this.isGm()
        ? 'click a drawing to erase it; Shift erases parts.'
        : "click a player's drawing to erase it; Shift erases parts.",
    },
    {
      tool: 'part-eraser',
      label: 'Erase parts',
      icon: 'part-eraser',
      title:
        'Drag over the parts of ' +
        (this.isGm() ? 'drawings' : "players' drawings") +
        ' to erase; the rest of them stays. Lines are cut across their whole width. Hold Shift for Erase drawings',
      hint: this.isGm()
        ? 'drag over the parts of drawings to erase; Shift erases whole ones.'
        : "drag over the parts of players' drawings to erase; Shift erases whole ones.",
    },
  ]);
  /**
   * Which section is shown, Play pinned at the top or not, the order of the icons, and whether the panel is put away.
   * The sections are those the viewer has: Draw only while they may draw, Walls for the GM. The page reads it to know
   * how much of the board the column covers and to keep one panel open on a narrow screen, and hides and unhides it.
   */
  readonly dock = new SectionDock<ToolSection>({
    names: SECTION_NAMES,
    available: () => [
      'Play',
      ...(this.canDraw() ? (['Draw'] as const) : []),
      ...(this.isGm() ? (['Walls', 'Floors'] as const) : []),
      'Notes',
      'Sheet',
    ],
    fallback: 'Play',
    pinnable: 'Play',
    keys: { section: 'rrpg.toolbarSection', order: 'rrpg.toolbarOrder', pinned: 'rrpg.playPinned' },
  });
  protected readonly strip = computed(() =>
    this.dock.sections().map((name) => TOOL_SECTIONS[name]),
  );

  /**
   * What Move does and how the board is moved about: the Play hint's few words, said again here as pinned Play leaves
   * the hint out.
   */
  protected readonly moveTitle = computed(() =>
    [
      `Move tokens. ${SNAP_HINTS[this.tokenSnap()]}`,
      `${this.pingOnHold() ? 'Hold or Alt+click' : 'Alt+click'} to ping${
        this.isGm() ? '; add Shift to pull everyone there' : ''
      }.`,
      this.touchScreen
        ? 'Pinch with two fingers to zoom, and drag the background to pan.'
        : 'Scroll to zoom; drag the background (or use the right mouse button) to pan. Ctrl+Z (Cmd+Z on a Mac) undoes what you did last.',
    ].join(' '),
  );

  protected readonly snapButtons = SNAP_BUTTONS;

  /** GM: sets where everybody's tokens may be put down. */
  protected setTokenSnap(tokenSnap: TokenSnap): void {
    if (tokenSnap !== this.tokenSnap()) {
      this.actions.updateSettings({ tokenSnap });
    }
  }

  /** A touch screen (a tablet or phone), where the hints speak of fingers rather than the mouse and keys. */
  protected readonly touchScreen =
    typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

  /** Shows the Floors section (the shortcut for floors asks for it). */
  showFloors(): void {
    this.dock.show('Floors');
    this.pickFloorTool();
  }

  /** Shows the Sheet section, the one home of the character sheets (the side panel's Sheet button asks for it). */
  showSheet(): void {
    this.dock.show('Sheet');
  }

  protected readonly floorButtons = FLOOR_BUTTONS;

  protected readonly wallButtons: readonly ToolButton[] = [
    ...WALL_BUTTONS,
    WALL_ERASER,
    WALL_PART_ERASER,
  ];

  /** The button of the picked tool among {@code buttons}, if one of them is picked. */
  protected pickedOf(buttons: readonly ToolButton[]): ToolButton | undefined {
    return buttons.find((b) => b.tool === this.tool());
  }
  protected readonly noteButton = NOTE_BUTTON;

  /** The recently used drawing and wall colors, kept here so they outlive their section being hidden. */
  protected readonly penRecent = signal<readonly string[]>([]);
  protected readonly wallRecent = signal<readonly string[]>([]);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** The draw and wall tools a color pick switches back to; the erasers do not count. */
  private lastDrawTool: Tool = 'pen';
  private lastWallTool: Tool = 'wall';
  private lastFloorTool: Tool = 'floor-rect';

  constructor() {
    // The first colors (the drawing color is random per player) are kept as recently used, for the arrow keys too.
    let seeded = false;
    effect(() => {
      const pen = this.penColor();
      const wall = this.wallColor();
      if (!seeded) {
        seeded = true;
        untracked(() => {
          this.penRecent.set(seedRecent(this.penRecent(), this.presetColors(), pen));
          this.wallRecent.set(seedRecent(this.wallRecent(), this.wallPresetColors(), wall));
        });
      }
    });
    effect(() => {
      const tool = this.tool();
      if (DRAW_TOOLS.includes(tool)) {
        this.lastDrawTool = tool;
      } else if (WALL_TOOLS.includes(tool)) {
        this.lastWallTool = tool;
      } else if (FLOOR_DRAW_TOOLS.includes(tool)) {
        this.lastFloorTool = tool;
      }
    });
    // Floors are in the way only while they are worked on: leaving their section lets go of their tools.
    let floorsShown = false;
    effect(() => {
      const shown = this.dock.shown() === 'Floors';
      if (floorsShown && !shown) {
        untracked(() => {
          if (isFloorTool(this.tool())) {
            this.tool.set('select');
          }
        });
      }
      floorsShown = shown;
    });
  }

  /** Picking a drawing color means drawing: unless a draw tool is already in hand, take the last one used. */
  protected pickDrawTool(): void {
    if (!DRAW_TOOLS.includes(this.tool())) {
      this.tool.set(this.lastDrawTool);
    }
  }

  /** Picking a wall color means building: unless a wall tool is already in hand, take the last one used. */
  protected pickWallTool(): void {
    if (!WALL_TOOLS.includes(this.tool())) {
      this.tool.set(this.lastWallTool);
    }
  }

  /** Picking a texture means laying a floor: unless a tool that does is in hand, take the last one used. */
  protected pickFloorTool(): void {
    if (!FLOOR_DRAW_TOOLS.includes(this.tool())) {
      this.tool.set(this.lastFloorTool);
    }
  }

  /**
   * An arrow key while a draw, wall or floor tool is in hand: takes the neighbouring tool of its grid, as laid out in the
   * toolbar (the clear buttons are skipped), or with Shift the neighbouring swatch of its palette (floors have none). False when no
   * such tool is in hand, or when the focus is on a slider or radio button (which the arrows move), so the key is
   * left alone.
   */
  arrowKey(dx: -1 | 0 | 1, dy: -1 | 0 | 1, shift: boolean): boolean {
    // The key press went to the focused element, which may use the arrows itself.
    if (usesArrowKeys(document.activeElement)) {
      return false;
    }
    const tool = this.tool();
    const drawing = this.canDraw() && this.drawButtons().some((b) => b.tool === tool);
    const building = this.isGm() && this.wallButtons.some((b) => b.tool === tool);
    const flooring = this.isGm() && isFloorTool(tool);
    if (!drawing && !building && (!flooring || shift)) {
      return false;
    }
    if (shift) {
      this.stepColor(drawing, dx, dy);
    } else {
      const buttons = drawing
        ? this.drawButtons()
        : building
          ? this.wallButtons
          : this.floorButtons;
      const tools = buttons.map((b) => b.tool);
      const next = gridStep(
        tools.map(() => true),
        tools.indexOf(tool),
        dx,
        dy,
        TOOL_COLUMNS,
      );
      if (next !== null) {
        this.tool.set(tools[next]);
      }
    }
    this.focusToolButton();
    return true;
  }

  private stepColor(drawing: boolean, dx: -1 | 0 | 1, dy: -1 | 0 | 1): void {
    const color = drawing ? this.penColor : this.wallColor;
    const recent = drawing ? this.penRecent : this.wallRecent;
    const presets = drawing ? this.presetColors() : this.wallPresetColors();
    const next = paletteStep(presets, recent(), color(), dx, dy);
    if (next) {
      color.set(next);
      if (drawing) {
        this.pickDrawTool();
      } else {
        this.pickWallTool();
      }
    }
  }

  /** Keeps the keyboard focus, when it is on a tool button, on the tool in hand. */
  private focusToolButton(): void {
    const focused = document.activeElement as HTMLElement | null;
    if (focused?.dataset['tool'] && this.host.nativeElement.contains(focused)) {
      this.host.nativeElement
        .querySelector<HTMLButtonElement>(`button[data-tool="${this.tool()}"]`)
        ?.focus();
    }
  }

  protected readonly valueOf = valueOf;
}
