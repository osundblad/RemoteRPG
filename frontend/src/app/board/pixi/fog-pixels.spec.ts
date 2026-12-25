import { describe, expect, it } from 'vitest';
import { FogMask } from '../fog-mask';
import { cellAlphas, fogAlphas } from './fog-pixels';

/** 4 x 2 cells; visible: (1,0) and (3,1); explored: the whole top row plus (3,1). */
const fog = {
  originX: 0,
  originY: 0,
  cellSize: 10,
  cols: 4,
  rows: 2,
  visible: btoa(String.fromCharCode(0b10000010)),
  explored: btoa(String.fromCharCode(0b10001111)),
};
const mask = new FogMask(fog);

describe('fogAlphas', () => {
  it('hides unexplored areas from players, darkens explored ones and is clear where the PCs see', () => {
    expect([...fogAlphas(fog, mask, false)]).toEqual([153, 0, 153, 153, 255, 255, 255, 0]);
  });

  it('lets the game master see through it', () => {
    expect([...fogAlphas(fog, mask, true)]).toEqual([64, 0, 64, 64, 140, 140, 140, 0]);
  });
});

describe('cellAlphas', () => {
  it('is opaque at the cells set, and clear elsewhere', () => {
    expect([...cellAlphas(fog.visible, 8)]).toEqual([0, 255, 0, 0, 0, 0, 0, 255]);
    expect([...cellAlphas('', 2)]).toEqual([0, 0]);
  });
});
