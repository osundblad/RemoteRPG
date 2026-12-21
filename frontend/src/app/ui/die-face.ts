import { Component, computed, input } from '@angular/core';

/** The dice drawn as their shape: a die with any other number of sides is shown as text, e.g. "D7". */
export const DRAWN_DICE = [4, 6, 8, 10, 12, 20] as const;

/**
 * The shape of each drawn die in a 100 by 100 box: its outline, lines that suggest its faces (kept clear of the
 * number), and where the number goes.
 */
const SHAPES: Record<number, { outline: string; faces?: string; textY: number }> = {
  4: { outline: '50,6 95,88 5,88', textY: 66 },
  6: { outline: '12,12 88,12 88,88 12,88', textY: 50 },
  8: { outline: '50,4 95,50 50,96 5,50', faces: 'M5,50 L28,50 M72,50 L95,50', textY: 50 },
  10: {
    outline: '50,4 95,44 50,96 5,44',
    faces: 'M5,44 L28,60 L50,96 L72,60 L95,44',
    textY: 42,
  },
  12: { outline: pentagon(), textY: 54 },
  20: {
    outline: '50,3 91,26 91,74 50,97 9,74 9,26',
    faces: 'M50,10 L88,76 L12,76 Z',
    textY: 56,
  },
};

/** A regular pentagon, point up, centered in the box. */
function pentagon(): string {
  return Array.from({ length: 5 }, (_, i) => {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
    return `${Math.round(50 + 47 * Math.cos(angle))},${Math.round(54 + 47 * Math.sin(angle))}`;
  }).join(' ');
}

/**
 * A die drawn with its number of sides on it: a D4 as a triangle, a D6 as a square, a D8 as a diamond, a D10 as a kite,
 * a D12 as a pentagon and a D20 as a hexagon with a face in it. Any other die is its name in a box, e.g. "D7".
 */
@Component({
  selector: 'app-die-face',
  host: { role: 'img', '[attr.aria-label]': "'D' + sides()" },
  template: `
    @if (shape(); as s) {
      <svg viewBox="0 0 100 100" [attr.width]="size()" [attr.height]="size()" aria-hidden="true">
        <polygon class="outline" [attr.points]="s.outline" />
        @if (s.faces) {
          <path class="faces" [attr.d]="s.faces" />
        }
        <text x="50" [attr.y]="s.textY" text-anchor="middle" dominant-baseline="central">
          {{ sides() }}
        </text>
      </svg>
    } @else {
      <span class="plain" [style.min-width.px]="size()">D{{ sides() }}</span>
    }
  `,
  styles: `
    :host {
      display: inline-flex;
      color: inherit;
    }
    .outline {
      fill: var(--tint-hover);
      stroke: currentColor;
      stroke-width: 4;
      stroke-linejoin: round;
    }
    .faces {
      fill: none;
      stroke: currentColor;
      stroke-width: 2;
      opacity: 0.45;
    }
    text {
      fill: currentColor;
      font-size: 30px;
      font-weight: 700;
    }
    .plain {
      display: inline-block;
      padding: 0 var(--space-xs);
      border: 2px solid currentColor;
      border-radius: var(--radius);
      font-weight: 700;
      text-align: center;
    }
  `,
})
export class DieFace {
  /** The number of sides. */
  readonly sides = input.required<number>();
  /** How wide and high it is drawn, in pixels. */
  readonly size = input(32);

  protected readonly shape = computed(() => SHAPES[this.sides()] ?? null);
}
