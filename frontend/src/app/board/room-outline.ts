import type { MapObject, Wall } from '../core/models';
import { inPolygon, isFloor, MAX_FLOOR_CORNERS, signedArea, tidied } from './floor-geometry';
import type { Point2 } from './pinch';
import { GRID_SIZE } from './pixi/board-context';
import { WALL_SNAP } from './pixi/segment-points';

/** Wall ends nearer each other than this, or nearer a wall, meet: a tenth of a square. */
const GAP = GRID_SIZE / 10;
/** How many sides an object's disc is taken for. */
const DISC_SIDES = 24;

interface Line {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * The outline of the room around a point: the smallest shape that the walls around it close, doors and windows taken as
 * closed. Walls that end in the room, and what stands free in it, are no part of it. Where the walls alone close nothing,
 * the objects that block the view count as well. Null when the point is in no closed room.
 */
export function roomOutline(
  point: Point2,
  walls: readonly Pick<Wall, 'x1' | 'y1' | 'x2' | 'y2'>[],
  objects: readonly MapObject[] = [],
): Point2[] | null {
  const outline = enclosing(point, walls);
  if (outline) {
    return outline;
  }
  const sides = objects.filter((o) => o.blocksVision && o.visionLimit === null).flatMap(sidesOf);
  return sides.length ? enclosing(point, [...walls, ...sides]) : null;
}

function sidesOf(object: MapObject): Line[] {
  const radians = (object.rotation * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const w = (object.width * GRID_SIZE) / 2;
  const h = (object.height * GRID_SIZE) / 2;
  const local: Point2[] = object.round
    ? Array.from({ length: DISC_SIDES }, (_, i) => {
        const a = (2 * Math.PI * i) / DISC_SIDES;
        return { x: Math.cos(a) * w, y: Math.sin(a) * w };
      })
    : [
        { x: -w, y: -h },
        { x: w, y: -h },
        { x: w, y: h },
        { x: -w, y: h },
      ];
  const corners = local.map((p) => ({
    x: object.x + p.x * cos - p.y * sin,
    y: object.y + p.x * sin + p.y * cos,
  }));
  return corners.map((a, i) => {
    const b = corners[(i + 1) % corners.length];
    return { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
  });
}

/** Points, each standing for all those within {@link GAP} of it. */
class Nodes {
  readonly points: Point2[] = [];
  private readonly cells = new Map<string, number[]>();

  /** The point that stands for this one, made if there is none. */
  at(x: number, y: number): number {
    const cx = Math.floor(x / GAP);
    const cy = Math.floor(y / GAP);
    let best = -1;
    let nearest = GAP;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const id of this.cells.get(`${cx + dx},${cy + dy}`) ?? []) {
          const distance = Math.hypot(this.points[id].x - x, this.points[id].y - y);
          if (distance < nearest) {
            best = id;
            nearest = distance;
          }
        }
      }
    }
    if (best >= 0) {
      return best;
    }
    const id = this.points.push({ x, y }) - 1;
    const key = `${cx},${cy}`;
    this.cells.set(key, [...(this.cells.get(key) ?? []), id]);
    return id;
  }
}

function onGrid(x: number, y: number): boolean {
  return x % WALL_SNAP === 0 && y % WALL_SNAP === 0;
}

/** The smallest shape the lines close around the point. */
function enclosing(point: Point2, lines: readonly Line[]): Point2[] | null {
  const nodes = new Nodes();
  // Ends on the grid first, so that those just beside it are drawn onto it.
  const ends = lines.flatMap((l) => [
    { x: l.x1, y: l.y1 },
    { x: l.x2, y: l.y2 },
  ]);
  ends.filter((p) => onGrid(p.x, p.y)).forEach((p) => nodes.at(p.x, p.y));
  ends.forEach((p) => nodes.at(p.x, p.y));

  let links = cut(lines, nodes);
  for (;;) {
    const faces = facesOf(links, nodes.points);
    const bridges = faces.bridges;
    if (!bridges.size) {
      const around = faces.outlines
        .map((face) => face.map((id) => nodes.points[id]))
        .filter((polygon) => signedArea(polygon) > 0 && inPolygon(polygon, point))
        .sort((a, b) => signedArea(a) - signedArea(b));
      return around.length ? simplified(around[0]) : null;
    }
    links = links.filter((link) => !bridges.has(keyOf(link[0], link[1])));
  }
}

const keyOf = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);

/** The lines cut where they meet or cross, as pairs of nodes, each once. */
function cut(lines: readonly Line[], nodes: Nodes): [number, number][] {
  const cuts: { t: number; node: number }[][] = lines.map(() => []);
  lines.forEach((l, i) => {
    cuts[i].push({ t: 0, node: nodes.at(l.x1, l.y1) }, { t: 1, node: nodes.at(l.x2, l.y2) });
  });
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      if (apart(lines[i], lines[j])) {
        continue;
      }
      const crossing = crossingOf(lines[i], lines[j]);
      if (crossing) {
        const node = nodes.at(crossing.x, crossing.y);
        cuts[i].push({ t: crossing.t, node });
        cuts[j].push({ t: crossing.u, node });
      }
      touch(lines[i], cuts[i], lines[j], nodes);
      touch(lines[j], cuts[j], lines[i], nodes);
    }
  }
  const links = new Map<string, [number, number]>();
  for (const line of cuts) {
    line.sort((a, b) => a.t - b.t);
    for (let k = 0; k + 1 < line.length; k++) {
      const [a, b] = [line[k].node, line[k + 1].node];
      if (a !== b) {
        links.set(keyOf(a, b), [a, b]);
      }
    }
  }
  return [...links.values()];
}

/** Whether the boxes around two lines are too far apart for them to meet. */
function apart(a: Line, b: Line): boolean {
  return (
    Math.max(a.x1, a.x2) + GAP < Math.min(b.x1, b.x2) ||
    Math.max(b.x1, b.x2) + GAP < Math.min(a.x1, a.x2) ||
    Math.max(a.y1, a.y2) + GAP < Math.min(b.y1, b.y2) ||
    Math.max(b.y1, b.y2) + GAP < Math.min(a.y1, a.y2)
  );
}

function crossingOf(a: Line, b: Line): { x: number; y: number; t: number; u: number } | null {
  const dx = a.x2 - a.x1;
  const dy = a.y2 - a.y1;
  const ex = b.x2 - b.x1;
  const ey = b.y2 - b.y1;
  const denominator = dx * ey - dy * ex;
  if (Math.abs(denominator) < 1e-9) {
    return null; // side by side, or on one another: their ends touch
  }
  const t = ((b.x1 - a.x1) * ey - (b.y1 - a.y1) * ex) / denominator;
  const u = ((b.x1 - a.x1) * dy - (b.y1 - a.y1) * dx) / denominator;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { x: a.x1 + dx * t, y: a.y1 + dy * t, t, u } : null;
}

/** Cuts the line where an end of the other one lies on it, or nearly. */
function touch(line: Line, cuts: { t: number; node: number }[], other: Line, nodes: Nodes): void {
  const dx = line.x2 - line.x1;
  const dy = line.y2 - line.y1;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) {
    return;
  }
  for (const [x, y] of [
    [other.x1, other.y1],
    [other.x2, other.y2],
  ]) {
    const t = ((x - line.x1) * dx + (y - line.y1) * dy) / lengthSquared;
    if (t > 0 && t < 1 && Math.hypot(line.x1 + dx * t - x, line.y1 + dy * t - y) < GAP) {
      cuts.push({ t, node: nodes.at(x, y) });
    }
  }
}

/**
 * The outlines of the shapes that the links divide the board into, each walked with its inside on the same hand, and the
 * links with the same shape on both sides: those that lead nowhere, or join what stands free to the rest.
 */
function facesOf(
  links: readonly [number, number][],
  points: readonly Point2[],
): { outlines: number[][]; bridges: Set<string> } {
  const around = new Map<number, number[]>();
  for (const [a, b] of links) {
    around.set(a, [...(around.get(a) ?? []), b]);
    around.set(b, [...(around.get(b) ?? []), a]);
  }
  around.forEach((to, id) => {
    const angle = (n: number) => Math.atan2(points[n].y - points[id].y, points[n].x - points[id].x);
    to.sort((m, n) => angle(m) - angle(n));
  });
  const faceOf = new Map<string, number>();
  const outlines: number[][] = [];
  for (const [a, b] of links) {
    for (const [start, next] of [
      [a, b],
      [b, a],
    ]) {
      if (faceOf.has(`${start}>${next}`)) {
        continue;
      }
      const outline: number[] = [];
      let from = start;
      let to = next;
      while (!faceOf.has(`${from}>${to}`)) {
        faceOf.set(`${from}>${to}`, outlines.length);
        outline.push(from);
        // Out of the node by the link next to the one in by, always on the same hand.
        const out = around.get(to)!;
        const at = out.indexOf(from);
        const on = out[(at + out.length - 1) % out.length];
        from = to;
        to = on;
      }
      outlines.push(outline);
    }
  }
  const bridges = new Set(
    links
      .filter(([a, b]) => faceOf.get(`${a}>${b}`) === faceOf.get(`${b}>${a}`))
      .map(([a, b]) => keyOf(a, b)),
  );
  return { outlines, bridges };
}

/** The outline as a floor's corners, coarser when it has more than a floor may have; null if it is none even so. */
function simplified(outline: readonly Point2[]): Point2[] | null {
  const round = (v: number) => Math.round(v * 100) / 100;
  let polygon = tidied(outline.map((p) => ({ x: round(p.x), y: round(p.y) })));
  for (let tolerance = 1; polygon.length > MAX_FLOOR_CORNERS; tolerance *= 2) {
    polygon = tidied(
      polygon.filter((p, i) => {
        const before = polygon[(i + polygon.length - 1) % polygon.length];
        const after = polygon[(i + 1) % polygon.length];
        const length = Math.hypot(after.x - before.x, after.y - before.y) || 1;
        const off =
          Math.abs(
            (after.x - before.x) * (p.y - before.y) - (after.y - before.y) * (p.x - before.x),
          ) / length;
        return i % 2 === 0 || off > tolerance;
      }),
    );
  }
  return isFloor(polygon) ? polygon : null;
}
