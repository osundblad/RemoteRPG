import { Component, computed, inject, input, model, output } from '@angular/core';
import { TokenSnap } from '../core/models';
import { keyLabel, SettingsService } from '../core/settings.service';
import { BoardActions } from '../pages/board/board-actions';
import { Icon } from '../ui/icon';
import { SegmentedControl } from '../ui/segmented-control';
import { Tool } from './pixi-board';
import { SNAP_CHOICES, SNAP_HINTS } from './tool-buttons';

/** Whether this is a touch screen (a tablet or phone), where the hints speak of fingers rather than the mouse and keys. */
export function isTouchScreen(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
}

/**
 * The Play section's buttons: Move, the ruler and Fit view, and for the GM where tokens land (Free, Half or Grid, a setting
 * rather than a tool, so joined segments) and Update FoW (while the fog does not follow the PCs by itself). The toolbar shows them in the Play section, or pinned above the section
 * shown.
 */
@Component({
  selector: 'app-play-tools',
  imports: [Icon, SegmentedControl],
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
      <app-segmented-control
        label="Token placement"
        [options]="snapChoices"
        [value]="tokenSnap()"
        (picked)="setTokenSnap($event)"
      />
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
  /** Where the GM lets tokens land; the GM sets it with the segments under Move. */
  readonly tokenSnap = input<TokenSnap>('FREE');
  /** Whether pressing and holding on the board pings, as the user chose on the settings page. */
  readonly pingOnHold = input(true);
  readonly fitView = output<void>();
  readonly recalculateFog = output<void>();
  private readonly actions = inject(BoardActions);
  private readonly settings = inject(SettingsService);
  private readonly touchScreen = isTouchScreen();

  /** What the ruler does, with the key that takes it (and, held, measures in any tool). */
  protected readonly rulerTitle = computed(() => {
    const key = this.settings.shortcuts().ruler;
    return [
      `Ruler${key ? ` (${keyLabel(key)})` : ''}: drag to measure. The ends go to the middle of a square, or of a token's square;`,
      'hold Alt to measure freely.',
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
      `Move tokens. ${SNAP_HINTS[this.tokenSnap()]}${
        this.isGm() ? ' Shift+Left and Shift+Right switch between Free, Half and Grid.' : ''
      }`,
      `${this.pingOnHold() ? 'Hold or Alt+click' : 'Alt+click'} to ping${
        this.isGm() ? '; add Shift to pull everyone there' : ''
      }.`,
      this.touchScreen
        ? 'Pinch with two fingers to zoom, and drag the background to pan.'
        : 'Scroll to zoom; drag the background (or use the right mouse button) to pan. Ctrl+Z (Cmd+Z on a Mac) undoes what you did last.',
    ].join(' '),
  );

  protected readonly snapChoices = SNAP_CHOICES;

  /** GM: sets where everybody's tokens land. */
  protected setTokenSnap(tokenSnap: TokenSnap): void {
    if (tokenSnap !== this.tokenSnap()) {
      this.actions.updateSettings({ tokenSnap });
    }
  }
}
