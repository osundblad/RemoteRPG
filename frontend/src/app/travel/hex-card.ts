import {
  afterRenderEffect,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import type { ShownView } from '../board/pixi/board-api';
import { Covered, UNCOVERED, visibleArea } from '../board/pixi/view-maths';
import { besideToken } from '../board/stairs-ways';
import { HEX_RADIUS } from '../core/hexes';
import { BoardTravel } from '../pages/board/board-travel';
import { Icon } from '../ui/icon';
import { HexDetails } from './hex-details';
import { RouteDetails } from './route-details';

/** About how large the card is before it is measured, in pixels. */
const FIRST_SIZE = { width: 240, height: 120 };

/** The card beside the hex picked on a travel map, laid over the board; it follows the hex as the view moves. */
@Component({
  selector: 'app-hex-card',
  imports: [HexDetails, Icon, RouteDetails],
  template: `
    @if (travel.picked(); as hex) {
      @if (at(); as spot) {
        <div
          #box
          class="box"
          role="group"
          aria-label="The hex picked"
          [style.left.px]="spot.x"
          [style.top.px]="spot.y"
        >
          <button
            type="button"
            class="icon close"
            aria-label="Close"
            title="Close"
            (click)="travel.pickedHex.set(null)"
          >
            <app-icon name="close" [size]="14" />
          </button>
          <app-hex-details [facts]="hex"><app-route-details /></app-hex-details>
        </div>
      }
    }
  `,
  styles: `
    .box {
      position: absolute;
      z-index: var(--z-board-notice);
      box-sizing: border-box;
      width: max-content;
      min-width: 10rem;
      max-width: 17rem;
      max-height: 60%;
      overflow-y: auto;
      padding: var(--space-sm);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--panel);
      box-shadow: var(--shadow-popover);
    }
    .close {
      float: right;
      margin-left: var(--space-xs);
      padding: var(--space-2xs);
      border-color: transparent;
      color: var(--muted);
    }
  `,
})
export class HexCard {
  /** How the board is shown now; null before it is drawn. */
  readonly view = input.required<ShownView | null>();
  /** How far the panels lie over the board. */
  readonly covered = input<Covered>(UNCOVERED);
  protected readonly travel = inject(BoardTravel);

  private readonly box = viewChild<ElementRef<HTMLElement>>('box');
  private readonly size = signal(FIRST_SIZE, {
    equal: (a, b) => a.width === b.width && a.height === b.height,
  });

  /** Where the card goes; null while its hex is out of sight. */
  protected readonly at = computed(() => {
    const view = this.view();
    const hex = this.travel.pickedHex();
    const center = hex === null ? null : this.travel.centerOf(hex);
    return view && center
      ? besideToken(
          { x: view.x + center.x * view.scale, y: view.y + center.y * view.scale },
          HEX_RADIUS * view.scale,
          this.size(),
          visibleArea(view.width, view.height, this.covered()),
        )
      : null;
  });

  constructor() {
    afterRenderEffect(() => {
      this.travel.picked();
      this.at();
      const box = this.box()?.nativeElement;
      if (box?.offsetWidth) {
        this.size.set({ width: box.offsetWidth, height: box.offsetHeight });
      }
    });
  }
}
