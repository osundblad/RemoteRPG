import {
  afterNextRender,
  Component,
  computed,
  ElementRef,
  input,
  output,
  viewChildren,
} from '@angular/core';
import { placeInViewport } from '../ui/viewport';
import { closeFromBackdrop, suppressContextMenu } from './backdrop';

/** Where an object goes in the stack: drawn over every other object, or under all of them. */
export type StackPlace = 'front' | 'back';

/** What the GM picked: a place in the stack, a copy of the object, showing or hiding it, or locking or unlocking it. */
export type ObjectMenuChoice = StackPlace | 'duplicate' | 'reveal' | 'lock';

/**
 * The map's objects, top first (as the GM's object list and {@code object/reorder} take them), with those in
 * {@code ids} moved to the top ("front") or the bottom ("back"), keeping their own order. {@code bottomFirst} is the
 * order the map keeps them in.
 */
export function restacked(
  bottomFirst: readonly string[],
  ids: ReadonlySet<string>,
  place: StackPlace,
): string[] {
  const topFirst = [...bottomFirst].reverse();
  const moved = topFirst.filter((id) => ids.has(id));
  const others = topFirst.filter((id) => !ids.has(id));
  return place === 'front' ? [...moved, ...others] : [...others, ...moved];
}

/** Whether the objects in {@code ids} are already all drawn over the others, or all under them. */
export function stackEnds(
  bottomFirst: readonly string[],
  ids: ReadonlySet<string>,
): { atFront: boolean; atBack: boolean } {
  const present = bottomFirst.filter((id) => ids.has(id)).length;
  return {
    atFront: present > 0 && bottomFirst.slice(-present).every((id) => ids.has(id)),
    atBack: present > 0 && bottomFirst.slice(0, present).every((id) => ids.has(id)),
  };
}

const WIDTH = 190;
const HEIGHT = 171;

/**
 * The GM's menu for an object right-clicked on the board or in the object list, or for the objects selected with it:
 * bring them to the front or send them to the back, as moving them to the top or the bottom of the object list does,
 * duplicate them, show them to the players (or hide them), or lock them in place (or unlock them). Its items say how
 * many it acts on, when more than one. Escape or a press elsewhere closes it.
 */
@Component({
  selector: 'app-object-menu',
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
      [attr.aria-label]="objectLabel() || 'Object'"
      [style.left.px]="position().left"
      [style.top.px]="position().top"
      (keydown)="onKey($event)"
    >
      <button #item type="button" role="menuitem" [disabled]="atFront()" (click)="choose('front')">
        Bring {{ many() }}to front
      </button>
      <button #item type="button" role="menuitem" [disabled]="atBack()" (click)="choose('back')">
        Send {{ many() }}to back
      </button>
      <button #item type="button" role="menuitem" (click)="choose('duplicate')">
        Duplicate{{ count() > 1 ? ' ' + count() : '' }}
      </button>
      <button #item type="button" role="menuitem" (click)="choose('reveal')">
        {{ revealed() ? 'Hide ' + many() + 'from players' : 'Show ' + many() + 'to players' }}
      </button>
      <button #item type="button" role="menuitem" (click)="choose('lock')">
        {{
          locked() ? 'Unlock' + (count() > 1 ? ' ' + count() : '') : 'Lock ' + many() + 'in place'
        }}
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
    button:hover:not(:disabled),
    button:focus-visible {
      background: color-mix(in srgb, var(--accent) 35%, var(--overlay));
    }
    button:disabled {
      color: var(--muted);
    }
  `,
})
export class ObjectMenu {
  readonly objectLabel = input('');
  /** Whether the object is already drawn over all others, or under all of them. */
  readonly atFront = input(false);
  readonly atBack = input(false);
  /** Whether the players see the object, so the menu offers to hide it (and the others with it). */
  readonly revealed = input(false);
  /** Whether the object is locked in place, so the menu offers to unlock it (and the others with it). */
  readonly locked = input(false);
  /** How many objects the menu acts on: the one right-clicked and the others selected with it. */
  readonly count = input(1);
  /** The count before a verb's object ("Bring 3 to front"), or nothing for one. */
  protected readonly many = computed(() => (this.count() > 1 ? `${this.count()} ` : ''));
  /** Where the pointer was, in viewport pixels. */
  readonly x = input.required<number>();
  readonly y = input.required<number>();
  readonly chosen = output<ObjectMenuChoice>();
  readonly closed = output<void>();

  protected readonly suppressContextMenu = suppressContextMenu;
  private readonly items = viewChildren<ElementRef<HTMLButtonElement>>('item');

  /** Opens down and right of the pointer, moved back into the window near its edges. */
  protected readonly position = computed(() =>
    placeInViewport({ width: WIDTH, height: HEIGHT }, { left: this.x(), top: this.y() }, 0),
  );

  constructor() {
    afterNextRender(() => this.enabledItems()[0]?.focus());
  }

  protected backdropPressed(event: PointerEvent): void {
    closeFromBackdrop(event, () => this.closed.emit());
  }

  protected choose(choice: ObjectMenuChoice): void {
    this.chosen.emit(choice);
    this.closed.emit();
  }

  protected onKey(event: KeyboardEvent): void {
    const items = this.enabledItems();
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'Escape') {
      event.preventDefault();
      this.closed.emit();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      items[(index + step + items.length) % items.length]?.focus();
    }
  }

  private enabledItems(): HTMLButtonElement[] {
    return this.items()
      .map((item) => item.nativeElement)
      .filter((item) => !item.disabled);
  }
}
