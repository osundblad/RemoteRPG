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
    return bitAt(bits, row * cols + col);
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
  };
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

/** Whether a bit of an array of {@link decodeBits} is set; false past its end. */
export function bitAt(bits: Uint8Array, index: number): boolean {
  return ((bits[index >> 3] ?? 0) & (1 << (index & 7))) !== 0;
}
