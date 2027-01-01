import { Component, computed, inject, input, model, output } from '@angular/core';
import { GridShape, TokenSnap } from '../core/models';
import { keyLabel, MoveDistances, SettingsService } from '../core/settings.service';
import { Icon } from '../ui/icon';
import { SegmentedControl, SegmentOption } from '../ui/segmented-control';
import { Tool } from './pixi-board';
import { isTouchScreen } from './touch-screen';
import {
  HEX_SNAP_HINTS,
  HEX_TEMPLATE_BUTTONS,
  MOVE_WALLS_STOP_DISPLAY,
  SNAP_HINTS,
  TEMPLATE_BUTTONS,
} from './tool-buttons';
import { isHexes } from '../core/hexes';

/** The user's choices of which dragged PCs and NPCs show how far they went, as the Play section's setting says them. */
export const MOVE_DISTANCE_CHOICES: readonly SegmentOption<MoveDistances>[] = [
  {
    value: 'NONE',
    label: 'Off',
    text: 'Off',
    title: 'Off: dragged PCs and NPCs show no distance. Only on your screen.',
  },
  {
    value: 'OWN',
    label: 'Mine',
    text: 'Mine',
    title:
      'Mine: your own drags show a dot where they started and how far they went. Only on your screen.',
  },
  {
    value: 'ALL',
    label: 'All',
    text: 'All',
    title: "All: every drag you see shows how far it went, the others' too. Only on your screen.",
  },
];

/**
 * The Play section: its tools in one row of four equal buttons, Move (on a map with walls the GM has two of it, one
 * whose drags go through walls and one whose drags walls stop), the ruler, Fit view and, for the GM, Update FoW (while
 * the fog does not follow the PCs by itself); a second row of the four area templates, each the ruler's drag in
 * a shape; under them a setting, the user's own, of which dragged PCs and NPCs show how far they went (Move
 * distances). Where tokens land is the map's, set in the Map panel's Grid group. The
 * toolbar shows them in the Play section, or pinned above the section shown.
 */
/** How an area template's size goes, in its button's title. */
const AREA_SIZES =
  'Sizes are whole squares, as far as the pointer is; hold Alt for any size. Shift keeps a cone or line area to eight directions.';
/** Where a line of fire's ends go, in its button's title. */
const LINE_OF_FIRE_ENDS =
  'Its ends go to the middle of a token or a square; hold Alt to place them freely.';
/** How an area's size goes on a hex map, in the buttons' titles. */
const HEX_AREA_SIZES =
  'Sizes are whole hexes, as far as the pointer is; hold Alt for any size. Shift keeps a cone or line area to eight directions.';
/** Where a line of fire's ends go on a hex map, in its button's title. */
const HEX_LINE_OF_FIRE_ENDS =
  'Its ends go to the middle of a token or a hex; hold Alt to place them freely.';

@Component({
  selector: 'app-play-tools',
  imports: [Icon, SegmentedControl],
  template: `
    <div class="tools play-row" [class.five]="choosesWalls()">
      <button
        type="button"
        aria-label="Move"
        [class.active]="moves() && !wallsStop()"
        [attr.aria-pressed]="moves() && !wallsStop()"
        (click)="move(false)"
        [title]="moveTitle()"
      >
        <app-icon name="pointer" />
      </button>
      @if (choosesWalls()) {
        <button
          type="button"
          [attr.aria-label]="wallsStopLabel"
          [class.active]="moves() && wallsStop()"
          [attr.aria-pressed]="moves() && wallsStop()"
          (click)="move(true)"
          [title]="moveWallsStopTitle()"
        >
          <app-icon name="pointer-wall" />
        </button>
      }
      <button
        type="button"
        aria-label="Ruler"
        [class.active]="tool() === 'ruler'"
        [attr.aria-pressed]="tool() === 'ruler'"
        (click)="tool.set('ruler')"
        [title]="rulerTitle()"
      >
        <app-icon name="ruler" />
      </button>
      <button
        type="button"
        aria-label="Fit view"
        (click)="fitView.emit()"
        title="Fit the whole board in the window"
      >
        <app-icon name="fit-view" />
      </button>
      @if (isGm() && fogEnabled() && !autoRecalculateFog()) {
        <button
          type="button"
          aria-label="Update FoW"
          (click)="recalculateFog.emit()"
          title="Recalculate the field of vision and explored areas from where the PCs stand now"
        >
          <app-icon name="update-fog" />
        </button>
      }
    </div>
    @if (journeyMap(); as name) {
      <button
        type="button"
        class="small"
        [title]="'Move everybody back to ' + name + ', where the party is'"
        (click)="backToJourney.emit()"
      >
        Back to the journey
      </button>
      @if (mayAddFromParties()) {
        <button
          type="button"
          class="small"
          title="Add those of the parties who are not on this map"
          (click)="addFromParties.emit()"
        >
          Add from the parties...
        </button>
      }
    }
    <div class="tools templates">
      @for (button of templateButtons(); track button.tool) {
        <button
          type="button"
          [attr.aria-label]="button.label"
          [class.active]="tool() === button.tool"
          [attr.aria-pressed]="tool() === button.tool"
          (click)="tool.set(button.tool)"
          [title]="button.title"
        >
          <app-icon [name]="button.icon" />
        </button>
      }
    </div>
    <div class="field move-distances">
      <span>Move distances</span>
      <app-segmented-control
        label="Move distances"
        fitWords
        [options]="moveDistanceChoices"
        [value]="settings.moveDistances()"
        (picked)="settings.setMoveDistances($event)"
      />
    </div>
  `,
  styles: `
    /* The rows lie in the section's column as if they were its own. */
    :host {
      display: contents;
    }

    /*
     * Four equal buttons, as the other sections' tool rows: they fit however narrow the panel is, and Move, the ruler and
     * Fit view stay put when Update FoW comes and goes. On a map with walls the GM has five.
     */
    .tools {
      display: flex;
      gap: var(--space-xs);
    }

    .tools button {
      flex: 0 0 calc((100% - 3 * var(--space-xs)) / 4);
      min-width: 0;
      padding-inline: 0;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    /* The templates, five of them: five equal buttons, a little narrower than the other rows'. */
    .five button,
    .templates button {
      flex-basis: calc((100% - 4 * var(--space-xs)) / 5);
    }
  `,
})
export class PlayTools {
  readonly tool = model.required<Tool>();
  readonly isGm = input(false);
  readonly fogEnabled = input(false);
  /** The fog follows the PCs by itself, so there is nothing to recalculate by hand. */
  readonly autoRecalculateFog = input(false);
  /** Whether the shown map has walls: the GM then has a second Move, whose drags they stop. */
  readonly hasWalls = input(false);
  /** Where tokens land on the shown map, for Move's title; the GM sets it in the Map panel's Grid group. */
  readonly tokenSnap = input<TokenSnap>('FREE');
  /** Whether the shown map's grid is squares or hexes: hexes have no Square template, and their own words. */
  readonly gridShape = input<GridShape>('SQUARES');
  /** Whether pressing and holding on the board pings, as the user chose on the settings page. */
  readonly pingOnHold = input(true);
  /** GM: the name of the travel map the party left for the map shown; null for none. */
  readonly journeyMap = input<string | null>(null);
  /** GM: everyone is to go back to it. */
  readonly backToJourney = output<void>();
  /** GM: whether somebody of the parties there is not on the map shown and can be added. */
  readonly mayAddFromParties = input(false);
  readonly addFromParties = output<void>();
  readonly fitView = output<void>();
  readonly recalculateFog = output<void>();
  protected readonly settings = inject(SettingsService);
  private readonly touchScreen = isTouchScreen();

  protected readonly wallsStopLabel = MOVE_WALLS_STOP_DISPLAY.label;
  /** Whether there are two Moves to choose from. Both are the one tool; which was pressed last is kept as a setting. */
  protected readonly choosesWalls = computed(() => this.isGm() && this.hasWalls());
  protected readonly moves = computed(() => this.tool() === 'select');
  protected readonly wallsStop = computed(
    () => this.choosesWalls() && this.settings.wallsStopMyDrags(),
  );

  /** Takes Move; of two, the one pressed, which its key and the other sections then come back to. */
  protected move(wallsStop: boolean): void {
    if (this.choosesWalls()) {
      this.settings.setWallsStopMyDrags(wallsStop);
    }
    this.tool.set('select');
  }

  protected readonly moveDistanceChoices = MOVE_DISTANCE_CHOICES;
  /**
   * The templates' buttons, each titled with its own words, how an area's size goes (not a line of fire's, which ends
   * where it is aimed), and what they all share.
   */
  protected readonly templateButtons = computed(() => {
    const shared = [
      'The PCs and NPCs caught are marked and counted.',
      'It stays until you place another, press × on it, press Escape with a shape in hand, or the turn passes in a fight.',
      this.isGm()
        ? 'Players do not see your templates: press the eye on one to show it to them. You can take away anybody’s with its ×.'
        : '',
    ];
    const hexes = isHexes(this.gridShape());
    return (hexes ? HEX_TEMPLATE_BUTTONS : TEMPLATE_BUTTONS).map((button) => ({
      ...button,
      title: [
        `${button.title}.`,
        button.tool === 'line-of-fire'
          ? hexes
            ? HEX_LINE_OF_FIRE_ENDS
            : LINE_OF_FIRE_ENDS
          : hexes
            ? HEX_AREA_SIZES
            : AREA_SIZES,
        ...shared,
      ]
        .filter(Boolean)
        .join(' '),
    }));
  });

  /** What the ruler does, with the key that takes it (and, held, measures in any tool). */
  protected readonly rulerTitle = computed(() => {
    const key = this.settings.shortcuts().ruler;
    return [
      `Ruler${key ? ` (${keyLabel(key)})` : ''}: drag to measure. ${
        isHexes(this.gridShape())
          ? "The ends go to the middle of a hex, or of a token's hex;"
          : "The ends go to the middle of a square, or of a token's square;"
      }`,
      'hold Alt to measure freely.',
      'Move distances, below, shows how far dragged PCs and NPCs go.',
      key ? `Hold ${keyLabel(key)} and drag to measure with any tool.` : '',
      'Escape takes the measure away.',
      this.isGm()
        ? 'Players do not see your measures: press the eye on one to show it to them.'
        : '',
    ]
      .filter(Boolean)
      .join(' ');
  });

  /**
   * What Move does and how the board is moved about: the Play hint's few words, said again here as pinned Play leaves
   * the hint out.
   */
  private readonly moveHelp = computed(() => {
    const waypointKey = this.settings.shortcuts().endWall;
    return [
      `Move tokens. ${(isHexes(this.gridShape()) ? HEX_SNAP_HINTS : SNAP_HINTS)[this.tokenSnap()]}${this.isGm() ? ' Map › Grid sets where tokens land on this map.' : ''}`,
      !this.touchScreen && waypointKey
        ? `While dragging a token: ${keyLabel(waypointKey)} sets a waypoint, Backspace takes it back, Esc cancels.`
        : '',
      `${this.pingOnHold() ? 'Hold or Alt+click' : 'Alt+click'} to ping${
        this.isGm() ? '; add Shift to pull everyone there' : ''
      }.`,
      this.touchScreen
        ? 'Pinch with two fingers to zoom, and drag the background to pan.'
        : 'Scroll to zoom; drag the background (or use the right mouse button) to pan. Ctrl+Z (Cmd+Z on a Mac) undoes what you did last, Ctrl+Shift+Z redoes it.',
    ]
      .filter(Boolean)
      .join(' ');
  });

  /** What Move does, and of two what walls do to its drags first. */
  protected readonly moveTitle = computed(() =>
    this.choosesWalls()
      ? [
          'Move, through walls: PCs and NPCs you drag pass walls and closed doors.',
          this.touchScreen ? '' : 'Hold Shift while dragging to have walls stop them.',
          'Only for you, in this browser.',
          this.moveHelp(),
        ]
          .filter(Boolean)
          .join(' ')
      : this.moveHelp(),
  );
  protected readonly moveWallsStopTitle = computed(() =>
    [
      'Move, walls stop: PCs and NPCs you drag go round walls and stop at closed doors.',
      'A PC goes round the walls the players have seen, and stops at any other.',
      this.touchScreen ? '' : 'Hold Shift while dragging to go through.',
      'Only for you, in this browser.',
      this.moveHelp(),
    ]
      .filter(Boolean)
      .join(' '),
  );
}
