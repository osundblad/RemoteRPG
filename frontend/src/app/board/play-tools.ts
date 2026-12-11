import { Component, computed, inject, input, model, output } from '@angular/core';
import { TokenSnap } from '../core/models';
import { keyLabel, MoveDistances, SettingsService } from '../core/settings.service';
import { Icon } from '../ui/icon';
import { IconName } from '../ui/icons';
import { Menu, MenuItem } from '../ui/menu';
import { Tool } from './pixi-board';
import { SNAP_HINTS } from './tool-buttons';

/**
 * The user's choices of which dragged PCs/NPCs show how far they went, as the Play section's button and its menu say
 * them: the button's icon, the choice's name for the button's accessible name, its tooltip, and the menu's words.
 */
const MOVE_DISTANCE_CHOICES: readonly {
  value: MoveDistances;
  icon: IconName;
  name: string;
  title: string;
  text: string;
}[] = [
  {
    value: 'NONE',
    icon: 'move-distance-off',
    name: 'None',
    title:
      "Move distances: none. Click to show how far dragged PCs and NPCs go, yours or everybody's.",
    text: 'None',
  },
  {
    value: 'OWN',
    icon: 'move-distance',
    name: 'Own',
    title: 'Move distances: only your own drags. Click to change.',
    text: 'Own: my drags',
  },
  {
    value: 'ALL',
    icon: 'move-distance-all',
    name: 'All',
    title: 'Move distances: every drag you see. Click to change.',
    text: 'All: every drag I see',
  },
];

/** Whether this is a touch screen (a tablet or phone), where the hints speak of fingers rather than the mouse and keys. */
export function isTouchScreen(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
}

/**
 * The Play section's buttons: Move on a line of its own, then the ruler, which move distances show (the user's own
 * choice, in a menu) and Fit view, and for the GM Update FoW (while the fog does not follow the PCs by itself). Where
 * tokens land is the map's, set in the Map panel's Grid group. The toolbar shows them in the Play section, or pinned
 * above the section shown.
 */
@Component({
  selector: 'app-play-tools',
  imports: [Icon, Menu, MenuItem],
  template: `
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
        aria-label="Ruler"
        [class.active]="tool() === 'ruler'"
        [attr.aria-pressed]="tool() === 'ruler'"
        (click)="tool.set('ruler')"
        [title]="rulerTitle()"
      >
        <app-icon name="ruler" />
      </button>
      <app-menu
        label="Move distances"
        align="start"
        iconOnly
        [icon]="moveDistancesShown().icon"
        [buttonLabel]="'Move distances: ' + moveDistancesShown().name"
        [title]="moveDistancesShown().title"
      >
        @for (choice of moveDistanceChoices; track choice.value) {
          <button
            appMenuItem
            [menuChecked]="settings.moveDistances() === choice.value"
            (click)="settings.setMoveDistances(choice.value)"
          >
            {{ choice.text }}
          </button>
        }
        <p class="menu-note">Only on your screen.</p>
      </app-menu>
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
  `,
  styles: `
    /* The rows lie in the section's column as if they were its own. */
    :host {
      display: contents;
    }

    .tools {
      display: flex;
      gap: var(--space-sm);
    }

    /* Move on a line of its own, the three icons sharing the one under it, so that they fit however narrow the
       panel is. */
    .view-tools {
      flex-wrap: wrap;
    }

    .view-tools .grow {
      flex: 1 0 100%;
    }

    .fow-tools button {
      flex: 1;
      min-width: 0;
    }

    .view-tools .icon,
    .view-tools app-menu {
      flex: 1 1 0;
      min-width: 0;
      padding-inline: 0;
    }

    .icon {
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: center;
    }
  `,
})
export class PlayTools {
  readonly tool = model.required<Tool>();
  readonly isGm = input(false);
  readonly fogEnabled = input(false);
  /** The fog follows the PCs by itself, so there is nothing to recalculate by hand. */
  readonly autoRecalculateFog = input(false);
  /** Where tokens land on the shown map, for Move's title; the GM sets it in the Map panel's Grid group. */
  readonly tokenSnap = input<TokenSnap>('FREE');
  /** Whether pressing and holding on the board pings, as the user chose on the settings page. */
  readonly pingOnHold = input(true);
  readonly fitView = output<void>();
  readonly recalculateFog = output<void>();
  protected readonly settings = inject(SettingsService);
  private readonly touchScreen = isTouchScreen();

  protected readonly moveDistanceChoices = MOVE_DISTANCE_CHOICES;
  /** The move distances shown, as the button says it: its icon, the choice's name and the tooltip. */
  protected readonly moveDistancesShown = computed(() =>
    MOVE_DISTANCE_CHOICES.find((c) => c.value === this.settings.moveDistances())!,
  );

  /** What the ruler does, with the key that takes it (and, held, measures in any tool). */
  protected readonly rulerTitle = computed(() => {
    const key = this.settings.shortcuts().ruler;
    return [
      `Ruler${key ? ` (${keyLabel(key)})` : ''}: drag to measure. The ends go to the middle of a square, or of a token's square;`,
      'hold Alt to measure freely.',
      'The next button shows how far dragged PCs and NPCs go.',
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
  protected readonly moveTitle = computed(() =>
    [
      `Move tokens. ${SNAP_HINTS[this.tokenSnap()]}${this.isGm() ? ' Map › Grid sets where tokens land on this map.' : ''}`,
      `${this.pingOnHold() ? 'Hold or Alt+click' : 'Alt+click'} to ping${
        this.isGm() ? '; add Shift to pull everyone there' : ''
      }.`,
      this.touchScreen
        ? 'Pinch with two fingers to zoom, and drag the background to pan.'
        : 'Scroll to zoom; drag the background (or use the right mouse button) to pan. Ctrl+Z (Cmd+Z on a Mac) undoes what you did last.',
    ].join(' '),
  );
}
