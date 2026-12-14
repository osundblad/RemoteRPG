import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { ClockKind } from '../core/models';

/** One segment of a pie: its wedge's path, and whether it is filled. */
interface Wedge {
  path: string;
  filled: boolean;
  /** Its number, from 1, clockwise from the top. */
  n: number;
}

/** The radius the wedges are drawn at, in the SVG's own units (the view box is 0 0 100 100). */
const R = 46;

/** The point at the angle (in turns, clockwise from the top) on the circle around the middle. */
function at(turns: number): string {
  const angle = turns * 2 * Math.PI - Math.PI / 2;
  return `${(50 + R * Math.cos(angle)).toFixed(2)} ${(50 + R * Math.sin(angle)).toFixed(2)}`;
}

/**
 * A clock as a pie cut into its segments, filled clockwise from the top: red for a danger, blue for progress. With
 * {@link pickable} each segment is a button: a click fills up to it, and one on the last filled empties it again.
 */
@Component({
  selector: 'app-clock-pie',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg viewBox="0 0 100 100" [attr.width]="size()" [attr.height]="size()" aria-hidden="true">
      @for (wedge of wedges(); track wedge.n) {
        <path
          [attr.d]="wedge.path"
          [class.filled]="wedge.filled"
          [class.pickable]="pickable()"
          (click)="pickable() && pick(wedge.n, $event)"
        />
      }
      <circle cx="50" cy="50" [attr.r]="radius" class="rim" />
    </svg>
  `,
  styles: `
    :host {
      display: inline-flex;
      flex: none;
      --clock-color: var(--error-strong);
    }
    :host(.progress) {
      --clock-color: var(--accent);
    }
    path {
      fill: var(--panel-sunken);
      stroke: var(--border-strong);
      stroke-width: 3;
      stroke-linejoin: round;
    }
    path.filled {
      fill: var(--clock-color);
    }
    path.pickable {
      cursor: pointer;
    }
    path.pickable:hover {
      fill: color-mix(in srgb, var(--clock-color) 45%, var(--panel-sunken));
    }
    path.pickable.filled:hover {
      fill: color-mix(in srgb, var(--clock-color) 75%, white);
    }
    .rim {
      fill: none;
      stroke: var(--clock-color);
      stroke-width: 4;
    }
  `,
  host: { '[class.progress]': "kind() === 'PROGRESS'" },
})
export class ClockPie {
  readonly segments = input.required<number>();
  readonly filled = input.required<number>();
  readonly kind = input<ClockKind>('DANGER');
  /** Its width and height, in pixels. */
  readonly size = input(32);
  /** Whether a click on a segment fills up to it (or empties the last filled one). */
  readonly pickable = input(false);
  /** A segment was clicked: how many should be filled now. */
  readonly picked = output<number>();

  protected readonly radius = R;

  protected readonly wedges = computed<Wedge[]>(() => {
    const count = Math.max(1, this.segments());
    return Array.from({ length: count }, (_, i) => ({
      path: `M 50 50 L ${at(i / count)} A ${R} ${R} 0 0 1 ${at((i + 1) / count)} Z`,
      filled: i < this.filled(),
      n: i + 1,
    }));
  });

  protected pick(n: number, event: Event): void {
    event.stopPropagation();
    this.picked.emit(n === this.filled() ? n - 1 : n);
  }
}
