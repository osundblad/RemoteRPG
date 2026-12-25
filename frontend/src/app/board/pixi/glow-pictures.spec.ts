import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { wall } from '../../../testing/pixi-board';
import { recordingContext } from '../../../testing/recording-context';
import { Glow, Wall } from '../../core/models';
import { GlowPictures, LitBoard, Placed } from './glow-pictures';

/** A lamp that lights 3 by 1 cells of 14 pixels from (28, 42): the first two of them. */
const lamp: Glow = {
  x: 35,
  y: 49,
  radius: 70,
  color: '#ffffff',
  intensity: 1,
  left: 28,
  top: 42,
  cellSize: 14,
  cols: 3,
  rows: 1,
  runs: btoa(String.fromCharCode(0, 4)),
};

/** A board from (-140, -140), large enough for all the lamps. */
function litBoard(walls: readonly Wall[], glows: readonly Glow[]): LitBoard {
  return { originX: -140, originY: -140, width: 9100, height: 4200, walls, glows };
}

describe('GlowPictures', () => {
  /** The pictures put on canvases, in order. */
  let put: ImageData[];

  beforeEach(() => {
    put = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
      const { ctx } = recordingContext(1, 1);
      ctx.putImageData = (image: ImageData) => put.push(image);
      return ctx as never;
    });
  });
  afterEach(() => vi.restoreAllMocks());

  /** How lit a board point is on the picture drawn last, 0 to 255. */
  function at(placed: Placed, x: number, y: number): number {
    const image = put.at(-1)!;
    const px = Math.floor(((x - placed.left) / placed.width) * image.width);
    const py = Math.floor(((y - placed.top) / placed.height) * image.height);
    return image.data[(py * image.width + px) * 4 + 3];
  }

  function draw(pictures: GlowPictures, walls: readonly Wall[], ...glows: Glow[]): Placed[] {
    pictures.begin(litBoard(walls, glows));
    const drawn = glows.map((glow) => pictures.of(glow)!);
    pictures.end();
    return drawn;
  }

  it('is lit on the lamp’s cells, fading out over the cell around them', () => {
    const [placed] = draw(new GlowPictures(), [], lamp);

    expect(placed).toMatchObject({ left: 14, top: 28, width: 70, height: 42 });
    expect(at(placed, 42, 49)).toBeGreaterThan(200);
    const edge = at(placed, 57, 49);
    expect(edge).toBeGreaterThan(0);
    expect(edge).toBeLessThan(200);
    expect(at(placed, 66, 49)).toBe(0);
  });

  it('stops at a wall between the lit cells and the others', () => {
    const [placed] = draw(
      new GlowPictures(),
      [wall({ id: 'w', x1: 56, y1: 0, x2: 56, y2: 140 })],
      lamp,
    );

    // As bright beside the wall as in the middle of the cells: it only fades out up and down.
    expect(at(placed, 53, 49)).toBe(at(placed, 42, 49));
    expect(at(placed, 53, 49)).toBeGreaterThan(200);
    expect(at(placed, 59, 49)).toBe(0);
  });

  it('keeps the pictures of lamps that light the same cells, for as long as the walls are the same', () => {
    const pictures = new GlowPictures();
    const other = { ...lamp, runs: btoa(String.fromCharCode(0, 6)) };
    const [first] = draw(pictures, [], lamp, other);
    expect(put).toHaveLength(2);

    // Another color or place is drawn on the same cells.
    expect(draw(pictures, [], { ...lamp, x: 40, color: '#ff0000' })[0]).toBe(first);
    expect(put).toHaveLength(2);
    draw(pictures, [], other);
    expect(put, 'let go of when it was not drawn').toHaveLength(3);

    draw(pictures, [wall({ id: 'w', x1: 56, y1: 0, x2: 56, y2: 140 })], other);
    expect(put, 'other walls').toHaveLength(4);
    pictures.forget();
    draw(pictures, [wall({ id: 'w', x1: 56, y1: 0, x2: 56, y2: 140 })], other);
    expect(put, 'forgotten').toHaveLength(5);
  });

  /** Lamps that light 200 by 200 cells each, all of them: 40,000 in a row, written as 80,000. */
  function farReaching(count: number): Glow[] {
    const runs = btoa(String.fromCharCode(0, 0x80, 0xf1, 0x04));
    return Array.from({ length: count }, (_, i) => ({
      ...lamp,
      left: 14 * i,
      cols: 200,
      rows: 200,
      runs,
    }));
  }

  it('draws many lamps more coarsely, so that the pictures of all of them are kept', () => {
    const pictures = new GlowPictures();
    draw(pictures, [], ...farReaching(100));
    expect(put.at(-1)!.width, 'two pixels a cell').toBe(404);

    draw(pictures, [], ...farReaching(110));
    expect(put, 'all of them again').toHaveLength(210);
    expect(put.at(-1)!.width, 'a pixel a cell').toBe(202);
    draw(pictures, [], ...farReaching(110));
    expect(put, 'kept').toHaveLength(210);

    const [first] = draw(pictures, [], ...farReaching(100));
    expect(put, 'finer again').toHaveLength(310);
    expect(first.canvas.width).toBe(404);
  });

  it('draws more lamps than it keeps pictures of', () => {
    // At a pixel a cell each picture is 202 pixels a side: 411 of them fit in what is kept.
    const lamps = farReaching(415);
    const pictures = new GlowPictures();
    pictures.begin(litBoard([], lamps));
    lamps.forEach((glow) => expect(pictures.of(glow)).not.toBeNull());
    expect(put).toHaveLength(415);

    pictures.of(lamps[0]);
    expect(put, 'kept').toHaveLength(415);
    pictures.of(lamps[414]);
    expect(put, 'not kept').toHaveLength(416);
  });

  it('stops each lamp’s light at the walls near it, wherever the other lamps are', () => {
    const beside = wall({ id: 'w', x1: 56, y1: 0, x2: 56, y2: 140 });
    const other = { ...lamp, left: -140, top: -70 };
    const further = { ...lamp, left: 700, top: 420 };
    draw(new GlowPictures(), [beside], lamp);
    const alone = [...put[0].data];

    draw(new GlowPictures(), [beside], other, lamp, further);

    expect([...put[2].data]).toEqual(alone);
    expect([...put[1].data], 'no wall there').not.toEqual(alone);
    expect([...put[3].data]).toEqual([...put[1].data]);
  });

  it('looks at the walls once for as long as they and the board are the same, wherever a lamp goes', () => {
    let looked = 0;
    // Nowhere near the lamps, so that only finding the walls near each cell looks at where it is.
    const far = wall({ id: 'far', y1: 3500, x2: 4070, y2: 3500 });
    Object.defineProperty(far, 'x1', { get: () => (looked++, 4000) });
    const pictures = new GlowPictures();
    draw(pictures, [far], lamp);
    const once = looked;
    expect(once).toBeGreaterThan(0);

    draw(pictures, [far], { ...lamp, left: 42 });
    draw(pictures, [far], { ...lamp, left: 700, top: 700 });
    expect(put, 'drawn each time').toHaveLength(3);
    expect(looked).toBe(once);

    pictures.begin({ ...litBoard([far], [lamp]), width: 9800 });
    pictures.of(lamp);
    expect(looked, 'another board').toBeGreaterThan(once);
  });

  it('draws the lamps again when the board grew, so that they stop at the walls of its new part', () => {
    const pictures = new GlowPictures();
    const walls = [wall({ id: 'w', x1: 756, y1: 0, x2: 756, y2: 140 })];
    const beyond = { ...lamp, left: 728 };
    const drawOn = (width: number) => {
      pictures.begin({ ...litBoard(walls, [beyond]), width });
      const placed = pictures.of(beyond)!;
      pictures.end();
      return placed;
    };
    // The light of a part of the board that has not come yet.
    drawOn(280);
    const placed = drawOn(1400);

    expect(put, 'drawn again').toHaveLength(2);
    expect(at(placed, 759, 49)).toBe(0);
    drawOn(1400);
    expect(put, 'kept').toHaveLength(2);
  });

  it('draws the same from the bits of the cells as from their runs', () => {
    const bits = { ...lamp, runs: null, cells: btoa(String.fromCharCode(0b011)) };
    draw(new GlowPictures(), [], lamp);
    draw(new GlowPictures(), [], bits);
    expect([...put[1].data]).toEqual([...put[0].data]);

    const pictures = new GlowPictures();
    const [first] = draw(pictures, [], bits, { ...bits, cells: btoa(String.fromCharCode(0b111)) });
    expect(put, 'other cells').toHaveLength(4);
    expect(draw(pictures, [], bits)[0]).toBe(first);
  });

  it('has none of a lamp from an older server, which does not say what it lights', () => {
    const pictures = new GlowPictures();
    pictures.begin(litBoard([], [lamp]));
    expect(pictures.of({ ...lamp, runs: undefined })).toBeNull();
  });

  it('has none without a canvas', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const pictures = new GlowPictures();
    pictures.begin(litBoard([], [lamp]));
    expect(pictures.of(lamp)).toBeNull();
  });
});
