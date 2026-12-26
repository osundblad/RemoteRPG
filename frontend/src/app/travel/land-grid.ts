import { Hex, HexShape, hexesWithin } from '../core/hexes';

/** A river runs along the side of a hex, a road from its middle to a neighbor's. */
export type LineKind = 'river' | 'road';

/** The directions of the neighbors whose sides are a hex's own; the server's, in the same order. */
export const DIRECTIONS: readonly Hex[] = [
  { q: 1, r: 0 },
  { q: 0, r: 1 },
  { q: -1, r: 1 },
];

/** The hexes of a travel map: their numbers and places. */
export class LandGrid {
  constructor(
    readonly shape: HexShape,
    readonly columns: number,
    readonly rows: number,
  ) {}

  get size(): number {
    return this.columns * this.rows;
  }

  /** The hex with the number, by its axial coordinates. */
  hex(index: number): Hex {
    const column = index % this.columns;
    const row = Math.floor(index / this.columns);
    return this.shape === 'HEX_FLAT'
      ? { q: row - Math.floor(column / 2), r: column }
      : { q: column - Math.floor(row / 2), r: row };
  }

  /** The number of the hex, or -1 when it is not on the map. */
  index({ q, r }: Hex): number {
    const along = q + Math.floor(r / 2);
    const [column, row] = this.shape === 'HEX_FLAT' ? [r, along] : [along, r];
    return column < 0 || row < 0 || column >= this.columns || row >= this.rows
      ? -1
      : row * this.columns + column;
  }

  /** The numbers of the hexes at most {@code steps} from one, itself among them, that are on the map. */
  around(index: number, steps: number): number[] {
    return hexesWithin(this.hex(index), steps)
      .map((hex) => this.index(hex))
      .filter((hex) => hex >= 0);
  }

  /** The number of the hex next to {@code index} in one of the {@link DIRECTIONS}, or -1 past the edge. */
  next(index: number, direction: number): number {
    const { q, r } = this.hex(index);
    const step = DIRECTIONS[direction];
    return this.index({ q: q + step.q, r: r + step.r });
  }

  /** The hex and the bit of its lines that what lies between two neighbors is kept in; null for no neighbors. */
  between(a: number, b: number, kind: LineKind): { index: number; bit: number } | null {
    for (const [from, to] of [
      [a, b],
      [b, a],
    ]) {
      const direction = DIRECTIONS.findIndex((_, d) => this.next(from, d) === to);
      if (direction >= 0) {
        return { index: from, bit: 1 << (direction + (kind === 'road' ? 3 : 0)) };
      }
    }
    return null;
  }
}
