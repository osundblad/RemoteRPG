import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { wall } from '../../../testing/pixi-board';
import { recordingContext } from '../../../testing/recording-context';
import { Glow, Wall } from '../../core/models';
import { GlowPictures, Placed } from './glow-pictures';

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
  cells: btoa(String.fromCharCode(0b011)),
};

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
    pictures.begin(walls);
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
    const other = { ...lamp, cells: btoa(String.fromCharCode(0b111)) };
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

  it('draws more lamps than it keeps pictures of', () => {
    const cells = btoa(String.fromCharCode(...new Array<number>((200 * 200) / 8).fill(255)));
    // Each picture is 404 pixels a side: about a hundred fit in what is kept.
    const lamps = Array.from({ length: 110 }, (_, i) => ({
      ...lamp,
      left: 14 * i,
      cols: 200,
      rows: 200,
      cells,
    }));
    const pictures = new GlowPictures();
    pictures.begin([]);
    lamps.forEach((glow) => expect(pictures.of(glow)).not.toBeNull());
    expect(put).toHaveLength(110);

    pictures.of(lamps[0]);
    expect(put, 'kept').toHaveLength(110);
    pictures.of(lamps[109]);
    expect(put, 'not kept').toHaveLength(111);
  });

  it('has none of a lamp from an older server, which does not say what it lights', () => {
    const pictures = new GlowPictures();
    pictures.begin([]);
    expect(pictures.of({ ...lamp, cells: undefined as unknown as string })).toBeNull();
  });

  it('has none without a canvas', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const pictures = new GlowPictures();
    pictures.begin([]);
    expect(pictures.of(lamp)).toBeNull();
  });
});
