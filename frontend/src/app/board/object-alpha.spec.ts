import { MapObject } from '../core/models';
import { GM_DARKNESS_ALPHA, objectAlpha } from './object-alpha';

describe('objectAlpha', () => {
  const object: MapObject = {
    id: 'o1',
    name: 'Table',
    description: null,
    imageId: null,
    x: 0,
    y: 0,
    width: 1,
    height: 1,
    rotation: 0,
    playersCanMove: false,
    revealed: true,
    blocksVision: false,
    round: false,
    stackOrder: 1,
    color: '#808080',
    visionLimit: null,
  };
  const darkness: MapObject = { ...object, visionLimit: 1 };

  it('draws every object opaque for players', () => {
    expect(objectAlpha(object, false, false)).toBe(1);
    expect(objectAlpha(darkness, false, false)).toBe(1);
  });

  it('dims objects the players cannot see for the game master', () => {
    expect(objectAlpha(object, true, true)).toBe(1);
    expect(objectAlpha(object, true, false)).toBe(0.5);
    expect(objectAlpha({ ...object, revealed: false }, true, true)).toBe(0.5);
  });

  it('shows darkness see-through to the game master, whether or not its centre is explored', () => {
    expect(objectAlpha(darkness, true, false)).toBe(GM_DARKNESS_ALPHA);
    expect(objectAlpha({ ...darkness, revealed: false }, true, true)).toBe(GM_DARKNESS_ALPHA / 2);
  });
});
