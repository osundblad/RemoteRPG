import { MapObject } from '../core/models';
import {
  GM_DARKNESS_ALPHA,
  isOnlyLight,
  isOnlyObstacle,
  objectAlpha,
  OVERHEAD_FADED_ALPHA,
  overheadAlpha,
} from './object-alpha';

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
    locked: false,
    revealed: true,
    blocksVision: false,
    round: false,
    stackOrder: 1,
    color: '#808080',
    visionLimit: null,
    opacity: 1,
    overheadImageId: null,
  };
  const darkness: MapObject = { ...object, visionLimit: 1 };

  it('draws objects with their own opacity for players', () => {
    expect(objectAlpha(object, false, false)).toBe(1);
    expect(objectAlpha({ ...darkness, opacity: 0.6 }, false, false)).toBe(0.6);
  });

  it('dims objects the players cannot see for the game master', () => {
    expect(objectAlpha(object, true, true)).toBe(1);
    expect(objectAlpha(object, true, false)).toBe(0.5);
    expect(objectAlpha({ ...object, revealed: false }, true, true)).toBe(0.5);
    expect(objectAlpha({ ...object, opacity: 0.6, revealed: false }, true, true)).toBe(0.3);
  });

  it('shows darkness see-through to the game master, whether or not its centre is explored', () => {
    expect(objectAlpha(darkness, true, false)).toBe(GM_DARKNESS_ALPHA);
    expect(objectAlpha({ ...darkness, revealed: false }, true, true)).toBe(GM_DARKNESS_ALPHA / 2);
    expect(objectAlpha({ ...darkness, opacity: 0.2 }, true, false)).toBe(0.2);
  });

  describe('overheadAlpha', () => {
    const tree: MapObject = { ...object, imageId: null, overheadImageId: 'crown' };

    it("is the object's own alpha while no token is under it", () => {
      expect(overheadAlpha(tree, false, true, false)).toBe(1);
      expect(overheadAlpha({ ...tree, opacity: 0.8 }, false, true, false)).toBe(0.8);
      expect(overheadAlpha({ ...tree, revealed: false }, true, true, false)).toBe(0.5);
    });

    it('turns see-through over a token, for players and the game master alike', () => {
      expect(overheadAlpha(tree, false, true, true)).toBe(OVERHEAD_FADED_ALPHA);
      expect(overheadAlpha(tree, true, true, true)).toBe(OVERHEAD_FADED_ALPHA);
      expect(overheadAlpha({ ...tree, opacity: 0.8 }, false, true, true)).toBeCloseTo(
        0.8 * OVERHEAD_FADED_ALPHA,
      );
      expect(overheadAlpha({ ...tree, revealed: false }, true, true, true)).toBeCloseTo(
        0.5 * OVERHEAD_FADED_ALPHA,
      );
    });
  });
});

describe('isOnlyLight', () => {
  const light = { range: 4, color: '#ffffff', intensity: 1, shadows: true, lit: false };
  const lamp = { color: '#FFFFFF00', imageId: null, overheadImageId: null, light } as MapObject;

  it('is an object that shows nothing but its light', () => {
    expect(isOnlyLight(lamp)).toBe(true);
    expect(isOnlyLight({ ...lamp, light: null })).toBe(false);
    expect(isOnlyLight({ ...lamp, imageId: 'torch' })).toBe(false);
    expect(isOnlyLight({ ...lamp, overheadImageId: 'lantern' })).toBe(false);
    expect(isOnlyLight({ ...lamp, color: '#ffffff80' })).toBe(false);
  });
});

describe('isOnlyObstacle', () => {
  const pillar = {
    color: '#FFFFFF00',
    imageId: null,
    overheadImageId: null,
    light: null,
    visionLimit: null,
    blocksVision: true,
  } as MapObject;

  it('is an object that does nothing but block the view', () => {
    expect(isOnlyObstacle(pillar)).toBe(true);
    expect(isOnlyObstacle({ ...pillar, blocksVision: false })).toBe(false);
    expect(isOnlyObstacle({ ...pillar, visionLimit: 0 })).toBe(false);
    expect(isOnlyObstacle({ ...pillar, imageId: 'pillar' })).toBe(false);
    expect(isOnlyObstacle({ ...pillar, overheadImageId: 'crown' })).toBe(false);
    expect(isOnlyObstacle({ ...pillar, color: '#ffffff' })).toBe(false);
    const light = { range: 4, color: '#ffffff', intensity: 1, shadows: true, lit: true };
    expect(isOnlyObstacle({ ...pillar, light })).toBe(false);
  });
});
