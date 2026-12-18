import { describe, expect, it } from 'vitest';
import {
  fittedBoard,
  listed,
  mismatchOf,
  mismatchWords,
  PictureOnBoard,
  shrinks,
} from './picture-fit';

describe('picture fit', () => {
  const picture = (
    width: number,
    height: number,
    scale = 1,
    offsetX = 0,
    offsetY = 0,
  ): PictureOnBoard => ({ width, height, scale, offsetX, offsetY });
  const board = (minX: number, minY: number, maxX: number, maxY: number) => ({
    minX,
    minY,
    maxX,
    maxY,
  });

  describe('fittedBoard', () => {
    it('is the whole squares around the scaled picture, as the server makes it', () => {
      expect(fittedBoard(picture(700, 700, 1.5))).toEqual(board(0, 0, 1050, 1050));
      expect(fittedBoard(picture(1000, 600))).toEqual(board(0, 0, 1050, 630));
    });

    it('starts at the square the picture starts in, so the picture and the grid stay put', () => {
      expect(fittedBoard(picture(700, 700, 1, -100, 30))).toEqual(board(-140, 0, 630, 770));
    });

    it('takes an edge at most two pixels past a square as on it', () => {
      expect(fittedBoard(picture(702, 700)).maxX).toBe(700);
      expect(fittedBoard(picture(703, 700)).maxX).toBe(770);
      expect(fittedBoard(picture(700, 700, 1, -2, 2))).toEqual(board(0, 0, 700, 700));
    });

    it('is at least one square each way', () => {
      expect(fittedBoard(picture(1, 1))).toEqual(board(0, 0, 70, 70));
    });
  });

  describe('mismatchOf', () => {
    it('is nothing when the board is the fitted one, or the picture exactly', () => {
      expect(mismatchOf(board(0, 0, 1050, 630), picture(1000, 600))).toBeNull();
      expect(mismatchOf(board(0, 0, 1000, 600), picture(1000, 600))).toBeNull(); // a new picture's board
    });

    it('names the sides where the picture is cut off', () => {
      const mismatch = mismatchOf(board(0, 0, 700, 700), picture(700, 700, 1.5));
      expect(mismatch).toEqual({ cutOff: ['right', 'bottom'], boardColor: [] });
      expect(mismatchWords(mismatch!)).toBe('The picture is cut off on the right and bottom.');
    });

    it('names the sides where board color shows past the picture', () => {
      const mismatch = mismatchOf(board(-140, 0, 2100, 1400), picture(700, 700, 0.5));
      expect(mismatch).toEqual({ cutOff: [], boardColor: ['left', 'right', 'bottom'] });
      expect(mismatchWords(mismatch!)).toBe(
        'Board color shows past the picture on the left, right and bottom.',
      );
    });

    it('tells both at once', () => {
      const mismatch = mismatchOf(board(0, 0, 2100, 1400), picture(700, 700, 1, -140, 0));
      expect(mismatchWords(mismatch!)).toBe(
        'The picture is cut off on the left. Board color shows past the picture on the right and bottom.',
      );
    });

    it('lets a picture reach two pixels past the board', () => {
      expect(mismatchOf(board(0, 0, 700, 700), picture(702, 700))).toBeNull();
      expect(mismatchOf(board(0, 0, 700, 700), picture(703, 700))?.cutOff).toEqual(['right']);
    });
  });

  it('shrinks when some edge moves in', () => {
    expect(shrinks(board(0, 0, 700, 700), board(0, 0, 770, 770))).toBe(false);
    expect(shrinks(board(0, 0, 700, 700), board(70, 0, 770, 770))).toBe(true);
    expect(shrinks(board(0, 0, 700, 700), board(0, 0, 700, 630))).toBe(true);
  });

  it('lists words with commas and a last "and"', () => {
    expect(listed([])).toBe('');
    expect(listed(['a'])).toBe('a');
    expect(listed(['a', 'b'])).toBe('a and b');
    expect(listed(['a', 'b', 'c'])).toBe('a, b and c');
  });
});
