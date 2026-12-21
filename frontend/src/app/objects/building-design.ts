import { wallPieceAt } from '../board/geometry';

/**
 * A building drawn in the building designer: its footprint, painted square by square, the walls inside it that divide
 * it into rooms, the doors, windows and openings in its walls, its hearths, and the floor of each room. All of it lies in a
 * workspace of {@link WORKSPACE} by {@link WORKSPACE} squares, on the grid of half squares that walls snap to on the
 * map too. The outer walls are not drawn: they run round the footprint. Kept as JSON in the Buildings generator's
 * "design" setting (see {@link parseDesign}).
 */
export interface BuildingDesign {
  v: 1;
  /**
   * A letter per half square of the workspace, row by row from the top left: '.' outside the building, or the floor
   * of the room it is in (see {@link FLOORS}).
   */
  cells: string;
  /** The inner walls, along lines between half squares inside the building. */
  walls: GridLine[];
  /** Doors, windows, secret doors and openings, each along a wall: an inner one or one round the footprint. */
  openings: Opening[];
  /**
   * The hearths, each a block of masonry a square across with a chimney above it, standing anywhere inside the
   * building: against a wall, in a room, or across an inner wall with a fire on either side. They do not join the
   * rooms they stand between.
   */
  hearths: Hearth[];
}

/** Squares across the workspace, and down it: the largest building the designer makes. */
export const WORKSPACE = 16;
/** Half squares across the workspace. */
export const HALVES = WORKSPACE * 2;

/** A room's floor: like the walls (planks in wood, flagstones in stone), or chosen. */
export type Floor = 'a' | 'p' | 'f' | 'c' | 'd';

export const FLOORS: Record<Floor, string> = {
  a: 'As the walls',
  p: 'Planks',
  f: 'Flagstones',
  c: 'Carpet',
  d: 'Earth',
};

export type OpeningKind = 'DOOR' | 'WINDOW' | 'SECRET_DOOR' | 'OPENING';

/**
 * A straight line along the grid of half squares, from (x1, y1) to (x2, y2) in half squares from the workspace's top
 * left corner: across (y1 = y2) or down (x1 = x2), its first end the left or top one, never empty.
 */
export interface GridLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface Opening extends GridLine {
  kind: OpeningKind;
}

/** A hearth: its top left corner, in half squares; it covers two half squares across and two down from there. */
export interface Hearth {
  x: number;
  y: number;
}

/** A way out of a hearth, one of its four sides: a unit step left, right, up or down. */
export interface Side {
  x: number;
  y: number;
}

/** A stretch of the outer wall: where it runs, and the way into the building from it (a unit step). */
export interface OutlineRun {
  line: GridLine;
  inward: { x: number; y: number };
}

/** A building with nothing in it yet. */
export function emptyDesign(): BuildingDesign {
  return { v: 1, cells: '.'.repeat(HALVES * HALVES), walls: [], openings: [], hearths: [] };
}

/** Whether the half square at column {@code x}, row {@code y} is in the building; outside the workspace it is not. */
export function inside(design: BuildingDesign, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < HALVES && y < HALVES && design.cells[y * HALVES + x] !== '.';
}

/** The floor of the half square, or null outside the building. */
export function floorAt(design: BuildingDesign, x: number, y: number): Floor | null {
  return inside(design, x, y) ? (design.cells[y * HALVES + x] as Floor) : null;
}

/** The half squares the building covers, as a box: [left, right) and [top, bottom), or null when it is empty. */
export function bounds(
  design: BuildingDesign,
): { left: number; top: number; right: number; bottom: number } | null {
  let left = HALVES;
  let top = HALVES;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < HALVES; y++) {
    for (let x = 0; x < HALVES; x++) {
      if (inside(design, x, y)) {
        left = Math.min(left, x);
        right = Math.max(right, x + 1);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y + 1);
      }
    }
  }
  return right < 0 ? null : { left, top, right, bottom };
}

// ---- edges ----

/** A unit edge of the grid: 'h' runs from (x, y) one half square right, 'v' from (x, y) one half square down. */
type Edge = `${'h' | 'v'}:${number}:${number}`;

const edge = (dir: 'h' | 'v', x: number, y: number): Edge => `${dir}:${x}:${y}`;

function parseEdge(e: Edge): { dir: 'h' | 'v'; x: number; y: number } {
  const [dir, x, y] = e.split(':');
  return { dir: dir as 'h' | 'v', x: Number(x), y: Number(y) };
}

/** The unit edges of a line. */
function edgesOf(line: GridLine): Edge[] {
  const result: Edge[] = [];
  if (line.y1 === line.y2) {
    for (let x = line.x1; x < line.x2; x++) {
      result.push(edge('h', x, line.y1));
    }
  } else {
    for (let y = line.y1; y < line.y2; y++) {
      result.push(edge('v', line.x1, y));
    }
  }
  return result;
}

/** The half squares on either side of an edge: above and below it, or left and right of it. */
function sides(e: Edge): [{ x: number; y: number }, { x: number; y: number }] {
  const { dir, x, y } = parseEdge(e);
  return dir === 'h'
    ? [
        { x, y: y - 1 },
        { x, y },
      ]
    : [
        { x: x - 1, y },
        { x, y },
      ];
}

/** Every edge between two half squares of the building, or between the building and the outside. */
function allEdges(design: BuildingDesign): { interior: Set<Edge>; outline: Map<Edge, -1 | 1> } {
  const interior = new Set<Edge>();
  // For an outline edge: -1 when the building lies above or left of it, 1 when below or right.
  const outline = new Map<Edge, -1 | 1>();
  for (let y = 0; y <= HALVES; y++) {
    for (let x = 0; x <= HALVES; x++) {
      for (const dir of ['h', 'v'] as const) {
        if ((dir === 'h' && x === HALVES) || (dir === 'v' && y === HALVES)) {
          continue;
        }
        const e = edge(dir, x, y);
        const [a, b] = sides(e);
        const inA = inside(design, a.x, a.y);
        const inB = inside(design, b.x, b.y);
        if (inA && inB) {
          interior.add(e);
        } else if (inA !== inB) {
          outline.set(e, inA ? -1 : 1);
        }
      }
    }
  }
  return { interior, outline };
}

/** The edges merged into the longest lines they make, across ones first, each line from top to bottom. */
function merge(edges: Iterable<Edge>): GridLine[] {
  const across = new Map<number, number[]>();
  const down = new Map<number, number[]>();
  for (const e of edges) {
    const { dir, x, y } = parseEdge(e);
    if (dir === 'h') {
      across.set(y, [...(across.get(y) ?? []), x]);
    } else {
      down.set(x, [...(down.get(x) ?? []), y]);
    }
  }
  const lines: GridLine[] = [];
  const runs = (starts: number[], make: (from: number, to: number) => GridLine) => {
    const sorted = [...new Set(starts)].sort((a, b) => a - b);
    let from = sorted[0];
    for (let i = 1; i <= sorted.length; i++) {
      if (i === sorted.length || sorted[i] !== sorted[i - 1] + 1) {
        lines.push(make(from, sorted[i - 1] + 1));
        from = sorted[i];
      }
    }
  };
  [...across.keys()]
    .sort((a, b) => a - b)
    .forEach((y) => runs(across.get(y)!, (a, b) => ({ x1: a, y1: y, x2: b, y2: y })));
  [...down.keys()]
    .sort((a, b) => a - b)
    .forEach((x) => runs(down.get(x)!, (a, b) => ({ x1: x, y1: a, x2: x, y2: b })));
  return lines;
}

/** The half squares a hearth covers, as indexes ({@code y * HALVES + x}). */
function hearthCells(hearth: Hearth): number[] {
  const { x, y } = hearth;
  return [y * HALVES + x, y * HALVES + x + 1, (y + 1) * HALVES + x, (y + 1) * HALVES + x + 1];
}

/**
 * The design tidied: inner walls only where the building is on both sides, merged into the longest lines they make;
 * hearths only inside the building, a later one taking the place of any it overlaps; doors, windows and openings only
 * along walls (inner or outer) and not against or through a hearth, a later one taking the place of any it overlaps.
 */
export function normalized(design: BuildingDesign): BuildingDesign {
  const { interior, outline } = allEdges(design);
  const walls = new Set(design.walls.flatMap(edgesOf).filter((e) => interior.has(e)));
  const hearths: Hearth[] = [];
  for (const hearth of design.hearths ?? []) {
    const cells = hearthCells(hearth);
    if (!cells.every((i) => inside(design, i % HALVES, Math.floor(i / HALVES)))) {
      continue;
    }
    const taken = new Set(cells);
    for (let i = hearths.length - 1; i >= 0; i--) {
      if (hearthCells(hearths[i]).some((c) => taken.has(c))) {
        hearths.splice(i, 1);
      }
    }
    hearths.push({ x: hearth.x, y: hearth.y });
  }
  const masonry = new Set(hearths.flatMap(hearthCells));
  const againstHearth = (e: Edge) =>
    sides(e).some((c) => c.x >= 0 && c.y >= 0 && masonry.has(c.y * HALVES + c.x));
  const kept: Opening[] = [];
  for (const opening of design.openings) {
    const edges = edgesOf(opening);
    if (
      edges.length === 0 ||
      !edges.every((e) => walls.has(e) || outline.has(e)) ||
      edges.some(againstHearth)
    ) {
      continue;
    }
    const taken = new Set(edges);
    for (let i = kept.length - 1; i >= 0; i--) {
      if (edgesOf(kept[i]).some((e) => taken.has(e))) {
        kept.splice(i, 1);
      }
    }
    kept.push(opening);
  }
  return { v: 1, cells: design.cells, walls: merge(walls), openings: kept, hearths };
}

/** The inner walls merged into lines, without the openings in them (see {@link normalized}). */
export function innerWalls(design: BuildingDesign): GridLine[] {
  return normalized(design).walls;
}

/**
 * The outer walls round the footprint, as straight stretches, each with the way into the building; a stretch ends
 * where the footprint turns.
 */
export function outline(design: BuildingDesign): OutlineRun[] {
  const { outline: edges } = allEdges(design);
  const result: OutlineRun[] = [];
  for (const side of [-1, 1] as const) {
    const these = [...edges].filter(([, s]) => s === side).map(([e]) => e);
    for (const line of merge(these)) {
      const across = line.y1 === line.y2;
      // The building lies above or left of the edge (-1), or below or right of it (1).
      result.push({ line, inward: across ? { x: 0, y: side } : { x: side, y: 0 } });
    }
  }
  return result;
}

/**
 * At each end of a stretch of the outer wall, whether the footprint turns inward there (an inside corner, as in an L)
 * rather than outward: the half square just past the end, on the building's side, is in it.
 */
export function insideCorners(design: BuildingDesign, run: OutlineRun): [boolean, boolean] {
  const { line, inward } = run;
  const across = line.y1 === line.y2;
  if (across) {
    const y = inward.y > 0 ? line.y1 : line.y1 - 1;
    return [inside(design, line.x1 - 1, y), inside(design, line.x2, y)];
  }
  const x = inward.x > 0 ? line.x1 : line.x1 - 1;
  return [inside(design, x, line.y1 - 1), inside(design, x, line.y2)];
}

// ---- changes ----

/** The design with the square (whole squares: column and row of the workspace) put in the building, or taken out. */
export function setSquare(
  design: BuildingDesign,
  column: number,
  row: number,
  isInside: boolean,
  floor: Floor = 'a',
): BuildingDesign {
  if (column < 0 || row < 0 || column >= WORKSPACE || row >= WORKSPACE) {
    return design;
  }
  const cells = design.cells.split('');
  for (const [dx, dy] of [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ]) {
    const i = (row * 2 + dy) * HALVES + column * 2 + dx;
    cells[i] = isInside ? (cells[i] === '.' ? floor : cells[i]) : '.';
  }
  return normalized({ ...design, cells: cells.join('') });
}

/** The line from {@code a} towards {@code b}, kept across or down, whichever way {@code b} lies further; null if empty. */
export function straightLine(
  a: { x: number; y: number },
  b: { x: number; y: number },
): GridLine | null {
  const across = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
  const line = across
    ? { x1: Math.min(a.x, b.x), y1: a.y, x2: Math.max(a.x, b.x), y2: a.y }
    : { x1: a.x, y1: Math.min(a.y, b.y), x2: a.x, y2: Math.max(a.y, b.y) };
  return line.x1 === line.x2 && line.y1 === line.y2 ? null : line;
}

/** The design with an inner wall along the line; only its stretches inside the building are kept. */
export function addWall(design: BuildingDesign, line: GridLine): BuildingDesign {
  return normalized({ ...design, walls: [...design.walls, line] });
}

/**
 * The design with a door, window, secret door or opening along the line, or null when the line does not run along
 * walls all the way.
 */
export function addOpening(
  design: BuildingDesign,
  line: GridLine,
  kind: OpeningKind,
): BuildingDesign | null {
  const next = normalized({ ...design, openings: [...design.openings, { ...line, kind }] });
  const added = next.openings.at(-1);
  return added && sameLine(added, line) && added.kind === kind ? next : null;
}

/** The hearth a square across centered on the corner of half squares nearest the point (in half squares). */
export function hearthAt(x: number, y: number): Hearth {
  return {
    x: Math.max(0, Math.min(HALVES - 2, Math.round(x) - 1)),
    y: Math.max(0, Math.min(HALVES - 2, Math.round(y) - 1)),
  };
}

/**
 * The design with the hearth added, in the place of any it overlaps and of the doors, windows and openings against
 * it; null when it does not lie wholly inside the building.
 */
export function addHearth(design: BuildingDesign, hearth: Hearth): BuildingDesign | null {
  const next = normalized({ ...design, hearths: [...design.hearths, hearth] });
  const added = next.hearths.at(-1);
  return added && added.x === hearth.x && added.y === hearth.y ? next : null;
}

/** The hearth covering the point (in half squares), if any. */
export function hearthUnder(design: BuildingDesign, x: number, y: number): Hearth | undefined {
  return design.hearths.find((h) => x >= h.x && x <= h.x + 2 && y >= h.y && y <= h.y + 2);
}

/** The order a hearth's fire is looked for in, when more than one side opens into its room: the front first. */
const FIRE_ORDER: readonly Side[] = [
  { x: 0, y: 1 },
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: -1 },
];

/**
 * The sides of the hearth with a fire, one for each room it stands in: a side that opens into that room (both its
 * half squares and the two just past them in it, with no wall between), backed if it can be (the side opposite does
 * not open into the same room). A hearth across an inner wall has a fire on either side; one where no side opens
 * into a room (as on a crossing of walls) has none.
 */
export function hearthFires(design: BuildingDesign, hearth: Hearth): Side[] {
  const roomOf = new Map<number, number>();
  rooms(design).forEach((room, r) => room.forEach((i) => roomOf.set(i, r)));
  const masonry = new Set(design.hearths.flatMap(hearthCells));
  const { x, y } = hearth;
  const roomAt = (cx: number, cy: number, ownHearth: boolean) =>
    inside(design, cx, cy) && (ownHearth || !masonry.has(cy * HALVES + cx))
      ? roomOf.get(cy * HALVES + cx)
      : undefined;
  // The room a side opens into: its two half squares in the hearth and the two past it, all in the one room.
  const opensInto = (side: Side): number | undefined => {
    const cells =
      side.x === 0
        ? [x, x + 1].flatMap((cx) => {
            const row = side.y > 0 ? y + 1 : y;
            return [roomAt(cx, row, true), roomAt(cx, row + side.y, false)];
          })
        : [y, y + 1].flatMap((cy) => {
            const column = side.x > 0 ? x + 1 : x;
            return [roomAt(column, cy, true), roomAt(column + side.x, cy, false)];
          });
    const room = cells[0];
    return room !== undefined && cells.every((c) => c === room) ? room : undefined;
  };
  const open = FIRE_ORDER.map((side) => ({ side, room: opensInto(side) }));
  const fires: Side[] = [];
  const own = [...new Set(hearthCells(hearth).map((i) => roomOf.get(i)))];
  for (const room of own) {
    const into = open.filter((o) => o.room === room && room !== undefined);
    const backed = into.find(
      (o) => !open.some((b) => b.side.x === -o.side.x && b.side.y === -o.side.y && b.room === room),
    );
    const chosen = backed ?? into[0];
    if (chosen) {
      fires.push(chosen.side);
    }
  }
  return fires;
}

const sameLine = (a: GridLine, b: GridLine) =>
  a.x1 === b.x1 && a.y1 === b.y1 && a.x2 === b.x2 && a.y2 === b.y2;

/** How near (in half squares) a press must be to a wall or opening to erase it. */
const ERASE_REACH = 0.4;

/**
 * The design without the hearth the point (in half squares) is on, or else without the door, window or opening nearest
 * it, or else without the inner wall nearest it: all of it, or with {@code piece} only its stretch between the walls
 * crossing or touching it. Unchanged when nothing is near.
 */
export function eraseAt(
  design: BuildingDesign,
  x: number,
  y: number,
  piece: boolean,
): BuildingDesign {
  const hearth = hearthUnder(design, x, y);
  if (hearth) {
    return normalized({ ...design, hearths: design.hearths.filter((h) => h !== hearth) });
  }
  const near = (line: GridLine) => distance(line, x, y) <= ERASE_REACH;
  const opening = nearest(design.openings.filter(near), x, y);
  if (opening) {
    return normalized({ ...design, openings: design.openings.filter((o) => o !== opening) });
  }
  const walls = innerWalls(design);
  const wall = nearest(walls.filter(near), x, y);
  if (!wall) {
    return design;
  }
  if (!piece) {
    return normalized({ ...design, walls: walls.filter((w) => w !== wall) });
  }
  // The board's own cut, at the board's scale (its tolerance is in board pixels): half squares of 35 pixels.
  const scale = (l: GridLine) => ({ x1: l.x1 * 35, y1: l.y1 * 35, x2: l.x2 * 35, y2: l.y2 * 35 });
  const others = [...walls.filter((w) => w !== wall), ...outline(design).map((r) => r.line)];
  const cut = wallPieceAt(scale(wall), others.map(scale), x * 35, y * 35);
  const round = (v: number) => Math.round(v / 35);
  const rest = [
    straightLine({ x: wall.x1, y: wall.y1 }, { x: round(cut.x1), y: round(cut.y1) }),
    straightLine({ x: round(cut.x2), y: round(cut.y2) }, { x: wall.x2, y: wall.y2 }),
  ].filter((l): l is GridLine => l !== null);
  return normalized({ ...design, walls: [...walls.filter((w) => w !== wall), ...rest] });
}

function distance(line: GridLine, x: number, y: number): number {
  const cx = Math.max(line.x1, Math.min(line.x2, x));
  const cy = Math.max(line.y1, Math.min(line.y2, y));
  return Math.hypot(x - cx, y - cy);
}

function nearest<T extends GridLine>(lines: T[], x: number, y: number): T | undefined {
  return lines.reduce<T | undefined>(
    (best, line) => (!best || distance(line, x, y) < distance(best, x, y) ? line : best),
    undefined,
  );
}

// ---- rooms ----

/**
 * The rooms: the half squares of the building that reach each other without crossing an inner wall, each room as the
 * indexes ({@code y * HALVES + x}) of its half squares, in the order of their first half square.
 */
export function rooms(design: BuildingDesign): number[][] {
  const walls = new Set(innerWalls(design).flatMap(edgesOf));
  const seen = new Set<number>();
  const result: number[][] = [];
  for (let start = 0; start < HALVES * HALVES; start++) {
    if (seen.has(start) || design.cells[start] === '.') {
      continue;
    }
    const room: number[] = [];
    const queue = [start];
    seen.add(start);
    while (queue.length > 0) {
      const i = queue.pop()!;
      room.push(i);
      const x = i % HALVES;
      const y = Math.floor(i / HALVES);
      const steps: [number, number, Edge][] = [
        [x + 1, y, edge('v', x + 1, y)],
        [x - 1, y, edge('v', x, y)],
        [x, y + 1, edge('h', x, y + 1)],
        [x, y - 1, edge('h', x, y)],
      ];
      for (const [nx, ny, between] of steps) {
        const j = ny * HALVES + nx;
        if (inside(design, nx, ny) && !seen.has(j) && !walls.has(between)) {
          seen.add(j);
          queue.push(j);
        }
      }
    }
    result.push(room.sort((a, b) => a - b));
  }
  return result;
}

/** The design with the room the half square lies in given the floor; unchanged outside the building. */
export function fillFloor(
  design: BuildingDesign,
  x: number,
  y: number,
  floor: Floor,
): BuildingDesign {
  const room = rooms(design).find((r) => r.includes(y * HALVES + x));
  if (!room) {
    return design;
  }
  const cells = design.cells.split('');
  room.forEach((i) => (cells[i] = floor));
  return { ...design, cells: cells.join('') };
}

/**
 * A rectangular building of {@code columns} by {@code rows} squares in the middle of the workspace, with doors and
 * windows along the given lines and hearths at the given places (in half squares from the building's top left
 * corner).
 */
export function rectangle(
  columns: number,
  rows: number,
  openings: Opening[] = [],
  hearths: Hearth[] = [],
): BuildingDesign {
  const left = Math.floor((WORKSPACE - columns) / 2);
  const top = Math.floor((WORKSPACE - rows) / 2);
  let design = emptyDesign();
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      design = setSquare(design, left + column, top + row, true);
    }
  }
  const shifted = openings.map((o) => ({
    ...o,
    x1: o.x1 + left * 2,
    x2: o.x2 + left * 2,
    y1: o.y1 + top * 2,
    y2: o.y2 + top * 2,
  }));
  const placed = hearths.map((h) => ({ x: h.x + left * 2, y: h.y + top * 2 }));
  return normalized({ ...design, openings: shifted, hearths: placed });
}

// ---- stored as text ----

const OPENING_KINDS: readonly OpeningKind[] = ['DOOR', 'WINDOW', 'SECRET_DOOR', 'OPENING'];

/** The design as kept in the "design" setting. */
export function designText(design: BuildingDesign): string {
  return JSON.stringify(normalized(design));
}

/**
 * The design kept in the "design" setting, checked and tidied; null for no text, for anything that is not a design,
 * and for a design without a single square.
 */
export function parseDesign(text: unknown): BuildingDesign | null {
  if (typeof text !== 'string' || text === '') {
    return null;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const { v, cells, walls, openings, hearths } = raw as Record<string, unknown>;
  if (
    v !== 1 ||
    typeof cells !== 'string' ||
    cells.length !== HALVES * HALVES ||
    !/^[.apfcd]+$/.test(cells) ||
    !Array.isArray(walls) ||
    !Array.isArray(openings) ||
    (hearths !== undefined && !Array.isArray(hearths))
  ) {
    return null;
  }
  const lines = walls.filter(isGridLine);
  const doors = openings.filter(
    (o): o is Opening => isGridLine(o) && OPENING_KINDS.includes((o as Opening).kind),
  );
  // A design from before hearths has none.
  const places = ((hearths as unknown[] | undefined) ?? []).filter(isHearth);
  const design = normalized({ v: 1, cells, walls: lines, openings: doors, hearths: places });
  return bounds(design) ? design : null;
}

function isGridLine(value: unknown): value is GridLine {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const { x1, y1, x2, y2 } = value as Record<string, unknown>;
  const ok = [x1, y1, x2, y2].every(
    (n) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= HALVES,
  );
  return (
    ok &&
    ((y1 === y2 && (x1 as number) < (x2 as number)) ||
      (x1 === x2 && (y1 as number) < (y2 as number)))
  );
}

function isHearth(value: unknown): value is Hearth {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const { x, y } = value as Record<string, unknown>;
  return [x, y].every(
    (n) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= HALVES - 2,
  );
}
