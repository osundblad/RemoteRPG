import { describe, expect, it } from 'vitest';
import { token } from '../../testing/pixi-board';
import { darkSights } from './dark-sight';

/** How far, in board pixels, a PC like this sees without light; null when it does not. */
function reach(fields: Parameters<typeof token>[0], ambient = '#000000', from = 25): number | null {
  return darkSights([token(fields)], ambient, from)[0]?.radius ?? null;
}

describe('darkSights', () => {
  const pc = { id: 'pc', type: 'PC', x: 100, y: 200, visionRadius: 9 } as const;

  it('is round the PC, as far as its dark sight', () => {
    expect(darkSights([token({ ...pc, darkSight: 3 })], '#000000', 25)).toEqual([
      { x: 100, y: 200, radius: 210 },
    ]);
    expect(reach({ ...pc, darkSight: 0 })).toBeNull();
    expect(reach(pc)).toBeNull();
  });

  it('is never beyond its vision, and nothing for a PC that sees nothing', () => {
    expect(reach({ ...pc, darkSight: 30 })).toBe(9 * 70);
    expect(reach({ ...pc, visionRadius: 0, darkSight: 5 })).toBeNull();
  });

  it('is half its vision, rounded up, where the ambient light is bright enough, or its dark sight if longer', () => {
    // As the server has it (LightTests.inEnoughAmbientLightAPcSeesHalfItsVisionWithoutLights): #39456b is 27%.
    expect(reach(pc, '#39456b', 25)).toBe(5 * 70);
    expect(reach(pc, '#39456b', 30)).toBeNull();
    expect(reach(pc, '#000000', 0)).toBe(5 * 70);
    expect(reach({ ...pc, darkSight: 8 }, '#ffffff')).toBe(8 * 70);
  });

  it('counts from the edge of a large PC, and NPCs see nothing for the players', () => {
    expect(reach({ ...pc, darkSight: 3, size: 3 })).toBe(4 * 70);
    expect(reach({ ...pc, darkSight: 3, size: 0.5 })).toBe(3 * 70);
    expect(reach({ ...pc, type: 'NPC', darkSight: 3 })).toBeNull();
  });
});
