import {
  afterRenderEffect,
  Component,
  computed,
  ElementRef,
  input,
  model,
  viewChildren,
} from '@angular/core';
import { HexShape } from '../core/hexes';
import { valueOf } from '../ui/dom-events';
import { Icon } from '../ui/icon';
import { IconName } from '../ui/icons';
import { SegmentedControl, SegmentOption } from '../ui/segmented-control';
import { Brush, HOW, PaintHow, PaintWhat, RoadWay } from './brush';
import { drawHexTile, tileSize } from './hex-tile';
import {
  GRASSLAND,
  isWater,
  LandKind,
  MAX_HEIGHT,
  NO_VEGETATION,
  PLAIN,
  TERRAINS,
  VEGETATIONS,
} from './land-kinds';

/** How large a hex of the palette is, in screen pixels to a board pixel, and how sharp. */
const SWATCH_SCALE = 0.4;
const SWATCH_DETAIL = 3;

interface HowButton {
  readonly how: PaintHow;
  readonly label: string;
  readonly icon: IconName;
  readonly title: string;
}

const HOW_BUTTONS: readonly HowButton[] = [
  { how: 'brush', label: 'Brush', icon: 'draw', title: 'Brush: press and drag to paint' },
  {
    how: 'fill',
    label: 'Fill',
    icon: 'floor-fill',
    title: 'Fill: a click paints all the hexes that hang together and look the same',
  },
  {
    how: 'pick',
    label: 'Pick up',
    icon: 'eyedropper',
    title: 'Pick up: a click on a hex takes what it has, to paint it elsewhere',
  },
  { how: 'erase', label: 'Erase', icon: 'eraser', title: 'Erase: press and drag to take away' },
];

/** What each kind of painting does with its brush, in a few words. */
const HINTS: Readonly<Record<PaintWhat, Partial<Record<PaintHow, string>>>> = {
  land: {
    brush: 'press and drag over the hexes.',
    fill: 'click in a stretch of hexes that look the same.',
    pick: 'click a hex to paint more like it.',
  },
  height: {
    brush: 'press and drag over the hexes. The height stays when their terrain changes.',
    fill: 'click in a stretch of hexes that look the same.',
    pick: 'click a hex to take its height.',
  },
  river: {
    brush: 'press and drag: it follows the sides of the hexes.',
    erase: 'press and drag along a river to take it away.',
  },
  road: {
    erase: 'press or drag over a road to take it away, piece by piece.',
  },
};

/** What drawing a road does, by how it runs. */
const ROAD_HINTS: Readonly<Record<RoadWay, string>> = {
  through: 'through the hexes: press in a hex and drag on to the next ones.',
  sides:
    'along the sides: press near a side and drag along it. To join another road, drag to the middle of a hex or stop where it crosses. The road stays on its bank of a river.',
};

/**
 * The Paint section of a travel map: a palette with a terrain and a vegetation, painted together, and height, rivers
 * and roads to choose instead. It only changes the {@link Brush}; the board paints with it.
 */
@Component({
  selector: 'app-paint-panel',
  imports: [Icon, SegmentedControl],
  template: `
    @if (unseen()) {
      <p class="hint">Paint the land; the map stays hidden from the players until you show it.</p>
    }
    <app-segmented-control
      label="What to paint"
      [options]="whats"
      [value]="brush().what"
      (picked)="paint($event)"
    />
    <div class="tools" role="group" aria-label="How to paint">
      @for (button of buttons(); track button.how) {
        <button
          type="button"
          class="icon"
          [attr.aria-label]="button.label"
          [attr.aria-pressed]="inHand() && brush().how === button.how"
          [class.active]="inHand() && brush().how === button.how"
          [title]="button.title"
          (click)="change({ how: button.how })"
        >
          <app-icon [name]="button.icon" />
        </button>
      }
    </div>
    <p class="hint tool-caption" role="status">
      @if (inHand()) {
        <strong>{{ caption().label }}:</strong> {{ caption().hint }}
      } @else {
        Pick a tool above to paint.
      }
    </p>
    @if (brush().what === 'road' && brush().how === 'brush') {
      <div class="tools" role="group" aria-label="How the road runs">
        @for (way of roadWays; track way.way) {
          <button
            type="button"
            class="icon"
            [class.active]="brush().road === way.way"
            [attr.aria-label]="way.label"
            [attr.aria-pressed]="brush().road === way.way"
            [title]="way.title"
            (click)="change({ road: way.way })"
          >
            <app-icon [name]="way.icon" />
          </button>
        }
      </div>
    }
    @if (sized()) {
      <div class="field">
        <span>Brush size</span>
        <app-segmented-control
          label="Brush size"
          [options]="sizes"
          [value]="brush().reach"
          (picked)="change({ reach: $event })"
        />
      </div>
    }
    @if (brush().what === 'land') {
      <div class="palette" role="group" aria-labelledby="paint-terrain">
        <h3 id="paint-terrain">Terrain</h3>
        <button
          type="button"
          class="swatch as-is"
          [class.active]="brush().terrain === null"
          [attr.aria-pressed]="brush().terrain === null"
          title="Paint the vegetation only"
          (click)="change({ terrain: null })"
        >
          Leave as is
        </button>
        @for (kind of terrains; track kind.code) {
          <button
            type="button"
            class="swatch"
            [class.active]="brush().terrain === kind.code"
            [attr.aria-pressed]="brush().terrain === kind.code"
            [title]="kind.name + ', usually ' + meters(kind.usualHeight) + ' high'"
            (click)="change({ terrain: kind.code })"
          >
            <canvas
              #tile
              aria-hidden="true"
              [attr.data-terrain]="kind.code"
              [attr.data-vegetation]="kind.code === plain ? grassland : none"
            ></canvas>
            <span class="ellipsis">{{ kind.name }}</span>
          </button>
        }
      </div>
      <div class="palette" role="group" aria-labelledby="paint-vegetation">
        <h3 id="paint-vegetation">Vegetation</h3>
        @if (water()) {
          <p class="hint">Nothing grows on water.</p>
        } @else {
          <button
            type="button"
            class="swatch as-is"
            [class.active]="brush().vegetation === null"
            [attr.aria-pressed]="brush().vegetation === null"
            title="Paint the terrain only"
            (click)="change({ vegetation: null })"
          >
            Leave as is
          </button>
          @for (kind of vegetations; track kind.code) {
            <button
              type="button"
              class="swatch"
              [class.active]="brush().vegetation === kind.code"
              [attr.aria-pressed]="brush().vegetation === kind.code"
              [title]="kind.name"
              (click)="change({ vegetation: kind.code })"
            >
              <canvas
                #tile
                aria-hidden="true"
                [attr.data-terrain]="brush().terrain ?? plain"
                [attr.data-vegetation]="kind.code"
              ></canvas>
              <span class="ellipsis">{{ kind.name }}</span>
            </button>
          }
        }
      </div>
    }
    @if (brush().what === 'height') {
      <label class="field"
        >Height, in meters
        <input
          type="number"
          name="height"
          step="50"
          [min]="-maxHeight"
          [max]="maxHeight"
          placeholder="Usual"
          [value]="brush().height ?? ''"
          (change)="setHeight(valueOf($event))"
        />
      </label>
      <button
        type="button"
        [class.active]="brush().height === null"
        [attr.aria-pressed]="brush().height === null"
        title="Give hexes back the usual height of their terrain"
        (click)="change({ height: null })"
      >
        Usual height
      </button>
      <p class="hint">
        @for (kind of terrains; track kind.code) {
          {{ kind.name }} {{ meters(kind.usualHeight) }}{{ $last ? '.' : ', ' }}
        }
      </p>
    }
  `,
  styles: `
    /* The parts lie in the section's column as if they were its own. */
    :host {
      display: contents;
    }
    .hint {
      margin: 0;
    }
    .tools {
      display: flex;
      gap: var(--space-xs);
    }
    .tools button {
      flex: 1 1 0;
      min-width: 0;
      padding-inline: 0;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .palette {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(6.5rem, 1fr));
      gap: var(--space-xs);
    }
    h3 {
      grid-column: 1 / -1;
      margin: 0;
      font-size: var(--text-sm);
      font-weight: 500;
      color: var(--muted);
    }
    .palette .hint {
      grid-column: 1 / -1;
    }
    .swatch {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
      min-width: 0;
      padding: var(--space-2xs) var(--space-xs);
      font-size: var(--text-sm);
      text-align: left;
    }
    .as-is {
      grid-column: 1 / -1;
      justify-content: center;
    }
    canvas {
      flex: none;
    }
  `,
})
export class PaintPanel {
  /** What the GM paints with. */
  readonly brush = model.required<Brush>();
  /** Whether the brush is in hand: another tool (Move, the ruler) may be. */
  readonly inHand = model(false);
  /** The shape of the map's hexes, for the palette's. */
  readonly shape = input.required<HexShape>();
  /** Whether the players have not been shown the map yet. */
  readonly unseen = input(false);

  protected readonly terrains = TERRAINS;
  protected readonly vegetations: readonly LandKind[] = VEGETATIONS;
  protected readonly plain = PLAIN;
  protected readonly grassland = GRASSLAND;
  protected readonly none = NO_VEGETATION;
  protected readonly maxHeight = MAX_HEIGHT;
  protected readonly valueOf = valueOf;
  protected readonly whats: readonly SegmentOption<PaintWhat>[] = [
    { value: 'land', label: 'Land', icon: 'hex-flat', title: 'Land: terrain and vegetation' },
    {
      value: 'height',
      label: 'Height',
      icon: 'arrow-up',
      title: 'Height: how high the hexes are, in meters',
    },
    { value: 'river', label: 'Rivers', icon: 'river', title: 'Rivers: along the hexes’ sides' },
    {
      value: 'road',
      label: 'Roads',
      icon: 'road',
      title: 'Roads: through the hexes or along their sides',
    },
  ];
  protected readonly sizes: readonly SegmentOption<number>[] = [
    { value: 0, label: '1 hex', text: '1', title: 'One hex at a time' },
    { value: 1, label: '7 hexes', text: '7', title: 'A hex and the six around it' },
    { value: 2, label: '19 hexes', text: '19', title: 'A hex and two rings around it' },
  ];

  protected readonly roadWays: readonly {
    readonly way: RoadWay;
    readonly label: string;
    readonly icon: IconName;
    readonly title: string;
  }[] = [
    {
      way: 'through',
      label: 'Through the hexes',
      icon: 'hex-through',
      title: 'Through the hexes: from middle to middle',
    },
    {
      way: 'sides',
      label: 'Along the sides',
      icon: 'hex-sides',
      title: 'Along the sides of the hexes, and in to the middle',
    },
  ];

  protected readonly buttons = computed(() =>
    HOW_BUTTONS.filter((b) => HOW[this.brush().what].includes(b.how)),
  );
  protected readonly caption = computed(() => {
    const { what, how, road } = this.brush();
    return {
      label: `${this.whats.find((w) => w.value === what)?.label}, ${how}`,
      hint: what === 'road' && how === 'brush' ? ROAD_HINTS[road] : (HINTS[what][how] ?? ''),
    };
  });
  /** Whether the brush's size counts: not for a fill, nor for rivers and roads. */
  protected readonly sized = computed(() => {
    const { what, how } = this.brush();
    return how === 'brush' && (what === 'land' || what === 'height');
  });
  protected readonly water = computed(() => {
    const { terrain } = this.brush();
    return terrain !== null && isWater(terrain);
  });
  private readonly tiles = viewChildren<ElementRef<HTMLCanvasElement>>('tile');

  constructor() {
    afterRenderEffect(() => {
      this.brush(); // the vegetation is shown on the terrain picked
      const shape = this.shape();
      const { width, height } = tileSize(shape);
      for (const { nativeElement: canvas } of this.tiles()) {
        canvas.width = Math.ceil(width * SWATCH_SCALE * SWATCH_DETAIL);
        canvas.height = Math.ceil(height * SWATCH_SCALE * SWATCH_DETAIL);
        canvas.style.width = `${width * SWATCH_SCALE}px`;
        const g = canvas.getContext('2d');
        if (g) {
          g.translate(canvas.width / 2, canvas.height / 2);
          g.scale(SWATCH_SCALE * SWATCH_DETAIL, SWATCH_SCALE * SWATCH_DETAIL);
          drawHexTile(
            g,
            shape,
            Number(canvas.dataset['terrain']),
            Number(canvas.dataset['vegetation']),
          );
        }
      }
    });
  }

  protected meters(height: number): string {
    return `${height.toLocaleString('en-US')} m`;
  }

  /** Paints something else, with the brush unless what is in hand goes with it too. */
  protected paint(what: PaintWhat): void {
    const how = this.brush().how;
    this.change({ what, how: HOW[what].includes(how) ? how : 'brush' });
  }

  /** Changes the brush, which takes it in hand. */
  protected change(change: Partial<Brush>): void {
    this.brush.set({ ...this.brush(), ...change });
    this.inHand.set(true);
  }

  protected setHeight(text: string): void {
    const height = Math.round(Number(text));
    this.change({
      height:
        text.trim() === '' || !Number.isFinite(height)
          ? null
          : Math.max(-MAX_HEIGHT, Math.min(MAX_HEIGHT, height)),
    });
  }
}
