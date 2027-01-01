import type { Piece } from './road-lines';

/** Triangles to draw lines with: the corners' coordinates, x and y in turn, and the corners of each triangle. */
export interface LineShapes {
  readonly positions: Float32Array<ArrayBuffer>;
  readonly indices: Uint32Array<ArrayBuffer>;
}

/** How many corners the dot has that rounds off the lines' ends. */
const DOT_CORNERS = 12;
/** Ends less than this part of a board pixel from each other are the same. */
const SAME_END = 1 / 4;
/** More than any end is from the board's corner, in those parts. */
const FAR = 2 ** 21;

/**
 * The shapes of straight lines, {@code width} wide: a rectangle each, and with {@code round} a dot at each end, one for
 * all the lines that meet there. A map may have hundreds of thousands, most of them meeting others at both ends: with an
 * end of its own for each line, as Pixi draws them, those would take gigabytes.
 */
export function lineShapes(lines: readonly Piece[], width: number, round: boolean): LineShapes {
  const half = width / 2;
  const ends = round ? distinctEnds(lines) : [];
  const positions = new Float32Array(2 * (4 * lines.length + DOT_CORNERS * ends.length));
  const indices = new Uint32Array(3 * (2 * lines.length + (DOT_CORNERS - 2) * ends.length));
  let at = 0;
  let index = 0;
  const corner = (x: number, y: number) => {
    positions[at++] = x;
    positions[at++] = y;
  };
  /** The triangles of a shape without dents, whose corners come next. */
  const fan = (corners: number) => {
    const first = at / 2;
    for (let i = 2; i < corners; i++) {
      indices[index++] = first;
      indices[index++] = first + i - 1;
      indices[index++] = first + i;
    }
  };
  for (const [from, to] of lines) {
    const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    const acrossX = (-(to.y - from.y) / length) * half;
    const acrossY = ((to.x - from.x) / length) * half;
    fan(4);
    corner(from.x + acrossX, from.y + acrossY);
    corner(to.x + acrossX, to.y + acrossY);
    corner(to.x - acrossX, to.y - acrossY);
    corner(from.x - acrossX, from.y - acrossY);
  }
  for (const { x, y } of ends) {
    fan(DOT_CORNERS);
    for (let i = 0; i < DOT_CORNERS; i++) {
      const angle = (2 * Math.PI * i) / DOT_CORNERS;
      corner(x + Math.cos(angle) * half, y + Math.sin(angle) * half);
    }
  }
  return { positions, indices };
}

function distinctEnds(lines: readonly Piece[]): Piece[0][] {
  const ends = new Map<number, Piece[0]>();
  for (const line of lines) {
    for (const end of line) {
      ends.set(Math.round(end.x / SAME_END) * FAR + Math.round(end.y / SAME_END), end);
    }
  }
  return [...ends.values()];
}
