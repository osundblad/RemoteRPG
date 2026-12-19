import { MapInfo, MapObject, PlacementArea, Token, TokenType } from '../core/models';
import { Hex, hexCentre, hexCorners, hexesIn, hexFootprint, hexSpot } from '../core/hexes';
import { footprintSquares, sizeOf } from '../core/token-size';
import { SQUARE_PX } from './board-growth';
import { Spot } from './free-spots';

/** What a placement area is for: new PCs, new NPCs or new objects. */
export type PlacementKind = 'pc' | 'npc' | 'object';

/** The kinds in the order they are drawn and edited. */
export const PLACEMENT_KINDS: readonly PlacementKind[] = ['pc', 'npc', 'object'];

/** What each kind of area is called, on the board and in notices. */
export const PLACEMENT_NAMES: Record<PlacementKind, string> = {
  pc: 'PCs',
  npc: 'NPCs',
  object: 'Objects',
};

/** The three placement areas of a map, as they apply now. */
export type PlacementAreas = Record<PlacementKind, PlacementArea>;

/** The part of a map that is board: from its origin, its width and height. */
type Board = Pick<MapInfo, 'originX' | 'originY' | 'worldWidth' | 'worldHeight'>;

/** How many squares high the default areas are. */
const DEFAULT_ROWS = 2;
/** How many squares wide the default PC area is. */
const DEFAULT_PC_COLS = 8;
/** Below this many squares across, the NPC and object areas each take the whole width rather than half. */
const HALF_WIDTH_FROM = 16;
/** How far beyond its area the search for a free place goes, in rows, before it gives up and stacks. */
const MAX_SPILL_ROWS = 60;

/**
 * The areas a map starts with: PCs in the top left corner (8 by 2 squares), NPCs along the bottom left and objects
 * along the bottom right (2 squares high, half the board wide each). On a board under 16 squares across the NPC and
 * object areas each take the whole width, and so lie on top of each other.
 */
export function defaultAreas(board: Board): PlacementAreas {
  const cols = Math.max(1, Math.floor(board.worldWidth / SQUARE_PX));
  const rows = Math.max(1, Math.floor(board.worldHeight / SQUARE_PX));
  const high = Math.min(DEFAULT_ROWS, rows);
  const bottom = board.originY + (rows - high) * SQUARE_PX;
  const half = cols >= HALF_WIDTH_FROM ? Math.floor(cols / 2) : cols;
  return {
    pc: {
      x: board.originX,
      y: board.originY,
      width: Math.min(DEFAULT_PC_COLS, cols) * SQUARE_PX,
      height: high * SQUARE_PX,
    },
    npc: { x: board.originX, y: bottom, width: half * SQUARE_PX, height: high * SQUARE_PX },
    object:
      cols >= HALF_WIDTH_FROM
        ? {
            x: board.originX + half * SQUARE_PX,
            y: bottom,
            width: (cols - half) * SQUARE_PX,
            height: high * SQUARE_PX,
          }
        : { x: board.originX, y: bottom, width: cols * SQUARE_PX, height: high * SQUARE_PX },
  };
}

/**
 * The areas that apply on the map: its own where the GM set them, else the defaults, kept on the board (an area larger
 * than the board shrinks to it, one beyond its edge moves inside).
 */
export function placementAreas(map: MapInfo): PlacementAreas {
  const defaults = defaultAreas(map);
  const own: Record<PlacementKind, PlacementArea | null | undefined> = {
    pc: map.pcArea,
    npc: map.npcArea,
    object: map.objectArea,
  };
  const areas = {} as PlacementAreas;
  for (const kind of PLACEMENT_KINDS) {
    areas[kind] = onBoard(own[kind] ?? defaults[kind], map);
  }
  return areas;
}

/** The area, moved and if need be shrunk so that it lies on the board. */
export function onBoard(area: PlacementArea, board: Board): PlacementArea {
  const width = Math.min(area.width, board.worldWidth);
  const height = Math.min(area.height, board.worldHeight);
  return {
    x: clamp(area.x, board.originX, board.originX + board.worldWidth - width),
    y: clamp(area.y, board.originY, board.originY + board.worldHeight - height),
    width,
    height,
  };
}

/** The area for a new PC or NPC. */
export function tokenKind(type: TokenType): PlacementKind {
  return type === 'PC' ? 'pc' : 'npc';
}

/** A rectangle in board pixels. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The squares a token stands on (its footprint), around its centre. */
export function tokenRect(token: Pick<Token, 'x' | 'y' | 'size'>): Rect {
  const width = footprintSquares(sizeOf(token)) * SQUARE_PX;
  return { x: token.x - width / 2, y: token.y - width / 2, width, height: width };
}

/** The squares a token of this size takes, to put it down: a ½ token still takes its one square. */
export function tokenFootprint(size: number | null | undefined): Footprint {
  const across = footprintSquares(size ?? 1);
  return { width: across, height: across };
}

/** The box an object covers, turned as it is, around its centre. */
export function objectRect(o: Pick<MapObject, 'x' | 'y' | 'width' | 'height' | 'rotation'>): Rect {
  const turn = (o.rotation * Math.PI) / 180;
  const cos = Math.abs(Math.cos(turn));
  const sin = Math.abs(Math.sin(turn));
  const width = (o.width * cos + o.height * sin) * SQUARE_PX;
  const height = (o.width * sin + o.height * cos) * SQUARE_PX;
  return { x: o.x - width / 2, y: o.y - height / 2, width, height };
}

/** A thing to put down, in squares across and down (fractions allowed). */
export interface Footprint {
  width: number;
  height: number;
}

/**
 * Where to put new things in an area: for each, the centre of the first free place, filling the area's rows from the
 * top, left to right, a square at a time. Nothing lands on what is there ({@code occupied}) or on what was placed
 * before it. A full area spills over into the rows next to it, towards the middle of the board (below an area in the
 * top half, above one in the bottom half), as far as the board goes; past that, what is left goes to the area's corner.
 */
export function areaSpots(
  area: PlacementArea,
  board: Board,
  footprints: readonly Footprint[],
  occupied: readonly Rect[],
): Spot[] {
  const taken = [...occupied];
  const cols = Math.max(1, Math.round(area.width / SQUARE_PX));
  const rows = Math.max(1, Math.round(area.height / SQUARE_PX));
  const towardsMiddle = area.y + area.height / 2 > board.originY + board.worldHeight / 2 ? -1 : 1;
  const rowOrder: number[] = [];
  for (let r = 0; r < rows; r++) {
    rowOrder.push(r);
  }
  for (let n = 1; n <= MAX_SPILL_ROWS; n++) {
    rowOrder.push(towardsMiddle > 0 ? rows - 1 + n : -n);
  }
  return footprints.map((footprint) => {
    const width = footprint.width * SQUARE_PX;
    const height = footprint.height * SQUARE_PX;
    const lastCol = Math.max(0, cols - Math.ceil(footprint.width - 1e-9));
    for (const r of rowOrder) {
      const y = area.y + r * SQUARE_PX;
      if (y < board.originY || y + height > board.originY + board.worldHeight + 1e-6) {
        continue;
      }
      for (let c = 0; c <= lastCol; c++) {
        const rect = { x: area.x + c * SQUARE_PX, y, width, height };
        if (taken.every((t) => !overlaps(t, rect))) {
          taken.push(rect);
          return { x: rect.x + width / 2, y: rect.y + height / 2 };
        }
      }
    }
    return { x: area.x + width / 2, y: area.y + height / 2 };
  });
}

/**
 * Where new PCs or NPCs of these sizes go in an area on a hex map, as {@link areaSpots} on squares: in the middle of a
 * free hex inside it (a token of 2 or 4 where three free hexes meet), from the top row down, then spilling over
 * toward the middle of the board; never on a hex another token takes or off the board.
 */
export function areaHexSpots(
  area: PlacementArea,
  board: Board,
  sizes: readonly number[],
  tokens: readonly Pick<Token, 'x' | 'y' | 'size'>[],
  shape: 'HEX_FLAT' | 'HEX_POINTY',
): Spot[] {
  const key = (hex: Hex) => `${hex.q},${hex.r}`;
  const taken = new Set(tokens.flatMap((t) => hexFootprint(shape, t.x, t.y, sizeOf(t)).map(key)));
  const towardsMiddle = area.y + area.height / 2 > board.originY + board.worldHeight / 2 ? -1 : 1;
  const spill = MAX_SPILL_ROWS * SQUARE_PX;
  const top = Math.max(board.originY, towardsMiddle > 0 ? area.y : area.y - spill);
  const bottom = Math.min(
    board.originY + board.worldHeight,
    towardsMiddle > 0 ? area.y + area.height + spill : area.y + area.height,
  );
  const searched = { x: area.x, y: top, width: area.width, height: bottom - top };
  const middles = hexesIn(shape, searched).map((hex) => hexCentre(shape, hex));
  const corners = [
    ...new Map(
      hexesIn(shape, searched)
        .flatMap((hex) => hexCorners(shape, hex))
        .filter((p) => p.x >= area.x && p.x <= area.x + area.width && p.y >= top && p.y <= bottom)
        .map((p) => [`${p.x},${p.y}`, p] as const),
    ).values(),
  ];
  // Inside the area first, top row first; then the rows beyond it, nearest first.
  const order = (p: Spot) => {
    const outside =
      p.y < area.y ? area.y - p.y : p.y > area.y + area.height ? p.y - area.y - area.height : 0;
    return [outside, p.y, p.x];
  };
  const sorted = (spots: Spot[]) =>
    spots.sort((a, b) => {
      const [ka, kb] = [order(a), order(b)];
      return ka[0] - kb[0] || ka[1] - kb[1] || ka[2] - kb[2];
    });
  const onBoardAll = (hexes: readonly Hex[]) =>
    hexes.every((hex) => {
      const c = hexCentre(shape, hex);
      return (
        c.x >= board.originX &&
        c.x <= board.originX + board.worldWidth &&
        c.y >= board.originY &&
        c.y <= board.originY + board.worldHeight
      );
    });
  const centres = sorted(middles);
  const meetings = sorted(corners);
  return sizes.map((size) => {
    const candidates = footprintSquares(size) % 2 === 0 ? meetings : centres;
    for (const spot of candidates) {
      const hexes = hexFootprint(shape, spot.x, spot.y, size);
      if (onBoardAll(hexes) && hexes.every((hex) => !taken.has(key(hex)))) {
        hexes.forEach((hex) => taken.add(key(hex)));
        return { x: spot.x, y: spot.y };
      }
    }
    return hexSpot(shape, area.x + area.width / 2, area.y + area.height / 2, size);
  });
}

/** The widest row of a block, and the space between its things, in squares: as ObjectImportService.layOut has them. */
const BLOCK_ROW = 12;
const BLOCK_GAP = 0.5;

/**
 * How large the block is, in squares, that the server lays imported objects out in: rows from the left, a new one when
 * the next object would make it too wide (see ObjectImportService.layOut, which this must follow).
 */
export function blockSize(footprints: readonly Footprint[]): Footprint {
  const rows: Footprint[] = [];
  for (const { width, height } of footprints) {
    const row = rows.at(-1);
    if (row && row.width + BLOCK_GAP + width <= BLOCK_ROW) {
      row.width += BLOCK_GAP + width;
      row.height = Math.max(row.height, height);
    } else {
      rows.push({ width, height });
    }
  }
  return {
    width: Math.max(0, ...rows.map((row) => row.width)),
    height:
      rows.reduce((sum, row) => sum + row.height, 0) + BLOCK_GAP * Math.max(0, rows.length - 1),
  };
}

/**
 * Where to put a whole block of objects (see {@link blockSize}): the top left corner of the first place free of what is
 * there, found as {@link areaSpots} finds one, in the area made wide enough for the block where the board is.
 */
export function blockSpot(
  area: PlacementArea,
  board: Board,
  footprints: readonly Footprint[],
  occupied: readonly Rect[],
): Spot {
  const block = blockSize(footprints);
  const width = Math.ceil(block.width) * SQUARE_PX;
  const wide = onBoard({ ...area, width: Math.max(area.width, width) }, board);
  const [middle] = areaSpots(wide, board, [block], occupied);
  return {
    x: middle.x - (block.width * SQUARE_PX) / 2,
    y: middle.y - (block.height * SQUARE_PX) / 2,
  };
}

/** Whether two rectangles share more than an edge. */
export function overlaps(a: Rect, b: Rect): boolean {
  const e = 0.5;
  return (
    a.x < b.x + b.width - e &&
    b.x < a.x + a.width - e &&
    a.y < b.y + b.height - e &&
    b.y < a.y + a.height - e
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
