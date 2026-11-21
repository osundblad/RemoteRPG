import { describe, expect, it } from 'vitest';
import { BuildingDesign, emptyDesign, setSquare } from './building-design';
import { WALLS } from './buildings';
import { Facet, roofFacets, roofHeights, roofPicture, RoofLook } from './designed-roof';

function squares(...list: [number, number][]): BuildingDesign {
  return list.reduce((d, [c, r]) => setSquare(d, c, r, true), emptyDesign());
}

/** Small pictures: 4 pixels a half square, 8 a square. */
const PX = 4;

const look = (extra: Partial<RoofLook> = {}): RoofLook => ({
  walls: WALLS['wood'],
  condition: 'kept',
  chimneys: 0,
  seed: 3,
  roof: { color: '#a84a2c', ink: '#4f1f10' },
  roofKind: 'tiles',
  snow: false,
  ...extra,
});

describe('the roof of a designed building', () => {
  it('rises from every outer wall to a ridge along the middle of a rectangle', () => {
    // Three squares across, one down: 24 by 8 pixels.
    const { width, height, heights } = roofHeights(squares([1, 1], [2, 1], [3, 1]), PX);
    expect([width, height]).toEqual([24, 8]);
    const row = (y: number) => [...heights.subarray(y * width, (y + 1) * width)];
    expect(
      row(0)
        .slice(4, 20)
        .every((h) => h === 1),
    ).toBe(true);
    expect(Math.max(...heights)).toBe(4);
    // The ridge runs along rows 3 and 4, short of the ends where the hips come down.
    expect(
      row(3)
        .slice(4, 20)
        .every((h) => h === 4),
    ).toBe(true);
    expect(row(3)[0]).toBe(1);
  });

  it('slopes each way down to the nearest wall, the hips on the diagonals', () => {
    const { width, height, heights } = roofHeights(squares([1, 1], [2, 1]), PX);
    const facets = roofFacets(heights, width, height);
    const at = (x: number, y: number) => facets[y * width + x];
    expect(at(8, 0)).toBe(Facet.North);
    expect(at(8, 7)).toBe(Facet.South);
    expect(at(0, 4)).toBe(Facet.West);
    expect(at(15, 4)).toBe(Facet.East);
    // On either side of the hip from the top left corner.
    expect(at(3, 1)).toBe(Facet.North);
    expect(at(1, 3)).toBe(Facet.West);
  });

  it('has a valley along the diagonal from the inside corner of an L', () => {
    // A wing of two squares across the top, and one more down from its left end.
    const design = squares([1, 1], [2, 1], [1, 2]);
    const { width, height, heights } = roofHeights(design, PX);
    const facets = roofFacets(heights, width, height);
    const at = (x: number, y: number) => facets[y * width + x];
    // The inside corner is at (8, 8): just right of the diagonal up from it the roof slopes down, beyond it left.
    expect(at(10, 6)).toBe(Facet.South);
    expect(at(6, 10)).toBe(Facet.East);
    expect(heights[9 * width + 9]).toBe(0);
  });

  it('slopes down into a courtyard as well as outwards', () => {
    let design = emptyDesign();
    for (let c = 1; c < 4; c++) {
      for (let r = 1; r < 4; r++) {
        design = setSquare(design, c, r, !(c === 2 && r === 2));
      }
    }
    const { width, height, heights } = roofHeights(design, PX);
    const facets = roofFacets(heights, width, height);
    // Right of the courtyard (pixels 8 to 16 across and down), the roof slopes down to the left into it.
    expect(facets[12 * width + 17]).toBe(Facet.West);
    expect(facets[12 * width + 23]).toBe(Facet.East);
  });

  describe('its picture', () => {
    const alpha = (picture: { data: Uint8ClampedArray }) =>
      [...picture.data].filter((_, i) => i % 4 === 3);

    it('covers the footprint exactly, the same for the same seed', () => {
      const design = squares([1, 1], [2, 1], [1, 2]);
      const picture = roofPicture(design, look(), PX);
      expect(roofPicture(design, look(), PX).data).toEqual(picture.data);
      const { heights } = roofHeights(design, PX);
      const shown = alpha(picture);
      expect(shown.every((a, i) => (heights[i] > 0 ? a === 255 : a === 0))).toBe(true);
    });

    it('is lighter on the slopes facing the light, and lighter still under snow', () => {
      const design = squares([1, 1], [2, 1], [3, 1], [1, 2], [2, 2], [3, 2]);
      const picture = roofPicture(design, look({ roofKind: 'thatch' }), PX);
      const { width, height, heights } = roofHeights(design, PX);
      const facets = roofFacets(heights, width, height);
      const brightness = (p: { data: Uint8ClampedArray }, facet: Facet) => {
        let sum = 0;
        let count = 0;
        facets.forEach((f, i) => {
          if (f === facet) {
            sum += p.data[i * 4] + p.data[i * 4 + 1] + p.data[i * 4 + 2];
            count++;
          }
        });
        return sum / count;
      };
      expect(brightness(picture, Facet.North)).toBeGreaterThan(brightness(picture, Facet.South));
      const snowy = roofPicture(design, look({ roofKind: 'thatch', snow: true }), PX);
      expect(brightness(snowy, Facet.South)).toBeGreaterThan(brightness(picture, Facet.North));
    });

    it('has holes where a ruined roof has fallen in, within the roof', () => {
      let design = emptyDesign();
      for (let c = 0; c < 8; c++) {
        for (let r = 0; r < 6; r++) {
          design = setSquare(design, c, r, true);
        }
      }
      // At full size, where the holes are made to fit the roof.
      const ruined = alpha(roofPicture(design, look({ condition: 'ruined' })));
      const kept = alpha(roofPicture(design, look()));
      expect(kept.every((a) => a === 255)).toBe(true);
      expect(ruined.filter((a) => a === 0).length).toBeGreaterThan(0);
    });
  });
});
