import {
  afterRenderEffect,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { sizeOf } from '../core/token-size';
import type { StairsOffer } from '../pages/board/board-stairs';
import type { ShownView } from './pixi/board-api';
import { tokenRadius } from './pixi/board-context';
import { Covered, UNCOVERED, visibleArea } from './pixi/view-maths';
import { StairsButtons } from './stairs-buttons';
import { besideToken, WayChoice, wayWord } from './stairs-ways';

/** About how large the buttons are before they are measured, in pixels. */
const FIRST_SIZE = { width: 106, height: 40 };

/**
 * The buttons beside a PC or NPC let go of on stairs, laid over the board: they follow it as the view moves, take no
 * focus and cover nothing else, so a press elsewhere on the board does what it always does, and takes them away. What
 * they offer is also said to screen readers.
 */
@Component({
  selector: 'app-stairs-popover',
  imports: [StairsButtons],
  template: `
    <span class="sr-only" aria-live="polite">{{ said() }}</span>
    @if (offer(); as offered) {
      @if (at(); as spot) {
        <div
          #box
          class="box"
          role="group"
          [attr.aria-label]="'Stairs under ' + offered.token.label"
          [style.left.px]="spot.x"
          [style.top.px]="spot.y"
        >
          <app-stairs-buttons [ways]="offered.ways" (taken)="taken.emit($event)" />
        </div>
      }
    }
  `,
  styles: `
    .box {
      position: absolute;
      z-index: var(--z-board-notice);
      padding: var(--space-2xs);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--panel);
      box-shadow: var(--shadow-popover);
    }
  `,
})
export class StairsPopover {
  readonly offer = input.required<StairsOffer | null>();
  /** How the board is shown now; null before it is drawn. */
  readonly view = input.required<ShownView | null>();
  /** How far the panels lie over the board. */
  readonly covered = input<Covered>(UNCOVERED);
  readonly taken = output<WayChoice>();
  /** The board was pressed elsewhere. */
  readonly closed = output<void>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly box = viewChild<ElementRef<HTMLElement>>('box');
  private readonly size = signal(FIRST_SIZE, {
    equal: (a, b) => a.width === b.width && a.height === b.height,
  });

  /** Where the buttons go; null while the PC or NPC is out of sight. */
  protected readonly at = computed(() => {
    const view = this.view();
    const token = this.offer()?.token;
    return view && token
      ? besideToken(
          { x: view.x + token.x * view.scale, y: view.y + token.y * view.scale },
          tokenRadius(sizeOf(token)) * view.scale,
          this.size(),
          visibleArea(view.width, view.height, this.covered()),
        )
      : null;
  });

  /** "Vasana stands on stairs: Go up, Go down." */
  protected readonly said = computed(() => {
    const offer = this.offer();
    const ways = (offer?.ways ?? []).filter((w) => w.works).map((w) => `Go ${wayWord(w.way)}`);
    return offer && ways.length ? `${offer.token.label} stands on stairs: ${ways.join(', ')}.` : '';
  });

  constructor() {
    // Before the board takes the press: Angular's own listeners only hear it on its way out again.
    const listen = { capture: true };
    document.addEventListener('pointerdown', this.pressed, listen);
    inject(DestroyRef).onDestroy(() =>
      document.removeEventListener('pointerdown', this.pressed, listen),
    );
    afterRenderEffect(() => {
      this.offer();
      this.at();
      const box = this.box()?.nativeElement;
      if (box?.offsetWidth) {
        this.size.set({ width: box.offsetWidth, height: box.offsetHeight });
      }
    });
  }

  /** A left press on the board beside the buttons takes them away, and goes on to the board. */
  private readonly pressed = (event: PointerEvent): void => {
    const target = event.target;
    if (
      this.offer() &&
      event.button === 0 &&
      target instanceof Element &&
      target.closest('app-board-canvas') &&
      !this.host.nativeElement.contains(target)
    ) {
      this.closed.emit();
    }
  };
}
