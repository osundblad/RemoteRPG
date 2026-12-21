import { random } from './noise';
import {
  baseSpec,
  flag,
  numberSetting,
  ObjectGenerator,
  ObjectSpec,
  ObjectWall,
  PX_PER_SQUARE,
  Settings,
  text,
} from './object-generator';
import {
  bounds,
  BuildingDesign,
  inside,
  Opening,
  OpeningKind,
  parseDesign,
  rectangle,
} from './building-design';
import { designMapWalls, designSize, drawDesignedInside } from './designed-building';
import { drawDesignedRoof, logGapsOf, RoofLook, RoofShape } from './designed-roof';
import { CONDITION_OPTIONS, CONDITIONS } from './statues';
import {
  chimneys,
  chimneySpots,
  floorPlan,
  House,
  HouseShape,
  interior,
  mapWalls,
  shadow,
  smoke,
} from './generated-house';
import { fallenLogs, logGaps, LOG_WOOD, roof } from './generated-roof';

/**
 * Cottages, houses and halls seen from above: a gabled roof with its ridge along the longer side and chimneys at the
 * gable ends and along the walls, or the inside without the roof (floor, walls, door, windows and a hearth under each
 * chimney). An old and broken one has a caved-in roof, gaps in its walls and rubble inside. A building with a design
 * is drawn from it (designed-building.ts, designed-roof.ts); one without, as the generated house (generated-house.ts,
 * its roof in generated-roof.ts).
 */

export interface Walls {
  label: string;
  name: string;
  /** The wall's color, and that of its joints or beams. */
  color: string;
  line: string;
  /** How thick the walls are, in squares, as seen inside. */
  thickness: number;
  /** The chimneys: stone, or brick for timber-framed houses. */
  chimney: string;
  /** The floor inside: planks or flagstones. */
  floor: 'planks' | 'flags';
}

export const WALLS: Record<string, Walls> = {
  wood: {
    label: 'Wooden',
    name: 'wooden',
    color: '#8a5f38',
    line: '#4a2f18',
    thickness: 0.15,
    chimney: '#8a8680',
    floor: 'planks',
  },
  stone: {
    label: 'Stone',
    name: 'stone',
    color: '#6f6a62',
    line: '#2f2c28',
    thickness: 0.25,
    chimney: '#8a8680',
    floor: 'flags',
  },
  timber: {
    label: 'Timber-framed',
    name: 'timber-framed',
    color: '#e8e0cc',
    line: '#4a3420',
    thickness: 0.18,
    chimney: '#9c4a32',
    floor: 'planks',
  },
};

export interface Roof {
  label: string;
  color: string;
  ink: string;
}

export const ROOFS: Record<string, Roof> = {
  thatch: { label: 'Thatch', color: '#c9a65a', ink: '#6a5228' },
  shingles: { label: 'Wooden shingles', color: '#7a5638', ink: '#3a2614' },
  slate: { label: 'Slate', color: '#56606e', ink: '#262c35' },
  tiles: { label: 'Clay tiles', color: '#a84a2c', ink: '#4f1f10' },
  logs: { label: 'Logs', ...LOG_WOOD },
  sod: { label: 'Logs with grass', color: '#62803a', ink: '#26361a' },
};

/** The shapes a roof can have (see designed-roof.ts and generated-roof.ts for how each is drawn). */
export const ROOF_SHAPES: Record<RoofShape, { label: string }> = {
  hipped: { label: 'Hipped' },
  gable: { label: 'Gable (saddle)' },
  shed: { label: 'Shed' },
  pyramid: { label: 'Pyramid hip' },
};

const wallsOf = (s: Settings) => WALLS[text(s, 'walls')] ?? WALLS['wood'];
const roofOf = (s: Settings) => ROOFS[text(s, 'roof')] ?? ROOFS['thatch'];
const roofKey = (s: Settings) => (ROOFS[text(s, 'roof')] ? text(s, 'roof') : 'thatch');
/**
 * The roof's shape. A building saved before there was a choice has none, and keeps the roof it had: gable on a
 * generated house, hipped on a designed one.
 */
export function roofShapeOf(s: Settings): RoofShape {
  const shape = text(s, 'roofShape');
  if (Object.hasOwn(ROOF_SHAPES, shape)) {
    return shape as RoofShape;
  }
  return designOf(s) ? 'hipped' : 'gable';
}
const conditionOf = (s: Settings) =>
  CONDITIONS[text(s, 'condition')] ? text(s, 'condition') : 'kept';
/** The building drawn in the building designer, if it is one (see building-design.ts); kept from the last call. */
let lastDesignText: unknown = undefined;
let lastDesign: BuildingDesign | null = null;
export function designOf(s: Settings): BuildingDesign | null {
  if (s['design'] !== lastDesignText) {
    lastDesignText = s['design'];
    lastDesign = parseDesign(lastDesignText);
  }
  return lastDesign;
}
const showsRoof = (s: Settings) => text(s, 'view') !== 'inside';
/** The roof is a picture of its own, over the tokens, and the inside the picture beneath them. */
const layered = (s: Settings) => text(s, 'view') === 'layered';
/** The size of a designed building comes from its squares. */
/** How far the pictures reach past the building on every side, in squares: for a roof over the tokens only. */
const paddingOf = (s: Settings) => (layered(s) ? numberSetting(BUILDINGS, 'padding', s) : 0);
const notDesigned = (s: Settings) => designOf(s) === null;
const lookOf = (s: Settings, seed: number): RoofLook => ({
  walls: wallsOf(s),
  condition: conditionOf(s),
  seed,
  roof: roofOf(s),
  roofKind: roofKey(s),
  roofShape: roofShapeOf(s),
  snow: flag(s, 'snow'),
});
const chimneysOf = (s: Settings) => Math.round(numberSetting(BUILDINGS, 'chimneys', s));
/** Whether the building has a chimney: a generated house as many as asked for, a designed one one per hearth. */
const hasChimneys = (s: Settings) => {
  const design = designOf(s);
  return design ? design.hearths.length > 0 : chimneysOf(s) > 0;
};

export const BUILDINGS: ObjectGenerator = {
  id: 'building',
  label: 'Buildings',
  fields: [
    {
      key: 'walls',
      label: 'Walls',
      type: 'select',
      options: Object.entries(WALLS).map(([value, w]) => ({ value, label: w.label })),
    },
    {
      key: 'roof',
      label: 'Roof',
      type: 'select',
      options: Object.entries(ROOFS).map(([value, r]) => ({ value, label: r.label })),
    },
    {
      key: 'roofShape',
      label: 'Roof shape',
      type: 'select',
      options: Object.entries(ROOF_SHAPES).map(([value, r]) => ({ value, label: r.label })),
      showIf: showsRoof,
    },
    {
      key: 'width',
      label: 'Width (squares)',
      type: 'number',
      min: 2,
      max: 16,
      step: 0.5,
      showIf: notDesigned,
    },
    {
      key: 'height',
      label: 'Depth (squares)',
      type: 'number',
      min: 2,
      max: 16,
      step: 0.5,
      showIf: notDesigned,
    },
    // A designed building has a chimney on each of its hearths.
    {
      key: 'chimneys',
      label: 'Chimneys',
      type: 'number',
      min: 0,
      max: 4,
      step: 1,
      showIf: notDesigned,
    },
    {
      key: 'view',
      label: 'Shown',
      abovePicture: true,
      type: 'select',
      options: [
        {
          value: 'roof',
          label: 'From outside, with its roof',
          about: 'Buildings nobody enters, such as the background of a town.',
        },
        {
          value: 'inside',
          label: 'Inside, without the roof',
          about: 'The indoor map itself, or a house whose inside should always show.',
        },
        {
          value: 'layered',
          label: 'Inside, with the roof over the tokens',
          about:
            'Buildings the PCs can walk into during play. The roof hides the inside until someone comes close. For ' +
            'each viewer it fades only over tokens that viewer can see.',
        },
      ],
    },
    {
      key: 'padding',
      label: 'Padding (squares)',
      title:
        'How close to the building a token makes its roof see-through, in squares from its sides; 0 for only inside it',
      type: 'number',
      min: 0,
      max: 5,
      step: 0.5,
      showIf: layered,
    },
    { key: 'condition', label: 'Condition', type: 'select', options: CONDITION_OPTIONS },
    {
      key: 'smoke',
      label: 'Smoke from the chimneys',
      type: 'checkbox',
      showIf: (s) => showsRoof(s) && hasChimneys(s) && conditionOf(s) !== 'ruined',
    },
    { key: 'snow', label: 'Snow on the roof', type: 'checkbox', showIf: showsRoof },
  ],
  defaults: {
    walls: 'wood',
    roof: 'thatch',
    roofShape: 'hipped',
    width: 4,
    height: 3,
    chimneys: 1,
    view: 'roof',
    padding: 1,
    condition: 'kept',
    smoke: false,
    snow: false,
    design: '',
  },

  spec(settings: Settings): ObjectSpec {
    // The object reaches past the building: while a token is over it, the roof is see-through.
    const padding = 2 * paddingOf(settings);
    const design = designOf(settings);
    if (design) {
      const { width, height } = designSize(design);
      const squares = design.cells.replace(/\./g, '').length / 4;
      const kind = squares <= 16 ? 'cottage' : squares <= 48 ? 'house' : 'hall';
      const ruined = conditionOf(settings) === 'ruined';
      const outside = showsRoof(settings) && !layered(settings);
      return baseSpec({
        name: `${ruined ? 'ruined ' : ''}${wallsOf(settings).name} ${kind}`,
        width: width + padding,
        height: height + padding,
        color: outside ? roofOf(settings).color : wallsOf(settings).color,
        // Its outer walls block the view, as map walls: only where it stands, whatever its shape.
        blocksVision: false,
        overhead: layered(settings),
      });
    }
    const width = numberSetting(BUILDINGS, 'width', settings);
    const height = numberSetting(BUILDINGS, 'height', settings);
    const area = width * height;
    const kind = area <= 16 ? 'cottage' : area <= 48 ? 'house' : 'hall';
    const ruined = conditionOf(settings) === 'ruined';
    const outside = showsRoof(settings) && !layered(settings);
    return baseSpec({
      name: `${ruined ? 'ruined ' : ''}${wallsOf(settings).name} ${kind}`,
      width: width + padding,
      height: height + padding,
      color: outside ? roofOf(settings).color : wallsOf(settings).color,
      // Seen from outside it is solid; inside, the walls are better drawn as walls on the map.
      blocksVision: outside,
      overhead: layered(settings),
    });
  },

  draw(ctx: CanvasRenderingContext2D, settings: Settings, seed: number): void {
    padded(ctx, settings, () => drawBuilding(ctx, settings, seed));
  },

  /** The roof of a layered house, over the tokens; its holes, when it has fallen in, show the inside beneath. */
  drawOverhead(ctx: CanvasRenderingContext2D, settings: Settings, seed: number): void {
    padded(ctx, settings, () => drawRoof(ctx, settings, seed));
  },

  /**
   * Seen from inside (with or without the roof over the tokens): its walls as map walls along their middle, with the
   * door, closed, and the windows, open, where the picture has them, and gaps where a ruin's walls have fallen.
   * Seen from outside it brings none: the whole house blocks the view. A designed building brings its walls seen
   * from inside, and only its outer walls, closed all round, seen from outside: it blocks the view where it stands.
   * Its walls are not drawn on the map, its picture showing them ({@link BUILDING_WALL_LOOK}); its doors and windows
   * are black ({@link BUILDING_OPENING_LOOK}).
   */
  walls(settings: Settings, seed: number): ObjectWall[] {
    return buildingWalls(settings, seed).map((wall) => ({
      ...wall,
      ...(wall.kind === 'WALL' ? BUILDING_WALL_LOOK : BUILDING_OPENING_LOOK),
    }));
  },
};

/**
 * How a building's map walls are drawn on the map: not at all (wholly see-through), as the building's picture shows
 * them, though they still block the view; thin, their ends flat half the wall's width past the end (square).
 */
export const BUILDING_WALL_LOOK = { color: '#00000000', thickness: 'THIN', cap: 'SQUARE' } as const;
/** How a building's doors, windows and secret doors are drawn: black, to be seen and opened over its picture. */
export const BUILDING_OPENING_LOOK = { ...BUILDING_WALL_LOOK, color: '#000000' } as const;

/** The building's map walls as {@link BUILDINGS}' walls describes them, before they are given their look. */
function buildingWalls(settings: Settings, seed: number): ObjectWall[] {
  const design = designOf(settings);
  if (design) {
    return designMapWalls(
      design,
      lookOf(settings, seed),
      showsRoof(settings) && !layered(settings),
    );
  }
  if (showsRoof(settings) && !layered(settings)) {
    return [];
  }
  const house = houseShape(settings, seed);
  return mapWalls(house, floorPlan(house));
}

/** Draws the building within its pictures' {@link paddingOf padding}. */
function padded(ctx: CanvasRenderingContext2D, settings: Settings, draw: () => void): void {
  const padding = paddingOf(settings) * PX_PER_SQUARE;
  ctx.save();
  ctx.translate(padding, padding);
  draw();
  ctx.restore();
}

/** The building beneath the tokens: as seen from outside, or its inside. */
function drawBuilding(ctx: CanvasRenderingContext2D, settings: Settings, seed: number): void {
  const design = designOf(settings);
  if (design) {
    const look = lookOf(settings, seed);
    if (!showsRoof(settings) || layered(settings) || look.condition === 'ruined') {
      // A ruined roof shows the inside where it has fallen in.
      drawDesignedInside(ctx, design, look);
      if (look.condition === 'ruined' && (look.roofKind === 'logs' || look.roofKind === 'sod')) {
        fallenLogs(
          ctx,
          logGapsOf(design, seed),
          seed,
          look.roofKind === 'sod',
          onFloor(design, look),
        );
      }
    }
    if (showsRoof(settings) && !layered(settings)) {
      drawDesignedRoof(ctx, design, look, flag(settings, 'smoke'));
    }
    return;
  }
  const house = houseOf(ctx, settings, seed);
  shadow(house);
  if (!showsRoof(settings) || layered(settings)) {
    insideOf(house);
    return;
  }
  if (house.condition === 'ruined') {
    // The inside shows where the roof has fallen in.
    insideOf(house);
  }
  roofTop(house, settings);
}

/** The inside of a generated house, with the pieces of log fallen from its roof if it is a ruin roofed with logs. */
function insideOf(house: House): void {
  interior(house);
  const gaps = logGaps(house);
  if (gaps.length) {
    // On the floor, within the walls.
    const t = house.margin + house.walls.thickness * PX_PER_SQUARE;
    const a = house.at(t, t);
    const b = house.at(house.length - t, house.breadth - t);
    fallenLogs(
      house.ctx,
      gaps,
      house.seed,
      house.roofKind === 'sod',
      (p) =>
        p.x >= Math.min(a.x, b.x) &&
        p.x <= Math.max(a.x, b.x) &&
        p.y >= Math.min(a.y, b.y) &&
        p.y <= Math.max(a.y, b.y),
    );
  }
}

/** Whether a point of a designed building's picture lies on its floor, clear of its outer walls. */
function onFloor(design: BuildingDesign, look: RoofLook): (p: { x: number; y: number }) => boolean {
  const box = bounds(design)!;
  const half = PX_PER_SQUARE / 2;
  const t = look.walls.thickness * PX_PER_SQUARE;
  return (p) =>
    [
      [0, 0],
      [t, 0],
      [-t, 0],
      [0, t],
      [0, -t],
    ].every(([dx, dy]) =>
      inside(
        design,
        box.left + Math.floor((p.x + dx) / half),
        box.top + Math.floor((p.y + dy) / half),
      ),
    );
}

/** The building's roof alone, as it is drawn over the tokens. */
function drawRoof(ctx: CanvasRenderingContext2D, settings: Settings, seed: number): void {
  const design = designOf(settings);
  if (design) {
    drawDesignedRoof(ctx, design, lookOf(settings, seed), flag(settings, 'smoke'));
    return;
  }
  roofTop(houseOf(ctx, settings, seed), settings);
}

/** The roof with its chimneys, snow and smoke. */
function roofTop(house: House, settings: Settings): void {
  roof(house, flag(settings, 'snow'));
  chimneys(house, flag(settings, 'snow'));
  if (flag(settings, 'smoke') && house.condition !== 'ruined') {
    smoke(house);
  }
}

/** The house the settings describe, drawn on {@code ctx}. */
function houseOf(ctx: CanvasRenderingContext2D, settings: Settings, seed: number): House {
  return { ...houseShape(settings, seed), ctx, rand: random(seed) };
}

/** The house the settings describe, without anything to draw it on. */
function houseShape(settings: Settings, seed: number): HouseShape {
  const w = numberSetting(BUILDINGS, 'width', settings) * PX_PER_SQUARE;
  const h = numberSetting(BUILDINGS, 'height', settings) * PX_PER_SQUARE;
  const across = w >= h;
  return {
    w,
    h,
    length: across ? w : h,
    breadth: across ? h : w,
    at: (u, v) => (across ? { x: u, y: v } : { x: v, y: u }),
    margin: PX_PER_SQUARE * 0.12,
    walls: wallsOf(settings),
    roof: roofOf(settings),
    roofKind: roofKey(settings),
    roofShape: roofShapeOf(settings),
    condition: conditionOf(settings),
    chimneys: chimneysOf(settings),
    seed,
    ink: Math.max(1.5, PX_PER_SQUARE * 0.02),
  };
}

/**
 * The generated house as a design to change in the building designer: its rectangle (in whole squares), its door
 * and its windows where the picture has them, and a hearth under each chimney.
 */
export function designFromGenerated(settings: Settings, seed: number): BuildingDesign {
  const house = houseShape(settings, seed);
  const plan = floorPlan(house);
  const halves = (px: number) => Math.round(px / (PX_PER_SQUARE / 2));
  const columns = Math.round(house.w / PX_PER_SQUARE);
  const rows = Math.round(house.h / PX_PER_SQUARE);
  const along = (house.w >= house.h ? columns : rows) * 2;
  const across = (house.w >= house.h ? rows : columns) * 2;
  // From the house's own coordinates (along its ridge, across it), in half squares, to the design's.
  const line = (from: number, to: number, side: number, kind: OpeningKind): Opening => {
    const a = Math.max(0, Math.min(along - 1, from));
    const b = Math.max(a + 1, Math.min(along, to));
    return house.w >= house.h
      ? { x1: a, y1: side, x2: b, y2: side, kind }
      : { x1: side, y1: a, x2: side, y2: b, kind };
  };
  const door = halves(plan.door.u);
  const openings = [
    ...plan.windows.map((w) =>
      line(halves(w.u) - 1, halves(w.u) + 1, w.side === 'back' ? 0 : across, 'WINDOW'),
    ),
    line(door, door + 2, across, 'DOOR'),
  ];
  // Each hearth a square against its chimney's wall, centered on the chimney along it.
  const hearths = chimneySpots(house).map((spot) => {
    const middle = (px: number, size: number) => Math.max(0, Math.min(size - 2, halves(px) - 1));
    const a = spot.side === 'start' ? 0 : spot.side === 'end' ? along - 2 : middle(spot.u, along);
    const b =
      spot.side === 'back' ? 0 : spot.side === 'front' ? across - 2 : middle(spot.v, across);
    return house.w >= house.h ? { x: a, y: b } : { x: b, y: a };
  });
  return rectangle(Math.max(1, columns), Math.max(1, rows), openings, hearths);
}
