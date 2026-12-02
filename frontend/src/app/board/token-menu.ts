import {
  afterNextRender,
  Component,
  computed,
  ElementRef,
  input,
  output,
  viewChild,
} from '@angular/core';
import { placeInViewport } from '../ui/viewport';
import { closeFromBackdrop, suppressContextMenu } from './backdrop';

/** What the GM picked in an NPC's menu: showing it to the players, or hiding it from them. */
export type TokenMenuChoice = 'reveal';

const WIDTH = 190;
const HEIGHT = 44;

/**
 * The GM's menu for an NPC right-clicked on the board: show it to the players, or hide it from them, as the eye on its
 * row in the PC/NPC list does. Escape or a press elsewhere closes it.
 */
@Component({
  selector: 'app-token-menu',
  host: { '(contextmenu)': 'suppressContextMenu($event)' },
  template: `
    <div
      class="menu-backdrop"
      (pointerdown)="backdropPressed($event)"
      (wheel)="closed.emit()"
    ></div>
    <!-- eslint-disable-next-line @angular-eslint/template/interactive-supports-focus -- the keys come from its items, which take the focus -->
    <div
      class="menu floating"
      role="menu"
      [attr.aria-label]="tokenLabel() || 'NPC'"
      [style.left.px]="position().left"
      [style.top.px]="position().top"
      (keydown)="onKey($event)"
    >
      <button #item type="button" role="menuitem" (click)="choose('reveal')">
        {{ revealed() ? 'Hide from players' : 'Show to players' }}
      </button>
    </div>
  `,
  styles: `
    .menu {
      position: fixed;
      z-index: calc(var(--z-menu) + 1);
      display: flex;
      flex-direction: column;
      min-width: ${WIDTH}px;
      padding: var(--space-xs);
      background: var(--overlay);
    }
    button {
      text-align: left;
      background: transparent;
      border: none;
      border-radius: var(--radius);
      padding: var(--space-xs) var(--space-sm);
    }
    button:hover,
    button:focus-visible {
      background: color-mix(in srgb, var(--accent) 35%, var(--overlay));
    }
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

  protected readonly suppressContextMenu = suppressContextMenu;
  private readonly item = viewChild.required<ElementRef<HTMLButtonElement>>('item');

  /** Opens down and right of the pointer, moved back into the window near its edges. */
  protected readonly position = computed(() =>
    placeInViewport({ width: WIDTH, height: HEIGHT }, { left: this.x(), top: this.y() }, 0),
  );

  constructor() {
    afterNextRender(() => this.item().nativeElement.focus());
  }

  protected backdropPressed(event: PointerEvent): void {
    closeFromBackdrop(event, () => this.closed.emit());
  }

  protected choose(choice: TokenMenuChoice): void {
    this.chosen.emit(choice);
    this.closed.emit();
  }

  protected onKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.closed.emit();
    }
  }
}
