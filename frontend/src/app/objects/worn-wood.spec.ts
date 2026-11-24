import { describe, expect, it } from 'vitest';
import { channels } from './object-generator';
import { wornWood } from './wood-pieces';
import { grimeAt, wornColor, wornPlain } from './worn-wood';

const light = (color: string) => channels(color).reduce((a, b) => a + b, 0);
const WEARS = [0, 0.2, 0.4, 0.6, 0.8, 1];

describe('worn wood', () => {
  it('is its own color when neat and darker the more worn', () => {
    for (const worn of [wornColor, wornPlain]) {
      expect(worn('#a8743f', 0)).toBe('#a8743f');
      const lights = WEARS.map((wear) => light(worn('#a8743f', wear)));
      for (let i = 1; i < lights.length; i++) {
        expect(lights[i]).toBeLessThan(lights[i - 1]);
      }
    }
  });

  it('is darkened by grime the more worn it is and the dirtier the place', () => {
    expect(grimeAt(0, 1)).toBe(1);
    expect(grimeAt(1, 0)).toBeLessThan(1);
    expect(grimeAt(1, 1)).toBeLessThan(grimeAt(1, 0));
    expect(grimeAt(0.5, 0.5)).toBeGreaterThan(grimeAt(1, 0.5));
  });

  it('is as dark drawn plain as with the grime over it', () => {
    expect(light(wornPlain('#a8743f', 1))).toBeLessThan(light(wornColor('#a8743f', 1)));
    expect(light(wornPlain('#a8743f', 1))).toBeGreaterThan(
      light(wornColor('#a8743f', 1)) * grimeAt(1, 1),
    );
  });

  it('darkens with its paint, and stays bare where it is bare', () => {
    const wood = { color: '#a8743f', paint: '#8d3a32', wear: 1, seed: 1 };
    expect(light(wornWood(wood).paint!)).toBeLessThan(light('#8d3a32'));
    expect(wornWood({ ...wood, paint: null }).paint).toBeNull();
  });
});
