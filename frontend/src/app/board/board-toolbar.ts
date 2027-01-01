import { NgTemplateOutlet } from '@angular/common';
import { ToolsMenu } from './panels/tools-menu';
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
import {
  GridShape,
  Handout,
  Note,
  Stroke,
  Token,
  TokenSnap,
  Wall,
  WallCap,
  WallThickness,
} from '../core/models';
import { readJson, writeJson } from '../core/storage';
import { isRecord } from '../core/plain-values';
import type { WallStyleChange } from '../core/commands/wall-commands';
import type { StrokeStyleChange } from '../core/commands/drawing-commands';
import { BoardActions } from '../pages/board/board-actions';
import { DEFAULT_WALL_PALETTE } from '../core/settings.service';
import { Icon } from '../ui/icon';
import { PinButton } from '../ui/pin-button';
import { SegmentedControl, SegmentOption } from '../ui/segmented-control';
import { ColorPalette, paletteStep, seedRecent } from './color-palette';
import { gridStep } from './grid-step';
import { ClockList } from './clock-list';
import { HandoutList } from './handout-list';
import { NoteList } from './note-list';
import { CharacterSheetPanel } from './panels/character-sheet-panel';
import { FloorPanel } from './panels/floor-panel';
import { SectionDock } from './panels/section-dock';
import { SectionStrip, StripSection } from './panels/section-strip';
import { Tool } from './pixi-board';
import { isFloorTool } from './pixi/tools';
import { usesArrowKeys } from './typing';
import { valueOf } from '../ui/dom-events';
import { PlayTools } from './play-tools';
import { isTouchScreen } from './touch-screen';
import { ToolRow } from './tool-row';
import { HexShape, isHexes } from '../core/hexes';
import {
  drawButtonsFor,
  onHexes,
  DRAW_TOOLS,
  FLOOR_BUTTONS,
  FLOOR_DRAW_TOOLS,
  NOTE_BUTTON,
  TOOL_COLUMNS,
  ToolButton,
  WALL_BUTTONS,
  WALL_ERASER,
  WALL_PART_ERASER,
  WALL_SELECT,
  WALL_TOOLS,
} from './tool-buttons';
import { FLYOUT_PANEL_STYLES } from './panels/flyout-panel-styles';
import { BoardTool, campaignTools } from '../core/board-tools';
import { Brush, FIRST_BRUSH } from '../travel/brush';
import { PaintPanel } from '../travel/paint-panel';
import { PaintPicture } from '../travel/paint-picture';
import { TravelPanel } from '../travel/travel-panel';
import { ViewTools } from '../travel/view-tools';

export type ToolSection =
  | 'Play'
  | 'Travel'
  | 'Paint'
  | 'Draw'
  | 'Walls'
  | 'Floors'
  | 'Notes'
  | 'Handouts'
  | 'Clocks'
  | 'Sheet';

/**
 * The sections whose tools their shortcut or their icon takes up, the one used last (see
 * {@link BoardToolbar.showSection}).
 */
export type ToolTabSection = 'Draw' | 'Walls' | 'Floors';
const TOOL_TAB_SECTIONS: readonly ToolTabSection[] = ['Draw', 'Walls', 'Floors'];

/** The tool taken last in each of those sections. */
type SectionTools = Record<ToolTabSection, Tool>;

/** Each section's tool before one was taken there in this browser: its first drawing tool. */
const DEFAULT_SECTION_TOOLS: SectionTools = { Draw: 'pen', Walls: 'wall', Floors: 'floor-rect' };

/** Where this browser keeps the tool taken last in each section. */
const SECTION_TOOLS_KEY = 'rrpg.sectionTools';

/** The tool taken last in each section in this browser; a section without one kept (or kept wrong), its default. */
function rememberedSectionTools(): SectionTools {
  const kept = readJson(SECTION_TOOLS_KEY, isRecord, {});
  const toolOf = (section: ToolTabSection) =>
    typeof kept[section] === 'string' ? (kept[section] as Tool) : DEFAULT_SECTION_TOOLS[section];
  return { Draw: toolOf('Draw'), Walls: toolOf('Walls'), Floors: toolOf('Floors') };
}

/** Keeps the tool taken last in each section in this browser (a convenience: without storage it is not kept). */
function rememberSectionTools(tools: SectionTools): void {
  writeJson(SECTION_TOOLS_KEY, tools);
}
const SECTION_NAMES: readonly ToolSection[] = [
  'Play',
  'Travel',
  'Paint',
  'Draw',
  'Walls',
  'Floors',
  'Notes',
  'Handouts',
  'Clocks',
  'Sheet',
];

/** What decides which of the left strip's sections a viewer has. */
export interface SectionViewer {
  isGm: boolean;
  /** Whether they may draw: the GM always, a player while the players may. */
  canDraw: boolean;
  /** The tools the campaign has. */
  tools: readonly BoardTool[];
  /** How many published notes of the map shown, handouts and clocks the viewer has (for a player: those shown to them). */
  notes: number;
  handouts: number;
  clocks: number;
  /** The map shown is a travel map, which has a land to travel and to paint, and no walls, floors, drawings or notes. */
  travel?: boolean;
}

/**
 * The left strip's sections a viewer has. The GM has each tool the campaign has, Walls and Floors being theirs alone.
 * A player has a section once it has something for them, whether the GM has the tool on or not: Notes once a note of
 * the map is published, Handouts once one is revealed to them, Clocks once one is shown; Draw while they may draw and
 * the campaign has it, and Sheet while the campaign has sheets. On a travel map Travel stands in for Play, also once
 * the GM has turned travel maps off, as the map is still there to look at.
 */
export function sectionsFor(viewer: SectionViewer): ToolSection[] {
  const has = (tool: BoardTool) => viewer.tools.includes(tool);
  const shown = (tool: BoardTool, content: number) => (viewer.isGm ? has(tool) : content > 0);
  const place = !viewer.travel;
  const sections: ToolSection[] = [place ? 'Play' : 'Travel'];
  if (!place && viewer.isGm && has('TRAVEL')) {
    sections.push('Paint');
  }
  if (place && viewer.canDraw && has('DRAW')) {
    sections.push('Draw');
  }
  if (place && viewer.isGm && has('WALLS')) {
    sections.push('Walls');
  }
  if (place && viewer.isGm && has('FLOORS')) {
    sections.push('Floors');
  }
  if (place && shown('NOTES', viewer.notes)) {
    sections.push('Notes');
  }
  if (shown('HANDOUTS', viewer.handouts)) {
    sections.push('Handouts');
  }
  if (shown('CLOCKS', viewer.clocks)) {
    sections.push('Clocks');
  }
  if (has('SHEET')) {
    sections.push('Sheet');
  }
  return sections;
}

/** The left strip's sections, with the icons that stand for them. */
export const TOOL_SECTIONS: Record<ToolSection, StripSection<ToolSection>> = {
  Play: { id: 'Play', label: 'Play', icon: 'pointer' },
  Travel: { id: 'Travel', label: 'Travel', icon: 'compass' },
  Paint: { id: 'Paint', label: 'Paint', icon: 'hex-flat' },
  Draw: { id: 'Draw', label: 'Draw', icon: 'draw' },
  Walls: { id: 'Walls', label: 'Walls', icon: 'walls' },
  Floors: { id: 'Floors', label: 'Floors', icon: 'floor-tiles' },
  Notes: { id: 'Notes', label: 'Notes', icon: 'note' },
  Handouts: { id: 'Handouts', label: 'Handouts', icon: 'handout' },
  Clocks: { id: 'Clocks', label: 'Clocks', icon: 'clocks' },
  Sheet: { id: 'Sheet', label: 'Sheet', icon: 'sheet' },
};

/**
 * Left column: one section at a time, picked with the icons on its left edge, which can be dragged into another order. Play has moving and the view (and the
 * fog of war for the GM), Draw the drawing tools (everybody who may draw), Walls and Floors are the GM's. Notes lists the notes of
 * the map, in alphabetical order, to open with a double-click: every note for the GM, who also adds them there, and
 * the published ones for players; the GM also reveals, hides and deletes them there. Handouts lists the campaign's
 * handouts (the GM's to make, reveal, open for the players and delete; a player's to read again). Clocks lists the
 * campaign's clocks (the GM's to make, show, put on the board, fill and delete; a player has it once a clock is shown
 * to them, to see and fill those the GM lets them). Sheet shows
 * the sheet of the PC/NPC last selected whose sheet the viewer may see, read only, until another one is selected.
 */
@Component({
  selector: 'app-board-toolbar',
  imports: [
    ToolsMenu,
    CharacterSheetPanel,
    ClockList,
    ColorPalette,
    FloorPanel,
    Icon,
    NgTemplateOutlet,
    HandoutList,
    NoteList,
    PaintPanel,
    PaintPicture,
    TravelPanel,
    ViewTools,
    PinButton,
    PlayTools,
    SectionStrip,
    SegmentedControl,
    ToolRow,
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
      (picked)="pickSection($event)"
      (moved)="dock.move($event.id, $event.target, $event.after)"
    >
      <app-tools-menu side="left" />
    </app-section-strip>

    @if (dock.open()) {
      <div class="column" [class.sheet]="dock.shown() === 'Sheet'">
        @if (dock.pinned()) {
          <div class="content dock" role="region" aria-label="Play">
            <div class="head">
              <h2 class="title">Play</h2>
              <app-pin-button
                section="Play"
                place="above"
                [pinned]="dock.pinned()"
                (pinnedChange)="dock.setPinned($event)"
              />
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
                <app-pin-button
                  section="Play"
                  place="above"
                  [pinned]="dock.pinned()"
                  (pinnedChange)="dock.setPinned($event)"
                />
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
                  deletion. Ctrl+Shift+Z redoes it.
                }
              </p>
            }

            @if (section === 'Travel') {
              <div class="group">
                <app-view-tools [(tool)]="tool" (fitView)="fitView.emit()" />
                <app-travel-panel [(tool)]="tool" />
                <p class="hint">
                  {{
                    touchScreen
                      ? 'Pinch with two fingers to zoom, and drag to move the map about.'
                      : 'Scroll to zoom, and drag to move the map about.'
                  }}
                </p>
              </div>
            }

            @if (section === 'Paint') {
              @if (travelShape(); as shape) {
                <div class="group">
                  <app-view-tools [(tool)]="tool" painting (fitView)="fitView.emit()" />
                  @if (overPicture()) {
                    <app-paint-picture />
                  }
                  <app-paint-panel
                    [(brush)]="landBrush"
                    [inHand]="tool() === 'land'"
                    (inHandChange)="tool.set('land')"
                    [shape]="shape"
                    [unseen]="!shownToPlayers()"
                  />
                  @if (!overPicture()) {
                    <app-paint-picture />
                  }
                </div>
              }
            }

            @if (section === 'Draw') {
              <div class="group">
                <app-tool-row [buttons]="drawButtons()" [(tool)]="tool" />
                <app-color-palette
                  [(color)]="penColor"
                  [presetColors]="presetColors()"
                  [(recent)]="penRecent"
                  alpha
                  (picked)="pickPenColor($event)"
                />
                <label class="field"
                  >Width {{ penWidth() }}
                  <input
                    type="range"
                    min="1"
                    [max]="maxPenWidth()"
                    [value]="penWidth()"
                    (input)="penWidth.set(+valueOf($event))"
                    (change)="pickPenWidth(+valueOf($event))"
                  />
                </label>
                <div class="clear-row" role="group" aria-label="Clear drawings">
                  <span class="hint clear-label">Clear drawings</span>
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
                <app-tool-row [buttons]="wallButtons()" [(tool)]="tool" />
                <app-color-palette
                  label="Wall color"
                  [(color)]="wallColor"
                  [presetColors]="wallPresetColors()"
                  [(recent)]="wallRecent"
                  alpha
                  (picked)="pickWallColor($event)"
                />
                <app-segmented-control
                  label="Wall thickness"
                  [options]="wallThicknesses"
                  [value]="shownThickness()"
                  (picked)="pickWallThickness($event)"
                />
                <app-segmented-control
                  label="Wall ends"
                  [options]="wallCaps"
                  [value]="shownCap()"
                  (picked)="pickWallCap($event)"
                />
              </div>
            }

            @if (section === 'Floors') {
              <div class="group">
                <app-tool-row [buttons]="floorButtons" [(tool)]="tool" />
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
                  <p class="hint tool-caption" role="status">
                    <strong>{{ noteButton.label }}:</strong> {{ noteButton.hint }}
                  </p>
                }
              }
              <app-note-list
                [notes]="notes()"
                [unsaved]="unsavedIds()"
                [isGm]="isGm()"
                (opened)="noteOpened.emit($event)"
                (revealChange)="noteRevealChange.emit($event)"
                (deleteRequested)="noteDeleteRequested.emit($event)"
              />
            }

            @if (section === 'Handouts') {
              <app-handout-list
                [handouts]="handouts()"
                [isGm]="isGm()"
                [unread]="unreadHandouts()"
                [unsaved]="unsavedIds()"
                (opened)="handoutOpened.emit($event)"
                (added)="handoutAdded.emit()"
                (revealChange)="handoutRevealChange.emit($event)"
                (openForPlayers)="handoutOpenForPlayers.emit($event)"
                (deleteRequested)="handoutDeleteRequested.emit($event)"
              />
            }

            @if (section === 'Clocks') {
              <app-clock-list
                [clocks]="board()?.clocks ?? []"
                [isGm]="isGm()"
                [focus]="clockFocus()"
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
                    [resources]="b.resources ?? []"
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
      <app-play-tools
        [(tool)]="tool"
        [isGm]="isGm()"
        [fogEnabled]="fogEnabled()"
        [autoRecalculateFog]="autoRecalculateFog()"
        [hasWalls]="hasWalls()"
        [tokenSnap]="tokenSnap()"
        [gridShape]="gridShape()"
        [pingOnHold]="pingOnHold()"
        [journeyMap]="journeyMap()"
        (backToJourney)="backToJourney.emit()"
        [mayAddFromParties]="mayAddFromParties()"
        (addFromParties)="addFromParties.emit()"
        (fitView)="fitView.emit()"
        (recalculateFog)="recalculateFog.emit()"
      />
    </ng-template>
  `,
  styles: [
    FLYOUT_PANEL_STYLES,
    `
      .column {
        left: 100%;
        width: var(--toolbar-width, 150px);
        box-shadow: var(--shadow-popover);
      }

      /* Pinned Play: as tall as its buttons, above the section shown. */
      .dock {
        border-bottom: 1px solid var(--border);
      }
      .dock:only-of-type {
        border-bottom: none;
      }

      .head {
        gap: var(--space-xs);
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

      .icon {
        flex: 1;
        display: flex;
        align-items: center;
        justify-content: center;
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
  ],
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
  /** Whether the shown map has walls, which the GM may have stop their drags. */
  readonly hasWalls = input(false);
  /** The GM can always draw; players only when the rule allows it. */
  readonly canDraw = input(false);
  readonly tool = model<Tool>('select');
  readonly penColor = model('#ff3b30');
  readonly penWidth = model(4);
  readonly maxPenWidth = input(100);
  /** Whether there is anything for the buttons to clear; the buttons are grayed out otherwise. */
  readonly hasDrawings = input(false);
  readonly hasPlayerDrawings = input(false);
  readonly hasMyDrawings = input(false);
  readonly clearMyDrawings = output<void>();
  readonly clearPlayerDrawings = output<void>();
  readonly clearAllDrawings = output<void>();
  readonly fitView = output<void>();
  /** Where tokens land on the shown map, for Move's title; the GM sets it in the Map panel's Grid group. */
  readonly tokenSnap = input<TokenSnap>('FREE');
  /** Whether the shown map's grid is squares or hexes, for the templates the Play section offers. */
  readonly gridShape = input<GridShape>('SQUARES');
  /** Whether pressing and holding on the board pings, as the user chose on the settings page. */
  readonly pingOnHold = input(true);
  readonly recalculateFog = output<void>();
  /** GM: whether the travel map shown is painted over a picture: it goes above the brushes, the way to one below them. */
  readonly overPicture = input(false);
  /** The shape of the hexes of the travel map shown; null for another map. */
  readonly travelShape = input<HexShape | null>(null);
  /** Whether the players see the map shown. */
  readonly shownToPlayers = input(true);
  /** GM: the name of the travel map the map shown is a place on, with the party on its way; null for none. */
  readonly journeyMap = input<string | null>(null);
  /** GM: everyone is to go back to it. */
  readonly backToJourney = output<void>();
  /** GM: whether somebody of the parties there is not on the map shown and can be added. */
  readonly mayAddFromParties = input(false);
  readonly addFromParties = output<void>();
  /** GM: what the land of a travel map is painted with. */
  readonly landBrush = model<Brush>(FIRST_BRUSH);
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
  /** The campaign's handouts: every one for the GM, those revealed to them for a player. */
  readonly handouts = input<readonly Handout[]>([]);
  /** Player: the handouts not read yet, counted on the Handouts icon. */
  readonly unreadHandouts = input<ReadonlySet<string>>(new Set());
  /** GM: the ids of the notes and handouts with a text that is not saved. */
  readonly unsavedIds = input<ReadonlySet<string>>(new Set());
  /** A handout of the list was clicked (or Enter pressed on it): open its window. */
  readonly handoutOpened = output<string>();
  /** GM: Add handout was pressed. */
  readonly handoutAdded = output<void>();
  /** GM: the eye of a handout was clicked, to reveal it to its players or hide it again. */
  readonly handoutRevealChange = output<{ id: string; revealed: boolean }>();
  /** GM: Open for players was clicked on a handout. */
  readonly handoutOpenForPlayers = output<string>();
  /** GM: the trash can of a handout was clicked; it goes at once, and the notice's Undo brings it back. */
  readonly handoutDeleteRequested = output<string>();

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
  /** GM only: how thick new walls (and secret doors, which look like them) are drawn. */
  readonly wallThickness = model<WallThickness>('THIN');
  /** The wall thicknesses to pick from, thinnest first; the widths of medium and thick are the campaign's. */
  protected readonly wallThicknesses = namedOnHover<WallThickness>([
    {
      value: 'THIN',
      label: 'Thin walls (5 pixels): for dungeons, solid rock behind them',
      icon: 'wall-thin',
    },
    {
      value: 'MEDIUM',
      label: 'Medium walls (as thick as the campaign sets them)',
      icon: 'wall-medium',
    },
    {
      value: 'THICK',
      label: 'Thick walls (as thick as the campaign sets them)',
      icon: 'wall-thick',
    },
  ]);
  /** GM only: how new walls' (and secret doors') free ends are drawn. */
  readonly wallCap = model<WallCap>('ROUND');
  /** The drawings selected with the line select tool, whose look the color and width change. */
  readonly selectedStrokes = input<readonly Stroke[]>([]);
  /** A color or width picked while drawings are selected: for them. */
  readonly strokesStyled = output<StrokeStyleChange>();
  /** Whether the color and width picked go to the drawings selected, rather than to the lines to come. */
  protected readonly strokeStyling = computed(
    () => this.tool() === 'line-select' && this.selectedStrokes().length > 0,
  );

  /**
   * A drawing color picked: for the drawings selected with the line select tool, if any (and the lines to come); else
   * it means drawing, and unless a draw tool is in hand the last one used is taken.
   */
  protected pickPenColor(color: string): void {
    if (this.strokeStyling()) {
      this.strokesStyled.emit({ color });
    } else {
      this.pickDrawTool();
    }
  }

  /** A width let go of on the slider: for the drawings selected with the line select tool, if any. */
  protected pickPenWidth(width: number): void {
    if (this.strokeStyling()) {
      this.strokesStyled.emit({ width });
    }
  }

  /** GM only: the walls, doors and windows selected with the wall select tool, whose look the buttons change. */
  readonly selectedWalls = input<readonly Wall[]>([]);
  /** A thickness, ends or color picked while walls are selected: for them. */
  readonly wallsStyled = output<WallStyleChange>();
  /** Whether the look picked goes to the walls selected, rather than to the walls to come. */
  protected readonly styling = computed(
    () => this.tool() === 'wall-select' && this.selectedWalls().length > 0,
  );
  /** The thickness shown as picked: the selected walls' when they share one (none when not), else the one to come. */
  protected readonly shownThickness = computed(() =>
    this.styling()
      ? shared(this.selectedWalls().map((w) => w.thickness ?? 'THIN'))
      : this.wallThickness(),
  );
  /** The ends shown as picked, as {@link shownThickness}. */
  protected readonly shownCap = computed(() =>
    this.styling() ? shared(this.selectedWalls().map((w) => w.cap ?? 'ROUND')) : this.wallCap(),
  );
  /** The wall ends to pick from; where walls meet they are drawn as one, with no ends there. */
  protected readonly wallCaps = namedOnHover<WallCap>([
    { value: 'BUTT', label: 'Wall ends flat, right at the end (butt)', icon: 'wall-cap-butt' },
    { value: 'ROUND', label: 'Wall ends round', icon: 'wall-cap-round' },
    {
      value: 'SQUARE',
      label: 'Wall ends flat, half the wall’s width past the end (square)',
      icon: 'wall-cap-square',
    },
  ]);
  /** First row of the wall palette; customizable on the settings page. */
  readonly wallPresetColors = input<readonly string[]>(DEFAULT_WALL_PALETTE);

  protected readonly drawButtons = computed(() => {
    const buttons = drawButtonsFor(this.isGm());
    return isHexes(this.gridShape()) ? buttons.map(onHexes) : buttons;
  });
  /**
   * Which section is shown, Play pinned at the top or not, the order of the icons, and whether the panel is put away.
   * The sections are those the viewer has (see {@link sectionsFor}). The page reads it to know how much of the board
   * the column covers and to keep one panel open on a narrow screen, and hides and unhides it.
   */
  readonly dock = new SectionDock<ToolSection>({
    names: SECTION_NAMES,
    available: () =>
      sectionsFor({
        isGm: this.isGm(),
        canDraw: this.canDraw(),
        tools: campaignTools(this.board()?.settings),
        notes: this.notes().filter((n) => n.revealed).length,
        handouts: this.handouts().length,
        clocks: this.board()?.clocks?.length ?? 0,
        travel: this.travelShape() !== null,
      }),
    fallback: 'Play',
    pinnable: 'Play',
    instead: 'Travel',
    keys: {
      section: 'rrpg.toolbarSection',
      sectionInstead: 'rrpg.toolbarTravelSection',
      order: 'rrpg.toolbarOrder',
      pinned: 'rrpg.playPinned',
    },
  });
  protected readonly strip = computed(() =>
    this.dock
      .sections()
      .map((name) =>
        name === 'Handouts' && this.unreadHandouts().size
          ? { ...TOOL_SECTIONS[name], badge: this.unreadHandouts().size }
          : TOOL_SECTIONS[name],
      ),
  );

  /**
   * The tool taken last in each section with tools, of those the viewer has there, kept in this browser: the section's
   * shortcut or icon takes it up again (see {@link showSection}).
   */
  private readonly sectionTools = signal<SectionTools>(rememberedSectionTools());
  /** The clock picked on the board, marked in the Clocks section; null for none. */
  protected readonly clockFocus = signal<string | null>(null);

  /** The tools of a section the viewer may take up there. */
  private sectionButtons(section: ToolSection): readonly ToolButton[] {
    return section === 'Draw'
      ? this.drawButtons()
      : section === 'Walls'
        ? this.wallButtons()
        : section === 'Floors'
          ? this.floorButtons
          : [];
  }

  /**
   * Shows a section with tools (its shortcut asks for it) and takes up the tool used last there, in this browser; its
   * first drawing tool when none was, or that one is not the viewer's.
   */
  showSection(section: ToolTabSection): void {
    this.dock.show(section);
    this.takeSectionTool(section);
  }

  /**
   * A section's icon picked in the strip: that section shown, or the panel hidden when it was the one shown. A section
   * with tools shown so takes up the tool used last there, as its shortcut does.
   */
  protected pickSection(id: string): void {
    this.dock.pick(id);
    if (id === 'Paint' && this.dock.shown() === 'Paint') {
      this.tool.set('land');
    }
    if (id === 'Travel' && this.dock.shown() === 'Travel') {
      this.tool.set('select'); // the tools that mark hexes are for now and then
    }
    const section = TOOL_TAB_SECTIONS.find((s) => s === id);
    if (section && this.dock.shown() === section) {
      this.takeSectionTool(section);
    }
  }

  /** Takes up the tool used last in a section, in this browser; its first drawing tool when none was, or that one is not the viewer's. */
  private takeSectionTool(section: ToolTabSection): void {
    const tools = this.sectionButtons(section).map((b) => b.tool);
    const last = this.sectionTools()[section];
    this.tool.set(tools.includes(last) ? last : DEFAULT_SECTION_TOOLS[section]);
  }

  /** Shows the Clocks section, the clock picked on the board (null: none) brought into view and marked. */
  showClock(id: string | null): void {
    this.clockFocus.set(id);
    this.dock.show('Clocks');
  }

  /** Shows the Paint section of a travel map, its brush in hand. */
  showPaint(): void {
    this.dock.show('Paint');
    this.tool.set('land');
  }

  /** Shows the Travel section of a travel map, the hand that picks hexes taken up. */
  showTravel(): void {
    this.dock.show('Travel');
    this.tool.set('select');
  }

  /** Shows the Floors section, with the tool used last there (the shortcut for floors asks for it). */
  showFloors(): void {
    this.showSection('Floors');
  }

  /**
   * Shows the Sheet section, the one home of the character sheets (the side panel's Sheet button asks for it); nothing
   * while the campaign has no sheets.
   */
  showSheet(): void {
    if (!this.dock.sections().includes('Sheet')) {
      return;
    }
    this.dock.show('Sheet');
  }

  protected readonly floorButtons = FLOOR_BUTTONS;

  protected readonly wallButtons = computed<readonly ToolButton[]>(() => {
    const buttons = [WALL_SELECT, ...WALL_BUTTONS, WALL_ERASER, WALL_PART_ERASER];
    return isHexes(this.gridShape()) ? buttons.map(onHexes) : buttons;
  });

  protected readonly noteButton = NOTE_BUTTON;
  /** Touch screens get hints of fingers rather than the mouse and keys. */
  protected readonly touchScreen = isTouchScreen();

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
      // The tool taken last in its section, whichever it is (an eraser, Select walls, Edit floors too), kept.
      untracked(() => {
        const section = TOOL_TAB_SECTIONS.find((s) =>
          this.sectionButtons(s).some((b) => b.tool === tool),
        );
        if (section && this.sectionTools()[section] !== tool) {
          this.sectionTools.update((kept) => ({ ...kept, [section]: tool }));
          rememberSectionTools(this.sectionTools());
        }
      });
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

  /**
   * A wall color picked: for the walls selected with the wall select tool, if any; else it means building, and unless
   * a wall tool is in hand the last one used is taken.
   */
  protected pickWallColor(color: string): void {
    if (this.styling()) {
      this.wallsStyled.emit({ color });
    } else {
      this.pickWallTool();
    }
  }

  /**
   * Picking a thickness: for the walls selected, if any (and for those to come); else, as a color, it means drawing
   * walls: unless a wall tool is in hand, take the last one used.
   */
  protected pickWallThickness(thickness: WallThickness): void {
    this.wallThickness.set(thickness);
    if (this.styling()) {
      this.wallsStyled.emit({ thickness });
    } else {
      this.pickWallTool();
    }
  }

  /** Picking how walls end, as picking a thickness. */
  protected pickWallCap(cap: WallCap): void {
    this.wallCap.set(cap);
    if (this.styling()) {
      this.wallsStyled.emit({ cap });
    } else {
      this.pickWallTool();
    }
  }

  /** Picking a texture means laying a floor: unless a tool that does is in hand, take the last one used. */
  protected pickFloorTool(): void {
    if (!FLOOR_DRAW_TOOLS.includes(this.tool())) {
      this.tool.set(this.lastFloorTool);
    }
  }

  /**
   * An arrow key while a draw, wall or floor tool is in hand: takes the neighboring tool of its grid, as laid out in the
   * toolbar (the clear buttons are skipped), or with Shift the neighboring swatch of its palette (floors have none). False when no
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
    const building = this.isGm() && this.wallButtons().some((b) => b.tool === tool);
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
          ? this.wallButtons()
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

/** Choices shown as icons, each saying on hover what it is called, as it is spoken. */
function namedOnHover<T>(
  options: readonly Omit<SegmentOption<T>, 'title'>[],
): readonly SegmentOption<T>[] {
  return options.map((option) => ({ ...option, title: option.label }));
}

/** The value all of {@code values} share, or null when they differ (or there are none). */
function shared<T>(values: readonly T[]): T | null {
  return values.length && values.every((v) => v === values[0]) ? values[0] : null;
}
