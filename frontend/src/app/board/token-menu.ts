import { Component, input, output } from '@angular/core';
import { ContextMenu } from './context-menu';

/**
 * What the GM picked in an NPC's menu: showing it to the players or hiding it from them, or saving it to the creature
 * library.
 */
export type TokenMenuChoice = 'reveal' | 'library';

/**
 * The GM's menu for an NPC right-clicked on the board: show it to the players, or hide it from them, as the eye on its
 * row in the PC/NPC list does; or save it to the creature library, as the sheet's Save to library does. Escape or a
 * press elsewhere closes it.
 */
@Component({
  selector: 'app-token-menu',
  imports: [ContextMenu],
  template: `
    <app-context-menu
      [label]="tokenLabel() || 'NPC'"
      [x]="x()"
      [y]="y()"
      [height]="84"
      (closed)="closed.emit()"
    >
      <button type="button" role="menuitem" (click)="choose('reveal')">
        {{ revealed() ? 'Hide from players' : 'Show to players' }}
      </button>
      <button
        type="button"
        role="menuitem"
        title="Keep its sheet and look among the campaign's creatures (Campaign › Creatures), at full health"
        (click)="choose('library')"
      >
        Save to campaign
      </button>
    </app-context-menu>
  `,
})
export class TokenMenu {
  readonly tokenLabel = input('');
  /** Whether the players see the NPC, so the menu offers to hide it. */
  readonly revealed = input(false);
  /** Where the pointer was, in viewport pixels. */
  readonly x = input.required<number>();
  readonly y = input.required<number>();
  readonly chosen = output<TokenMenuChoice>();
  readonly closed = output<void>();

  protected choose(choice: TokenMenuChoice): void {
    this.chosen.emit(choice);
    this.closed.emit();
  }
}
