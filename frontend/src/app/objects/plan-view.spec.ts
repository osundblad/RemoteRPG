import { describe, expect, it } from 'vitest';
import { designFrame } from './plan-view';
import { rectangle } from './building-design';
import { viewedFrame } from './object-renderer';
import { FITTED } from '../ui/pan-zoom';

/** A canvas 100 pixels across. */
const SIZE = 100;

describe('the view of the building plan', () => {
  it('is what a preview of the design shows, as zoomed and moved', () => {
    // A house in the middle of the 16 squares.
    const frame = designFrame(rectangle(4, 3));
    expect(frame).toEqual({ squares: 16, left: 0, top: 0, x: 8, y: 7.5 });
    expect(viewedFrame(frame, FITTED, SIZE)).toEqual({
      squares: 16,
      left: 0,
      top: 0,
      x: 8,
      y: 7.5,
    });
    expect(viewedFrame(frame, { scale: 2, x: -50, y: -100 }, SIZE)).toEqual({
      squares: 8,
      left: 4,
      top: 8,
      x: 8,
      y: 7.5,
    });
  });
});
