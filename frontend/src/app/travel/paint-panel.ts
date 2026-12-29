import {
  afterRenderEffect,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  model,
  viewChildren,
} from '@angular/core';
import { ToolButton } from '../board/tool-buttons';
import { ToolRow } from '../board/tool-row';
import { HexShape } from '../core/hexes';
import { keyLabel, SettingsService } from '../core/settings.service';
import { valueOf } from '../ui/dom-events';
import { SegmentedControl, SegmentOption } from '../ui/segmented-control';
import { Brush, HOW, PaintHow, PaintWhat, RoadWay } from './brush';
import { drawHexTile, tileSize } from './hex-tile';
import {
  GRASSLAND,
  growsOn,
  LandKind,
  MAX_HEIGHT,
  NO_VEGETATION,
  PLAIN,
  REEF,
  SEA,
  TERRAINS,
  VEGETATIONS,
} from './land-kinds';

/** How large a hex of the palette is, in screen pixels to a board pixel, and how sharp. */
const SWATCH_SCALE = 0.4;
const SWATCH_DETAIL = 3;

/** What each kind of painting is chosen by. */
const WHATS: readonly Omit<ToolButton<PaintWhat>, 'hint'>[] = [
  { tool: 'land', label: 'Land', icon: 'hex-flat', title: 'Land: terrain and vegetation' },
  {
    tool: 'height',
    label: 'Height',
    icon: 'arrow-up',
    title: 'Height: how high the hexes are, in meters',
  },
  { tool: 'river', label: 'Rivers', icon: 'river', title: 'Rivers: along the hexes’ sides' },
  {
    tool: 'road',
    label: 'Roads',
    icon: 'road',
    title: 'Roads: through the hexes or along their sides',
  },
  { tool: 'site', label: 'Sites', icon: 'flag', title: 'Sites: drag them, or put new ones down' },
];

/** The ways to paint, as a setting shows them. */
const HOW_OPTIONS: Readonly<Record<PaintHow, SegmentOption<PaintHow>>> = {
  brush: { value: 'brush', label: 'Brush', icon: 'draw', title: 'Brush: press and drag to paint' },
  fill: {
    value: 'fill',
    label: 'Fill',
    icon: 'floor-fill',
    title: 'Fill: a click paints all the hexes that hang together and look the same',
  },
  pick: {
    value: 'pick',
    label: 'Pick up',
    icon: 'eyedropper',
    title: 'Pick up: a click on a hex takes what it has, to paint it elsewhere',
  },
  erase: { value: 'erase', label: 'Erase', icon: 'eraser', title: 'Erase: take away' },
};
/** What the brush is called where it draws or moves rather than paints. */
const DRAW: SegmentOption<PaintHow> = {
  value: 'brush',
  label: 'Draw',
  icon: 'draw',
  title: 'Draw: press and drag',
};
const MOVE: SegmentOption<PaintHow> = {
  value: 'brush',
  label: 'Move or add',
  icon: 'pointer',
  title: 'Move or add: drag a site, or click where a new one goes',
};

/** What each kind of painting does with its brush, in a few words. */
const HINTS: Readonly<Record<PaintWhat, Partial<Record<PaintHow, string>>>> = {
  land: {
    brush: 'press and drag over the hexes.',
    fill: 'click in a stretch of hexes that look the same.',
    pick: 'click a hex to paint more like it.',
    erase: 'press and drag over hexes to give them back the terrain the map was made of.',
  },
  height: {
    brush: 'press and drag over the hexes.',
    fill: 'click in a stretch of hexes that look the same.',
    pick: 'click a hex to take its height.',
    erase: 'press and drag to give hexes the usual height of their terrain.',
  },
  river: {
    brush: 'press and drag along the sides of the hexes.',
    erase: 'press and drag along a river.',
  },
  road: {
    erase: 'press and drag over a road.',
  },
  site: {
    brush: 'drag one to move it, click a hex for a new one, double-click to open.',
    erase: 'click one to delete it.',
  },
};

/** What drawing a road does, by how it runs. */
const ROAD_HINTS: Readonly<Record<RoadWay, string>> = {
  through: 'press in a hex and drag on to the next ones.',
  sides: 'press near a side and drag along it.',
};

/**
 * The Paint section of a travel map: tools for what to paint, how to as a setting under them, and for the land a
 * palette with a terrain and a vegetation, painted together. It only changes the {@link Brush}; the board paints with it.
 */
@Component({
  selector: 'app-paint-panel',
  imports: [SegmentedControl, ToolRow],
  template: `
    @if (unseen()) {
      <p class="hint">Paint the land; the map stays hidden from the players until you show it.</p>
    }
    <app-tool-row
      oneLine
      [buttons]="buttons()"
      [tool]="inHand() ? brush().what : null"
      (toolChange)="paint($event)"
    />
    <app-segmented-control
      label="How to paint"
      [options]="hows()"
      [value]="brush().how"
      (picked)="change({ how: $event })"
    />
    @if (brush().what === 'road' && brush().how !== 'erase') {
      <app-segmented-control
        label="How the road runs"
        [options]="roadWays"
        [value]="brush().road"
        (picked)="change({ road: $event })"
      />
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
    @if (brush().what === 'land' && brush().how !== 'erase') {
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
        @for (kind of growing(); track kind.code) {
          <button
            type="button"
            class="swatch"
            [class.active]="vegetation() === kind.code"
            [attr.aria-pressed]="vegetation() === kind.code"
            [title]="kind.name"
            (click)="change({ vegetation: kind.code })"
          >
            <canvas
              #tile
              aria-hidden="true"
              [attr.data-terrain]="brush().terrain ?? (kind.code === reef ? sea : plain)"
              [attr.data-vegetation]="kind.code"
            ></canvas>
            <span class="ellipsis">{{ kind.name }}</span>
          </button>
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

  private readonly settings = inject(SettingsService);
  protected readonly terrains = TERRAINS;
  protected readonly sea = SEA;
  protected readonly reef = REEF;
  protected readonly plain = PLAIN;
  protected readonly grassland = GRASSLAND;
  protected readonly none = NO_VEGETATION;
  protected readonly maxHeight = MAX_HEIGHT;
  protected readonly valueOf = valueOf;
  protected readonly sizes: readonly SegmentOption<number>[] = [
    { value: 0, label: '1 hex', text: '1', title: 'One hex at a time' },
    { value: 1, label: '7 hexes', text: '7', title: 'A hex and the six around it' },
    { value: 2, label: '19 hexes', text: '19', title: 'A hex and two rings around it' },
  ];

  protected readonly roadWays: readonly SegmentOption<RoadWay>[] = [
    {
      value: 'through',
      label: 'Through the hexes',
      icon: 'hex-through',
      title: 'Through the hexes: from middle to middle',
    },
    {
      value: 'sides',
      label: 'Along the sides',
      icon: 'hex-sides',
      title:
        'Along the sides of the hexes, staying on its bank of a river. To join another road, drag to the middle of a hex, or stop where it crosses.',
    },
  ];

  /** What to paint, each saying what its brush does now while it is in hand. */
  protected readonly buttons = computed<readonly ToolButton<PaintWhat>[]>(() => {
    const { how, road } = this.brush();
    return WHATS.map((what) => ({
      ...what,
      hint:
        what.tool === 'road' && how !== 'erase' ? ROAD_HINTS[road] : (HINTS[what.tool][how] ?? ''),
    }));
  });
  /** The ways to paint what is picked; Erase says which key takes it while held. */
  protected readonly hows = computed<readonly SegmentOption<PaintHow>[]>(() => {
    const { what } = this.brush();
    const key = this.settings.shortcuts().endWall;
    return HOW[what].map((how) =>
      how === 'brush' && what === 'site'
        ? MOVE
        : how === 'brush' && (what === 'river' || what === 'road')
          ? DRAW
          : how === 'erase' && key
            ? {
                ...HOW_OPTIONS.erase,
                title: `${HOW_OPTIONS.erase.title}. Or hold ${keyLabel(key)}, and let go to paint on`,
              }
            : HOW_OPTIONS[how],
    );
  });
  /** Whether the brush's size counts: not for a fill, nor for rivers and roads. */
  protected readonly sized = computed(() => {
    const { what, how } = this.brush();
    return (how === 'brush' || how === 'erase') && (what === 'land' || what === 'height');
  });
  /** The vegetations that go with the terrain picked; all while the terrain is left as it is. */
  protected readonly growing = computed<readonly LandKind[]>(() => {
    const { terrain } = this.brush();
    return VEGETATIONS.filter(({ code }) => terrain === null || growsOn(terrain, code));
  });
  /** What the brush paints there: none in place of what does not go with the terrain picked. */
  protected readonly vegetation = computed(() => {
    const { terrain, vegetation } = this.brush();
    return terrain !== null && vegetation !== null && !growsOn(terrain, vegetation)
      ? NO_VEGETATION
      : vegetation;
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

  /** Paints something else, always with the brush: an eraser left in hand would take away what it should not. */
  protected paint(what: PaintWhat): void {
    this.change({ what, how: 'brush' });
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
