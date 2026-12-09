import {
  afterNextRender,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
  ViewEncapsulation,
} from '@angular/core';
import { menuItemFor } from '../ui/menu-keys';
import { placeInViewport } from '../ui/viewport';
import { closeFromBackdrop, suppressContextMenu } from './backdrop';

/** How wide the board's right-click menus are. */
const WIDTH = 190;

/**
 * A menu that opens where something on the board was right-clicked (an object's, an NPC's): its items are the
 * {@code <button role="menuitem">} given to it, the first one that can be pressed in focus. Up and Down go round them,
 * Home and End to the first and the last; Escape, a press elsewhere or the wheel closes it.
 *
 * Usage: {@code <app-context-menu label="Object" [x]="x()" [y]="y()" [height]="171" (closed)="closed.emit()">
 * <button type="button" role="menuitem" (click)="…">Duplicate</button> </app-context-menu>}.
 */
@Component({
  selector: 'app-context-menu',
  // The items are the menu's user's elements, projected into it: its styles must reach them.
  encapsulation: ViewEncapsulation.None,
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
      [attr.aria-label]="label()"
      [style.left.px]="position().left"
      [style.top.px]="position().top"
      (keydown)="onKey($event)"
    >
      <ng-content />
    </div>
  `,
  styles: `
    app-context-menu .menu {
      position: fixed;
      z-index: calc(var(--z-menu) + 1);
      display: flex;
      flex-direction: column;
      min-width: ${WIDTH}px;
      padding: var(--space-xs);
      background: var(--overlay);
    }
    app-context-menu [role='menuitem'] {
      text-align: left;
      background: transparent;
      border: none;
      border-radius: var(--radius);
      padding: var(--space-xs) var(--space-sm);
    }
    app-context-menu [role='menuitem']:hover:not(:disabled),
    app-context-menu [role='menuitem']:focus-visible {
      background: color-mix(in srgb, var(--accent) 35%, var(--overlay));
    }
    app-context-menu [role='menuitem']:disabled {
      color: var(--muted);
    }
  `,
})
export class ContextMenu {
  /** The menu's name for screen readers: what it is the menu of. */
  readonly label = input.required<string>();
  /** Where the pointer was, in viewport pixels. */
  readonly x = input.required<number>();
  readonly y = input.required<number>();
  /** How tall the menu is with its items, to keep it inside the window. */
  readonly height = input.required<number>();
  readonly closed = output<void>();

  protected readonly suppressContextMenu = suppressContextMenu;
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;

  /** Opens down and right of the pointer, moved back into the window near its edges. */
  protected readonly position = computed(() =>
    placeInViewport({ width: WIDTH, height: this.height() }, { left: this.x(), top: this.y() }, 0),
  );

  constructor() {
    afterNextRender(() => this.enabledItems()[0]?.focus());
  }

  protected backdropPressed(event: PointerEvent): void {
    closeFromBackdrop(event, () => this.closed.emit());
  }

  protected onKey(event: KeyboardEvent): void {
    const to = menuItemFor(event.key, this.enabledItems());
    if (to) {
      event.preventDefault();
      to.focus();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      this.closed.emit();
    }
  }

  private enabledItems(): HTMLButtonElement[] {
    return [...this.host.querySelectorAll<HTMLButtonElement>('[role=menuitem]:not(:disabled)')];
  }
}
