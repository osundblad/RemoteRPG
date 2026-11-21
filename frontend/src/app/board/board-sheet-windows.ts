import { Component, computed, inject, input } from '@angular/core';
import { Campaign } from '../core/board-state';
import { Token } from '../core/models';
import { BoardActions } from '../pages/board/board-actions';
import { SheetWindow } from './sheet-window';

/**
 * The sheet windows open on the map shown, the last one used on top. Which are open is kept by {@link BoardActions},
 * where the sheet panel's window button opens one; a window whose PC/NPC is not on the map shown is not drawn.
 */
@Component({
  selector: 'app-board-sheet-windows',
  imports: [SheetWindow],
  template: `
    @if (campaign(); as c) {
      @for (token of open(); track token.id; let i = $index) {
        <app-sheet-window
          [token]="token"
          [campaign]="c"
          [startX]="120 + i * 28"
          [startY]="80 + i * 28"
          [zIndex]="60 + i"
          (focused)="actions.openSheetWindow(token.id)"
          (closed)="actions.closeSheetWindow(token.id)"
        />
      }
    }
  `,
})
export class BoardSheetWindows {
  protected readonly actions = inject(BoardActions);

  /** The PCs and NPCs of the map shown. */
  readonly tokens = input.required<readonly Token[]>();
  /** What the sheets are shown with; null without a board. */
  readonly campaign = input<Campaign | null>(null);

  /** The open windows' tokens, back to front. */
  protected readonly open = computed(() => {
    const tokens = this.tokens();
    return this.actions
      .sheetWindows()
      .map((id) => tokens.find((t) => t.id === id))
      .filter((t): t is Token => !!t);
  });
}
