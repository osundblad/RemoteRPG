import { Container, Mesh } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { PLAIN_LAND } from '../../../testing/travel-map';
import type { HexLand } from '../../travel/land';
import { LandGrid, SIDES } from '../../travel/land-grid';
import { wayIn, wholeSide } from '../../travel/roads';
import { LandLines, PART } from './land-lines';

const meshes = (lines: LandLines) =>
  lines.layer.children.flatMap((coat) => (coat as Container).children as Mesh[]);
const corners = (lines: LandLines) =>
  meshes(lines).reduce((sum, { geometry }) => sum + geometry.positions.length / 2, 0);

/** A land of these hexes, the others plain, which can be changed. */
function land(hexes: Record<number, Partial<HexLand>>) {
  return (index: number): HexLand => ({ ...PLAIN_LAND, ...hexes[index] });
}

describe('LandLines', () => {
  const grid = new LandGrid('HEX_FLAT', 3 * PART, 2 * PART);
  const river = 1;
  const road = 1 << 3;

  it('draws a river once, a road with its edge under it, and a bridge over both', () => {
    const lines = new LandLines();
    lines.draw(grid, land({ 5: { lines: river } }), [], 'all');
    expect(meshes(lines)).toHaveLength(1);
    lines.draw(grid, land({ 5: { lines: road } }), [], 'all');
    expect(meshes(lines)).toHaveLength(2);
    lines.draw(grid, land({ 5: { lines: river | road } }), [], 'all');
    expect(lines.layer.children.map((coat) => coat.children.length)).toEqual([1, 1, 1, 1, 1]);
    lines.clear();
    expect(meshes(lines)).toHaveLength(0);
  });

  it('leads a road to a site beside it', () => {
    const lines = new LandLines();
    const at = land({ 5: { sideRoads: wholeSide(1) } });
    lines.draw(grid, at, [], 'all');
    const without = corners(lines);
    lines.draw(grid, at, [{ hex: 5, place: 0 }], [5]);
    expect(corners(lines)).toBeGreaterThan(without);
    lines.draw(grid, at, [], [5]);
    expect(corners(lines)).toBe(without);
  });

  it('draws anew only the parts a change is in or next to', () => {
    const hexes: Record<number, Partial<HexLand>> = {};
    const middle = 5 * grid.columns;
    for (const part of [0, 1, 2]) {
      hexes[middle + part * PART + 10] = { lines: river };
    }
    const lines = new LandLines();
    lines.draw(grid, land(hexes), [], 'all');
    const before = meshes(lines);
    expect(before).toHaveLength(3);
    const gone = before.map(({ geometry }) => vi.spyOn(geometry, 'destroy'));

    lines.draw(grid, land(hexes), [], []);
    expect(meshes(lines)).toEqual(before);

    hexes[middle + 11] = { lines: river };
    lines.draw(grid, land(hexes), [], [middle + 11]);
    expect(meshes(lines).filter((mesh) => before.includes(mesh))).toEqual(before.slice(1));
    expect(gone.map((destroy) => destroy.mock.calls.length)).toEqual([1, 0, 0]);

    const edge = middle + PART - 1; // next to the second part
    hexes[edge] = { lines: river };
    lines.draw(grid, land(hexes), [], [edge]);
    expect(meshes(lines).filter((mesh) => before.includes(mesh))).toEqual(before.slice(2));
  });

  it('changed hex by hex, draws what it does all at once', () => {
    const hexes: Record<number, Partial<HexLand>> = {};
    const lines = new LandLines();
    lines.draw(grid, land(hexes), [], 'all');
    for (let hex = PART - 2; hex < PART + 2; hex++) {
      hexes[hex] = { lines: river | road, sideRoads: wholeSide(hex % SIDES) | wayIn(hex % SIDES) };
      lines.draw(grid, land(hexes), [], [hex]);
    }
    const atOnce = new LandLines();
    atOnce.draw(grid, land(hexes), [], 'all');
    expect(corners(lines)).toBe(corners(atOnce));
  });

  it('draws the largest map with every line there can be in tens of megabytes, not gigabytes', () => {
    const largest = new LandGrid('HEX_FLAT', 100, 100);
    const everything = { ...PLAIN_LAND, lines: 0b111111, sideRoads: 0b111111_00111111_00111111 };
    const lines = new LandLines();
    lines.draw(largest, () => everything, [], 'all');
    const bytes = meshes(lines).reduce(
      (sum, { geometry }) =>
        sum + geometry.positions.byteLength + geometry.uvs.byteLength + geometry.indices.byteLength,
      0,
    );
    expect(bytes).toBeGreaterThan(10e6); // all of it is there
    expect(bytes).toBeLessThan(120e6);
    expect(Math.max(...meshes(lines).map((m) => m.geometry.positions.byteLength))).toBeLessThan(
      5e6,
    );
  });
});
