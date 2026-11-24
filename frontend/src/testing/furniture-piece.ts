import { BED_KINDS } from '../app/objects/beds';
import { CHAIR_KINDS } from '../app/objects/chairs';
import { Settings } from '../app/objects/object-generator';

/** The Furniture tab's settings that pick a piece: its kind and, for a chair or a bed, its type. */
export function furniturePiece(piece: string): Settings {
  return piece in CHAIR_KINDS
    ? { kind: 'chair', chairType: piece }
    : piece in BED_KINDS
      ? { kind: 'bed', bedType: piece }
      : { kind: piece };
}
