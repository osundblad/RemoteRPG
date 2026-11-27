import { Component, computed, inject, input, model, output } from '@angular/core';
import { TokenSnap } from '../core/models';
import { BoardActions } from '../pages/board/board-actions';
import { Icon } from '../ui/icon';
import { Tool } from './pixi-board';
import { SNAP_BUTTONS, SNAP_HINTS } from './tool-buttons';

/** Whether this is a touch screen (a tablet or phone), where the hints speak of fingers rather than the mouse and keys. */
export function isTouchScreen(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
}

/**
 * The Play section's buttons: Move and Fit view, and for the GM where tokens may be put down and Update FoW (while
 * the fog does not follow the PCs by itself). The toolbar shows them in the Play section, or pinned above the section
 * shown.
 */
@Component({
  selector: 'app-play-tools',
  imports: [Icon],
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

    /* The snap buttons: a row of equal buttons, four to a line. */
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
  `,
})
export class PlayTools {
  readonly tool = model.required<Tool>();
  readonly isGm = input(false);
  readonly fogEnabled = input(false);
  /** The fog follows the PCs by itself, so there is nothing to recalculate by hand. */
  readonly autoRecalculateFog = input(false);
  /** Where the GM lets tokens be put down; the GM sets it with the buttons under Move. */
  readonly tokenSnap = input<TokenSnap>('FREE');
  /** Whether pressing and holding on the board pings, as the user chose on the settings page. */
  readonly pingOnHold = input(true);
  readonly fitView = output<void>();
  readonly recalculateFog = output<void>();
  private readonly actions = inject(BoardActions);
  private readonly touchScreen = isTouchScreen();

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
}
