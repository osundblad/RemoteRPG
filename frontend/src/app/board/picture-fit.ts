import { Bounds, SQUARE_PX } from './board-growth';

/**
 * How far past a square's edge a picture's edge may reach and still be taken as on it, in pixels, so a lined-up
 * picture gets no strip of board color; the server's {@code MapService.FIT_TOLERANCE}.
 */
export const FIT_TOLERANCE = 2;

/** A side of the board. */
export type BoardSide = 'left' | 'top' | 'right' | 'bottom';

/** A map's picture as it lies on the board: its natural size, its scale and where its top left corner is. */
export interface PictureOnBoard {
  width: number;
  height: number;
  scale: number;
  offsetX: number;
  offsetY: number;
}

/** Where the picture covers the board, in board pixels. */
export function pictureBounds(picture: PictureOnBoard): Bounds {
  return {
    minX: picture.offsetX,
    minY: picture.offsetY,
    maxX: picture.offsetX + picture.width * picture.scale,
    maxY: picture.offsetY + picture.height * picture.scale,
  };
}

/**
 * The board Fit the board to the picture makes, as the server works it out (`MapService.fitBoardToPicture`): the
 * whole squares just around the picture, a picture's edge at most {@link FIT_TOLERANCE} pixels past a square's taken as
 * on it; at least one square each way.
 */
export function fittedBoard(picture: PictureOnBoard): Bounds {
  const covered = pictureBounds(picture);
  const [minX, maxX] = fittedSide(covered.minX, covered.maxX);
  const [minY, maxY] = fittedSide(covered.minY, covered.maxY);
  return { minX, minY, maxX, maxY };
}

function fittedSide(start: number, end: number): [number, number] {
  const first = Math.floor((start + FIT_TOLERANCE) / SQUARE_PX);
  const last = Math.ceil((end - FIT_TOLERANCE) / SQUARE_PX);
  return [first * SQUARE_PX, Math.max(first + 1, last) * SQUARE_PX];
}

/** How the board and the picture do not match: where the board's edge cuts the picture off, and where it shows past it. */
export interface PictureMismatch {
  /** The sides where part of the picture lies past the board's edge. */
  cutOff: BoardSide[];
  /** The sides where the board reaches past the picture's whole squares, so board color shows. */
  boardColor: BoardSide[];
}

const SIDES: readonly BoardSide[] = ['left', 'top', 'right', 'bottom'];

/**
 * How the board does not fit the picture, side by side; null when it does: all of the picture shows, and board color
 * at most in the part of a square the picture leaves at its edge.
 */
export function mismatchOf(board: Bounds, picture: PictureOnBoard): PictureMismatch | null {
  const covered = pictureBounds(picture);
  const fitted = fittedBoard(picture);
  const cutOff = SIDES.filter((side) => inward(side, board, covered) > FIT_TOLERANCE);
  const boardColor = SIDES.filter((side) => inward(side, board, fitted) < 0);
  return cutOff.length || boardColor.length ? { cutOff, boardColor } : null;
}

/** How far the board's edge on this side lies inside the other's (negative: outside it). */
function inward(side: BoardSide, board: Bounds, other: Bounds): number {
  switch (side) {
    case 'left':
      return board.minX - other.minX;
    case 'top':
      return board.minY - other.minY;
    case 'right':
      return other.maxX - board.maxX;
    case 'bottom':
      return other.maxY - board.maxY;
  }
}

/** The mismatch in plain words: "The picture is cut off on the right and bottom." and the like. */
export function mismatchWords(mismatch: PictureMismatch): string {
  const words: string[] = [];
  if (mismatch.cutOff.length) {
    words.push(`The picture is cut off on the ${listed(mismatch.cutOff)}.`);
  }
  if (mismatch.boardColor.length) {
    words.push(`Board color shows past the picture on the ${listed(mismatch.boardColor)}.`);
  }
  return words.join(' ');
}

/** Whether the fitted board leaves out part of the board as it is now: its edge moves in on some side. */
export function shrinks(board: Bounds, fitted: Bounds): boolean {
  return (
    fitted.minX > board.minX ||
    fitted.minY > board.minY ||
    fitted.maxX < board.maxX ||
    fitted.maxY < board.maxY
  );
}

/** Words listed as "a", "a and b", "a, b and c". */
export function listed(words: readonly string[]): string {
  return words.length < 2
    ? (words[0] ?? '')
    : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}
