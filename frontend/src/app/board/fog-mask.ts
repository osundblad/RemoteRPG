import { Fog } from '../core/models';

/** Decoded fog bitmaps, with cell lookups in board pixel coordinates. */
export class FogMask {
  private readonly visibleBits: Uint8Array;
  private readonly exploredBits: Uint8Array;

  constructor(readonly fog: Fog) {
    this.visibleBits = decodeBits(fog.visible);
    this.exploredBits = decodeBits(fog.explored);
  }

  isVisibleCell(col: number, row: number): boolean {
    return this.bit(this.visibleBits, col, row);
  }

  isExploredCell(col: number, row: number): boolean {
    return this.bit(this.exploredBits, col, row);
  }

  /** Whether the PCs see this board position right now. */
  isVisibleAt(x: number, y: number): boolean {
    const { originX, originY, cellSize } = this.fog;
    return this.isVisibleCell(
      Math.floor((x - originX) / cellSize),
      Math.floor((y - originY) / cellSize),
    );
  }

  /** Whether the PCs have ever seen this board position. */
  isExploredAt(x: number, y: number): boolean {
    const { originX, originY, cellSize } = this.fog;
    return this.isExploredCell(
      Math.floor((x - originX) / cellSize),
      Math.floor((y - originY) / cellSize),
    );
  }

  private bit(bits: Uint8Array, col: number, row: number): boolean {
    const { cols, rows } = this.fog;
    if (col < 0 || col >= cols || row < 0 || row >= rows) {
      return false;
    }
    const index = row * cols + col;
    return ((bits[index >> 3] ?? 0) & (1 << (index & 7))) !== 0;
  }
}

/** The size of a cell of {@link unexploredFog}: a square of the board's grid. */
const UNEXPLORED_CELL = 70;

/**
 * The fog of a map whose fog of war is on but not worked out yet (no Update FoW so far): nothing seen or explored, over
 * the whole board. The GM's board shows it dimmed, as the players see none of it.
 */
export function unexploredFog(map: {
  originX: number;
  originY: number;
  worldWidth: number;
  worldHeight: number;
}): Fog {
  return {
    originX: map.originX,
    originY: map.originY,
    cellSize: UNEXPLORED_CELL,
    cols: Math.max(1, Math.ceil(map.worldWidth / UNEXPLORED_CELL)),
    rows: Math.max(1, Math.ceil(map.worldHeight / UNEXPLORED_CELL)),
    visible: '',
    explored: '',
    sight: '',
  };
}

/** One PC's field of vision: the polygon it sees, cut off by the circle of its radius. */
export interface Sight {
  x: number;
  y: number;
  radius: number;
  /** Flat list x0, y0, x1, y1, ... in board pixels. */
  polygon: Float32Array;
}

/**
 * Big-endian 32-bit floats, Base64 encoded: for each PC its x, y, radius and point count, followed by that many
 * x, y pairs.
 */
export function decodeSights(base64: string): Sight[] {
  const bytes = decodeBits(base64);
  const view = new DataView(bytes.buffer);
  const sights: Sight[] = [];
  let offset = 0;
  while (offset + 16 <= bytes.length) {
    const x = view.getFloat32(offset);
    const y = view.getFloat32(offset + 4);
    const radius = view.getFloat32(offset + 8);
    const count = view.getFloat32(offset + 12);
    offset += 16;
    const polygon = new Float32Array(count * 2);
    for (let i = 0; i < polygon.length && offset + 4 <= bytes.length; i++, offset += 4) {
      polygon[i] = view.getFloat32(offset);
    }
    sights.push({ x, y, radius, polygon });
  }
  return sights;
}

/** A polygon as {@link Glow.polygon}: big-endian 32-bit floats, Base64 encoded, x and y of each corner. */
export function decodePolygon(base64: string): Float32Array {
  const bytes = decodeBits(base64);
  const view = new DataView(bytes.buffer);
  const polygon = new Float32Array(bytes.length >> 2);
  for (let i = 0; i < polygon.length; i++) {
    polygon[i] = view.getFloat32(i * 4);
  }
  return polygon;
}

/** Little-endian bit array, as produced by java.util.BitSet#toByteArray and Base64 encoded. */
export function decodeBits(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
