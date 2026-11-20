import { describe, expect, it } from 'vitest';
import { coverFrame } from './fog-cover';

describe('coverFrame', () => {
  // A fog picture of 100 by 50 pixels, each 10 board pixels, its corner at (-200, -100).
  const fog = { x: -200, y: -100, scaleX: 10, scaleY: 10, width: 100, height: 50 };

  it('is the piece of the fog picture under the bounds, in whole pixels', () => {
    expect(coverFrame(fog, { left: 0, top: 0, right: 100, bottom: 50 })).toEqual({
      x: 20,
      y: 10,
      width: 10,
      height: 5,
    });
    expect(coverFrame(fog, { left: 5, top: 5, right: 96, bottom: 41 })).toEqual({
      x: 20,
      y: 10,
      width: 10,
      height: 5,
    });
  });

  it('is cut to the fog picture', () => {
    expect(coverFrame(fog, { left: -300, top: -150, right: -150, bottom: -50 })).toEqual({
      x: 0,
      y: 0,
      width: 5,
      height: 5,
    });
    expect(coverFrame(fog, { left: 750, top: 350, right: 900, bottom: 500 })).toEqual({
      x: 95,
      y: 45,
      width: 5,
      height: 5,
    });
  });

  it('is null off the fog picture', () => {
    expect(coverFrame(fog, { left: 800, top: 0, right: 900, bottom: 50 })).toBeNull();
    expect(coverFrame(fog, { left: 0, top: -300, right: 50, bottom: -100 })).toBeNull();
  });
});
