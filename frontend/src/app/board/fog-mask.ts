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
    return this.isVisibleCell(Math.floor(x / this.fog.cellSize), Math.floor(y / this.fog.cellSize));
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

/** Little-endian bit array, as produced by java.util.BitSet#toByteArray and Base64 encoded. */
export function decodeBits(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
