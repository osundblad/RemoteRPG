import { describe, expect, it } from 'vitest';
import { drawHexTile, TileContext, tileSize } from './hex-tile';
import { growsOn, NO_VEGETATION, REEF, SEA, TERRAINS, UNEXPLORED, VEGETATIONS } from './land-kinds';

/** What is drawn for a hex: the calls and colors, as one text. */
function drawn(terrain: number, vegetation: number): string {
  const log: unknown[] = [];
  const context = new Proxy(
    {},
    {
      get:
        (_, name) =>
        (...args: unknown[]) =>
          log.push([name, ...args]),
      set: (_, name, value) => {
        log.push([name, value]);
        return true;
      },
    },
  ) as TileContext;
  drawHexTile(context, 'HEX_FLAT', terrain, vegetation);
  return JSON.stringify(log);
}

describe('drawHexTile', () => {
  it('draws every land and vegetation in its own way', () => {
    const all = TERRAINS.flatMap((t) =>
      VEGETATIONS.filter((v) => growsOn(t.code, v.code)).map((v) => drawn(t.code, v.code)),
    );
    expect(new Set(all).size).toBe(all.length);
  });

  it('shows nothing that does not go with the terrain, nor anything of an unexplored hex', () => {
    expect(drawn(SEA, 3)).toBe(drawn(SEA, NO_VEGETATION));
    expect(drawn(TERRAINS.at(-1)!.code, REEF)).toBe(drawn(TERRAINS.at(-1)!.code, NO_VEGETATION));
    expect(drawn(UNEXPLORED, 3)).toBe(drawn(UNEXPLORED, NO_VEGETATION));
  });

  it('is wider than high with a flat top, and the other way with a pointy one', () => {
    const flat = tileSize('HEX_FLAT');
    expect(flat.width).toBeGreaterThan(flat.height);
    expect(tileSize('HEX_POINTY')).toEqual({ width: flat.height, height: flat.width });
  });
});
