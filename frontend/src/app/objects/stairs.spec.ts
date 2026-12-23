import { describe, expect, it } from 'vitest';
import { placedPoints, recordingContext } from '../../testing/recording-context';
import type { StairsWay } from '../core/models';
import { channels, ObjectWall, PX_PER_SQUARE, randomSetting, Settings } from './object-generator';
import { GENERATORS } from './objects-archive';
import { ROCK_TYPES } from './rock-types';
import type { Point } from './shapes';
import {
  arrowColors,
  arrowOutline,
  Going,
  STAIR_MATERIALS,
  STAIRS,
  stepCount,
  stepHeight,
  TAG_LENGTH,
  clearOfTag,
  pathArrowOutline,
  pathArrows,
  planOf,
  shapeOf,
  treadLows,
  wayOf,
  rockStepPixels,
  MOST_SAMPLES,
  textureBlock,
  INK,
  lineColorOf,
  THICKEST_INK,
  lineWidthOf,
  TagPlace,
  tagBox,
  tagOf,
  WALL_COLOR,
  wallColorOf,
} from './stairs';

const of = (more: Settings): Settings => ({ ...STAIRS.defaults, ...more });

function draw(settings: Settings, seed = 7) {
  const spec = STAIRS.spec(settings, seed);
  const recording = recordingContext(spec.width * PX_PER_SQUARE, spec.height * PX_PER_SQUARE);
  STAIRS.draw(recording.ctx, settings, seed);
  return { spec, calls: recording.calls };
}

/** The fill style set last before each call named {@code name}, in order. */
function fillsBefore(calls: { name: string; args: unknown[] }[], name: string): string[] {
  let fill = '';
  const fills: string[] = [];
  for (const call of calls) {
    if (call.name === 'set fillStyle') {
      fill = String(call.args[0]);
    } else if (call.name === name) {
      fills.push(fill);
    }
  }
  return fills;
}

const brightness = (color: string) => channels(color).reduce((sum, c) => sum + c, 0);

describe('the Stairs generator', () => {
  it('has a tab of its own after Buildings', () => {
    const ids = GENERATORS.map((g) => g.id);
    expect(ids.indexOf('stairs')).toBe(ids.indexOf('building') + 1);
  });

  it('leads by its tags as the way it goes, and nowhere without one', () => {
    const stairs = (settings: Settings) => STAIRS.spec({ ...STAIRS.defaults, ...settings }).stairs;

    expect(STAIRS.spec(STAIRS.defaults)).not.toHaveProperty('stairs');
    expect(stairs({ going: 'up', tag: ' A ' })).toEqual({ up: { tag: 'A' } });
    expect(stairs({ going: 'down', tag: 'A', upTag: 'B' })).toEqual({ down: { tag: 'A' } });
    const middle = { shape: 'spiral', going: 'upDown' };
    expect(stairs({ ...middle, upTag: 'B', downTag: 'A' })).toMatchObject({
      up: { tag: 'B' },
      down: { tag: 'A' },
    });
    // An object cannot lead to itself.
    expect(stairs({ ...middle, upTag: 'B', downTag: 'b' })).not.toHaveProperty('down');
  });

  /** Whether the straight way from a to b crosses none of the walls (both in squares from the object's middle). */
  const isClear = (a: Point, b: Point, walls: ObjectWall[]) => {
    const side = (p: Point, q: Point, r: Point) =>
      (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    return walls.every((w) => {
      const [c, d] = [
        { x: w.x1, y: w.y1 },
        { x: w.x2, y: w.y2 },
      ];
      return side(a, b, c) * side(a, b, d) > 0 || side(c, d, a) * side(c, d, b) > 0;
    });
  };

  it.each(
    (
      [
        { shape: 'quarter', length: 2, width: 1 },
        { shape: 'quarter', length: 3, width: 2 },
        { shape: 'lTurn', length: 3, width: 1, second: 2 },
        { shape: 'lTurn', length: 3, width: 1, second: 1 },
        { shape: 'spiral', diameter: 3, pillar: 0.5, openFrom: 90, openTo: 180 },
      ] as Settings[]
    ).flatMap((turn) => ['right', 'left'].map((hand): Settings => ({ ...turn, hand }))),
  )('keeps where a turning flight is walked, inside its walls: %o', (turn) => {
    const settings = of({ ...turn, walls: true, tag: 'A' });
    const plan = planOf(settings);
    const way = STAIRS.spec(settings).stairs!.down!;
    const spot = { x: (way.x ?? 0) * plan.width, y: (way.y ?? 0) * plan.height };
    const walls = STAIRS.walls!(settings, 1);
    const path = plan.path.map((p) => ({ x: p.x - plan.width / 2, y: p.y - plan.height / 2 }));

    // It is on the line walked, which crosses none of the walls from where the flight starts to where it ends.
    const nearest = Math.min(...path.slice(1).map((p, i) => fromLine(spot, path[i], p)));
    expect(nearest).toBeLessThan(0.01);
    path.slice(1).forEach((p, i) => expect(isClear(path[i], p, walls)).toBe(true));
  });

  /** How far a point is from the line between two others. */
  const fromLine = (p: Point, a: Point, b: Point) => {
    const [x, y] = [b.x - a.x, b.y - a.y];
    const length = x * x + y * y;
    const u = length && Math.max(0, Math.min(1, ((p.x - a.x) * x + (p.y - a.y) * y) / length));
    return Math.hypot(p.x - a.x - u * x, p.y - a.y - u * y);
  };

  it('keeps no spot for a flight walked over its middle, and one each for a spiral going both ways', () => {
    expect(STAIRS.spec(of({ tag: 'A' })).stairs).toEqual({ down: { tag: 'A' } });
    expect(STAIRS.spec(of({ shape: 'spiral', tag: 'A' })).stairs).toEqual({ down: { tag: 'A' } });
    // With walls it always says which side of them it is on.
    expect(STAIRS.spec(of({ tag: 'A', walls: true })).stairs).toEqual({
      down: { tag: 'A', x: 0, y: 0 },
    });

    const settings = of({
      shape: 'spiral',
      going: 'upDown',
      walls: true,
      upTag: 'B',
      downTag: 'A',
    });
    const { up, down } = STAIRS.spec(settings).stairs!;
    const plan = planOf(settings);
    const at = (way: StairsWay) => ({ x: way.x! * plan.width, y: way.y! * plan.height });
    const parting = STAIRS.walls!(settings, 1).slice(-1);
    // Walked from the start the way up comes before the wall across the flight, and the way down after it.
    const path = plan.path.map((p) => ({ x: p.x - plan.width / 2, y: p.y - plan.height / 2 }));
    const nearest = (to: Point) =>
      path.reduce(
        (best, p, i) => (fromLine(p, to, to) < fromLine(path[best], to, to) ? i : best),
        0,
      );
    const crossed = path.findIndex((p, i) => i > 0 && !isClear(path[i - 1], p, parting));

    expect(nearest(at(up!))).toBeLessThan(crossed - 1);
    expect(nearest(at(down!))).toBeGreaterThan(crossed);
  });

  it('starts as a stone flight two squares long and one wide, going down, its length up the picture', () => {
    expect(STAIRS.spec(STAIRS.defaults)).toMatchObject({
      name: 'Stairs down',
      width: 1,
      height: 2,
      image: true,
      blocksVision: false,
    });
    expect(STAIRS.defaults).toMatchObject({
      going: 'down',
      length: 2,
      width: 1,
      material: 'stone',
    });
    expect(STAIRS.fields.map((f) => f.key)).toEqual([
      'shape',
      'hand',
      'going',
      'length',
      'width',
      'second',
      'diameter',
      'pillar',
      'openFrom',
      'openTo',
      'material',
      'inkLine',
      'inkColor',
      'walls',
      'wallColor',
      'shadow',
      'tag',
      'tagAt',
      'upTag',
      'upTagAt',
      'downTag',
      'downTagAt',
    ]);
  });

  it.each([
    [{ going: 'up' }, 'Stairs up'],
    [{ tag: 'C' }, 'Stairs down C'],
    [{ going: 'up', tag: ' B2 ' }, 'Stairs up B2'],
    [{ tag: '   ' }, 'Stairs down'],
  ] as [Settings, string][])('is named for its way and tag: %o', (settings, name) => {
    expect(STAIRS.spec(of(settings)).name).toBe(name);
  });

  it('takes a tag of up to four characters, without spaces round it; empty is none', () => {
    expect(STAIRS.fields.find((f) => f.key === 'tag')).toMatchObject({
      type: 'text',
      maxLength: TAG_LENGTH,
    });
    expect(tagOf(of({ tag: ' Hall5 ' }))).toBe('Hall');
    expect(tagOf(of({}))).toBe('');
    // Randomize never makes words up.
    expect(
      randomSetting(
        STAIRS.fields.find((f) => f.key === 'tag')!,
        () => 0.7,
      ),
    ).toBe('');
  });

  it('keeps its size within the fields’ bounds', () => {
    expect(STAIRS.spec(of({ width: 40, length: 0 }))).toMatchObject({ width: 10, height: 0.5 });
  });

  it('marks a flight down with a filled dark arrow and one up with an open, pale one outlined dark', () => {
    expect(arrowColors('down')).toEqual({ fill: '#121212', stroke: '#f4f1ea' });
    expect(arrowColors('up')).toEqual({ fill: '#f4f1ea', stroke: '#121212' });
    // The arrow is the first shape filled (the steps are rectangles).
    for (const going of ['down', 'up'] as Going[]) {
      expect(fillsBefore(draw(of({ going })).calls, 'fill')[0]).toBe(arrowColors(going).fill);
    }
  });

  it('has three steps a square, never fewer than two', () => {
    expect(stepCount(3)).toBe(9);
    expect(stepCount(0.5)).toBe(2);
  });

  it('rises up the picture going up and falls going down', () => {
    expect([0, 1, 2].map((i) => stepHeight(i, 3, 'up'))).toEqual([0, 0.5, 1]);
    expect([0, 1, 2].map((i) => stepHeight(i, 3, 'down'))).toEqual([1, 0.5, 0]);
  });

  it.each(['down', 'up'] as Going[])(
    'darkens the steps towards the low end, with Shadow at the low end (%s)',
    (going) => {
      // Ink has plain steps: one rectangle each, from the bottom to the top, then the lines between them.
      const steps = stepCount(2);
      const fills = fillsBefore(draw(of({ going, material: 'ink' })).calls, 'fillRect');
      const first = brightness(fills[0]);
      const last = brightness(fills[steps - 1]);
      expect(going === 'down' ? first > last : first < last).toBe(true);
      const flat = fillsBefore(
        draw(of({ going, material: 'ink', shadow: false })).calls,
        'fillRect',
      );
      expect(new Set(flat.slice(0, steps)).size).toBe(1);
    },
  );

  it('leaves the steps of transparent ink unfilled, the floor showing through, but for the shadow', () => {
    expect(STAIR_MATERIALS['inkClear'].color).toBeNull();
    expect(STAIRS.spec(of({ material: 'inkClear' })).color).toBe(STAIR_MATERIALS['inkClear'].line);
    const steps = stepCount(2);
    const lines = steps - 1;
    // Without the shadow, only the lines between the steps are filled rectangles.
    const plain = fillsBefore(draw(of({ material: 'inkClear', shadow: false })).calls, 'fillRect');
    expect(plain).toEqual(Array(lines).fill(STAIR_MATERIALS['inkClear'].line));
    // With it, a see-through dark on each step but the highest, darker the lower.
    const shaded = fillsBefore(draw(of({ material: 'inkClear' })).calls, 'fillRect').slice(
      0,
      steps - 1,
    );
    expect(shaded.every((f) => f.startsWith('rgba(0, 0, 0,'))).toBe(true);
    const alpha = (f: string) => Number(f.slice(f.lastIndexOf(',') + 1, -1));
    expect(alpha(shaded[0])).toBeLessThan(alpha(shaded[shaded.length - 1])); // down: the top is the lowest
  });

  it.each(Object.keys(STAIR_MATERIALS))('draws within its canvas, tag and all (%s)', (material) => {
    const { spec, calls } = draw(of({ material, width: 2, length: 3, tag: 'B' }));
    const w = spec.width * PX_PER_SQUARE;
    const h = spec.height * PX_PER_SQUARE;
    const points = placedPoints(calls);
    expect(points.length).toBeGreaterThan(0);
    for (const p of points) {
      expect(p.x).toBeGreaterThanOrEqual(-0.5);
      expect(p.x).toBeLessThanOrEqual(w + 0.5);
      expect(p.y).toBeGreaterThanOrEqual(-0.5);
      expect(p.y).toBeLessThanOrEqual(h + 0.5);
    }
    expect(calls.filter((c) => c.name === 'fillText').map((c) => c.args[0])).toEqual(['B']);
  });

  it('draws ink lines from their usual width up to five times as thick, with Line thickness', () => {
    const field = STAIRS.fields.find((f) => f.key === 'inkLine')!;
    expect(field).toMatchObject({ type: 'slider', min: 1, max: THICKEST_INK });
    expect(THICKEST_INK).toBe(5);
    expect(STAIRS.defaults['inkLine']).toBe(1);
    // Only ink has it: stone and wood keep their lines.
    expect(
      ['stone', 'wood', 'ink', 'inkClear'].map((material) => field.showIf!(of({ material }))),
    ).toEqual([false, false, true, true]);
    const across = PX_PER_SQUARE;
    const thinnest = lineWidthOf(of({ material: 'ink' }), across);
    expect(thinnest).toBeCloseTo(2.8);
    expect(lineWidthOf(of({ material: 'ink', inkLine: 5 }), across)).toBeCloseTo(thinnest * 5);
    expect(lineWidthOf(of({ material: 'inkClear', inkLine: 20 }), across)).toBeCloseTo(
      thinnest * 5,
    );
    expect(lineWidthOf(of({ material: 'stone', inkLine: 8 }), across)).toBeCloseTo(thinnest);
    // The lines between the steps are as thick: the last rectangles drawn before the outline.
    const heights = (inkLine: number) =>
      draw(of({ material: 'inkClear', shadow: false, inkLine }))
        .calls.filter((c) => c.name === 'fillRect')
        .map((c) => (c.args as number[])[3]);
    expect(new Set(heights(1))).toEqual(new Set([thinnest]));
    expect(heights(4).every((h) => Math.abs(h - thinnest * 4) < 1e-9)).toBe(true);
  });

  it.each(
    Object.keys(STAIR_MATERIALS).flatMap((material) =>
      [1, 3, 5].map((inkLine) => [material, inkLine]),
    ),
  )(
    'draws its outline no thicker than the lines between the steps (%s, Line thickness %d)',
    (material, inkLine) => {
      const settings = of({ material, inkLine, width: 2 });
      const calls = draw(settings).calls;
      const outline = calls.findIndex((c) => c.name === 'strokeRect');
      const widths = calls
        .slice(0, outline)
        .filter((c) => c.name === 'set lineWidth')
        .map((c) => c.args[0]);
      expect(widths[widths.length - 1]).toBe(lineWidthOf(settings, 2 * PX_PER_SQUARE));
    },
  );

  it.each(['ink', 'inkClear'])(
    'keeps its thickest ink lines within its canvas (%s)',
    (material) => {
      const { spec, calls } = draw(of({ material, inkLine: THICKEST_INK, width: 3, length: 2 }));
      for (const p of placedPoints(calls)) {
        expect(p.x).toBeGreaterThanOrEqual(-0.5);
        expect(p.x).toBeLessThanOrEqual(spec.width * PX_PER_SQUARE + 0.5);
        expect(p.y).toBeGreaterThanOrEqual(-0.5);
        expect(p.y).toBeLessThanOrEqual(spec.height * PX_PER_SQUARE + 0.5);
      }
    },
  );

  it('draws the ink lines in the Line color, black unless chosen', () => {
    const field = STAIRS.fields.find((f) => f.key === 'inkColor')!;
    expect(field.type).toBe('color');
    expect(STAIRS.defaults['inkColor']).toBe(INK);
    expect(
      ['stone', 'wood', 'ink', 'inkClear'].map((material) => field.showIf!(of({ material }))),
    ).toEqual([false, false, true, true]);
    expect(lineColorOf(of({ material: 'inkClear', inkColor: '#ffffff' }))).toBe('#ffffff');
    expect(lineColorOf(of({ material: 'ink' }))).toBe(INK);
    // Not a color, or not ink: the material's own.
    expect(lineColorOf(of({ material: 'inkClear', inkColor: 'white' }))).toBe(INK);
    expect(lineColorOf(of({ material: 'stone', inkColor: '#ffffff' }))).toBe(
      STAIR_MATERIALS['stone'].line,
    );
    // The lines between the steps and the outline; the arrow keeps its own colors.
    const calls = draw(of({ material: 'inkClear', shadow: false, inkColor: '#e0e0e0' })).calls;
    expect(new Set(fillsBefore(calls, 'fillRect'))).toEqual(new Set(['#e0e0e0']));
    const stroke = calls.filter((c) => c.name === 'set strokeStyle').map((c) => c.args[0]);
    expect(stroke[0]).toBe('#e0e0e0');
    expect(fillsBefore(calls, 'fill')[0]).toBe(arrowColors('down').fill);
    // A transparent flight is that color on the map where its picture is not shown.
    expect(STAIRS.spec(of({ material: 'inkClear', inkColor: '#e0e0e0' })).color).toBe('#e0e0e0');
  });

  describe('Limestone', () => {
    const limestone = ROCK_TYPES['limestone'];
    const mean = (pixels: Uint8ClampedArray, from: number, to: number) => {
      let sum = 0;
      for (let i = from * 4; i < to * 4; i += 4) {
        sum += pixels[i] + pixels[i + 1] + pixels[i + 2];
      }
      return sum / (to - from) / 3;
    };

    it('is a material after Stone, with the Stone generator’s Limestone colors', () => {
      expect(Object.keys(STAIR_MATERIALS).slice(0, 2)).toEqual(['stone', 'limestone']);
      expect(STAIR_MATERIALS['limestone']).toMatchObject({
        label: 'Limestone',
        rock: 'limestone',
        color: limestone.b,
      });
      expect(STAIRS.spec(of({ material: 'limestone' })).color).toBe(limestone.b);
    });

    it('textures every pixel of the steps, opaque, about as light as limestone', () => {
      const pixels = rockStepPixels('limestone', 140, 420, Array(9).fill(0), 5);
      expect(pixels.length).toBe(140 * 420 * 4);
      expect(pixels.every((v, i) => i % 4 !== 3 || v === 255)).toBe(true);
      const middle = channels(limestone.b).reduce((a, c) => a + c, 0) / 3;
      expect(Math.abs(mean(pixels, 0, 140 * 420) - middle)).toBeLessThan(40);
      // Not one flat color: the noise shows.
      const values = new Set<number>();
      for (let i = 0; i < pixels.length; i += 4) {
        values.add(pixels[i]);
      }
      expect(values.size).toBeGreaterThan(20);
    });

    it('darkens each step as much as it is told, from the bottom', () => {
      const dark = [0.45, 0.3, 0.15, 0];
      const light = rockStepPixels('limestone', 140, 140, [0, 0, 0, 0], 5);
      const shaded = rockStepPixels('limestone', 140, 140, dark, 5);
      const rows = 140 / 4;
      // The bottom step (the last rows) is darkest, the top one as it was.
      const bottom = 140 * (140 - rows);
      expect(mean(shaded, bottom, 140 * 140) / mean(light, bottom, 140 * 140)).toBeCloseTo(0.55, 1);
      expect(mean(shaded, 0, 140 * rows)).toBeCloseTo(mean(light, 0, 140 * rows), 5);
    });

    it('is the same for the same seed, another for another', () => {
      const one = rockStepPixels('limestone', 70, 70, [0, 0], 1);
      expect(rockStepPixels('limestone', 70, 70, [0, 0], 1)).toEqual(one);
      expect(rockStepPixels('limestone', 70, 70, [0, 0], 2)).not.toEqual(one);
    });

    it('textures a large flight a block of pixels at a time, never more than so many samples', () => {
      expect(textureBlock(140, 280)).toBe(1);
      expect(textureBlock(700, 700)).toBe(2);
      // The largest flight, 10 squares by 20.
      const block = textureBlock(1400, 2800);
      expect(block).toBe(4);
      expect(Math.ceil(1400 / block) * Math.ceil(2800 / block)).toBeLessThanOrEqual(MOST_SAMPLES);
    });

    it('makes the same texture once, kept for the next redraw', () => {
      const dark = [0, 0.2];
      expect(rockStepPixels('limestone', 70, 70, dark, 9)).toBe(
        rockStepPixels('limestone', 70, 70, [...dark], 9),
      );
    });

    it('textures a 700 × 700 picture a 2 × 2 block at a time', () => {
      const pixels = rockStepPixels('limestone', 700, 700, Array(15).fill(0), 3);
      const at = (x: number, y: number) =>
        Array.from(pixels.slice((y * 700 + x) * 4, (y * 700 + x) * 4 + 4));
      expect(at(11, 21)).toEqual(at(10, 20));
      expect(at(10, 21)).toEqual(at(10, 20));
    });

    it('puts the texture beneath the lines, the step lines and the arrow drawn over it', () => {
      const { spec, calls } = draw(of({ material: 'limestone' }));
      const put = calls.findIndex((c) => c.name === 'putImageData');
      expect(put).toBeGreaterThan(-1);
      const image = calls[put].args[0] as { width: number; height: number };
      expect([image.width, image.height]).toEqual([
        spec.width * PX_PER_SQUARE,
        spec.height * PX_PER_SQUARE,
      ]);
      // No flat steps beneath it; the lines between the steps after it.
      expect(calls.slice(0, put).some((c) => c.name === 'fillRect')).toBe(false);
      expect(calls.slice(put).filter((c) => c.name === 'fillRect').length).toBe(
        (stepCount(2) - 1) * 2,
      );
      expect(calls.findIndex((c) => c.name === 'fill')).toBeGreaterThan(put);
    });
  });

  describe('shapes', () => {
    const SHAPES = ['straight', 'quarter', 'lTurn', 'spiral'];
    const field = (key: string) => STAIRS.fields.find((f) => f.key === key)!;

    it('offers each shape with its icon, straight first', () => {
      const shape = field('shape');
      expect(shape.type === 'select' && shape.options.map((o) => [o.value, o.icon])).toEqual([
        ['straight', 'stairs-straight'],
        ['quarter', 'stairs-quarter'],
        ['lTurn', 'stairs-l-turn'],
        ['spiral', 'stairs-spiral'],
      ]);
      expect(shapeOf(of({}))).toBe('straight');
      expect(shapeOf(of({ shape: 'zigzag' }))).toBe('straight');
    });

    it('asks which way it turns, and for the sizes it has', () => {
      const shown = (shape: string) =>
        STAIRS.fields.filter((f) => !f.showIf || f.showIf(of({ shape }))).map((f) => f.key);
      expect(shown('straight')).not.toContain('hand');
      expect(shown('quarter')).toEqual(expect.arrayContaining(['hand', 'length', 'width']));
      expect(shown('quarter')).not.toContain('second');
      expect(shown('lTurn')).toEqual(expect.arrayContaining(['hand', 'length', 'width', 'second']));
      expect(shown('spiral')).toEqual(
        expect.arrayContaining(['hand', 'diameter', 'pillar', 'openFrom', 'openTo']),
      );
      expect(shown('spiral')).not.toContain('length');
      expect(shown('spiral')).not.toContain('width');
      expect(shown('lTurn')).not.toContain('openFrom');
    });

    it('goes up and down only as a spiral', () => {
      const going = field('going');
      const upDown =
        going.type === 'select' ? going.options.find((o) => o.value === 'upDown')! : null;
      expect(SHAPES.filter((shape) => upDown!.showIf!(of({ shape })))).toEqual(['spiral']);
      expect(wayOf(of({ shape: 'spiral', going: 'upDown' }))).toBe('upDown');
      expect(wayOf(of({ shape: 'lTurn', going: 'upDown' }))).toBe('down');
    });

    it.each([
      [{ shape: 'quarter', width: 1, length: 3 }, 1, 3, 'Stairs down'],
      [{ shape: 'lTurn', width: 1, length: 2, second: 2 }, 3, 2, 'Stairs down'],
      [{ shape: 'spiral', diameter: 3, going: 'upDown' }, 3, 3, 'Spiral stairs up and down'],
      [
        { shape: 'spiral', openFrom: 90, openTo: 180, going: 'up', tag: 'C' },
        2,
        2,
        'Spiral stairs up C',
      ],
    ] as [Settings, number, number, string][])(
      'is as large as its shape: %o',
      (settings, width, height, name) => {
        expect(STAIRS.spec(of(settings))).toMatchObject({ width, height, name });
        expect(planOf(of(settings))).toMatchObject({ width, height });
      },
    );

    it('lies lower step by step going down, higher going up, and up and down from both ends', () => {
      expect(treadLows(3, 'down')).toEqual([0, 0.5, 1]);
      expect(treadLows(3, 'up')).toEqual([1, 0.5, 0]);
      // Entered at both ends, half way between: up from its start, down from its end, the highest step beside the
      // lowest where they meet.
      expect(treadLows(4, 'upDown')).toEqual([0.25, 0, 1, 0.75]);
    });

    it('has one arrow, or going up and down two from both ends, where it is entered', () => {
      expect(pathArrows(100, 50, 'down')).toEqual([{ from: 10, to: 94, going: 'down' }]);
      // Up from its start, down from its end, each stopping short of where they meet.
      expect(pathArrows(100, 50, 'upDown', 60)).toEqual([
        { from: 10, to: 57, going: 'up' },
        { from: 90, to: 63, going: 'down' },
      ]);
      expect(pathArrows(100, 50, 'upDown')).toEqual([
        { from: 10, to: 47, going: 'up' },
        { from: 90, to: 53, going: 'down' },
      ]);
    });

    it('has a tag for each way going up and down, each with its position, in place of one', () => {
      const shown = (settings: Settings) =>
        STAIRS.fields.filter((f) => !f.showIf || f.showIf(of(settings))).map((f) => f.key);
      const upDown = { shape: 'spiral', going: 'upDown' };
      expect(shown(upDown)).toEqual(expect.arrayContaining(['upTag', 'downTag']));
      expect(shown(upDown)).not.toContain('tag');
      expect(shown(upDown)).not.toContain('upTagAt');
      expect(shown({ ...upDown, upTag: 'A', downTag: 'B' })).toEqual(
        expect.arrayContaining(['upTag', 'upTagAt', 'downTag', 'downTagAt']),
      );
      expect(shown({ shape: 'spiral', going: 'up' })).not.toContain('upTag');
      // Each tag starts a line, its position beside it.
      expect(STAIRS.fields.filter((f) => f.newLine).map((f) => f.key)).toEqual([
        'tag',
        'upTag',
        'downTag',
      ]);
      const keys = STAIRS.fields.map((f) => f.key);
      for (const tag of ['tag', 'upTag', 'downTag']) {
        expect(keys[keys.indexOf(tag) + 1]).toBe(`${tag}At`);
      }
    });

    it.each([
      [{ upTag: 'A', downTag: 'B' }, 'Spiral stairs up A and down B'],
      [{ downTag: 'B' }, 'Spiral stairs up and down B'],
      [{ tag: 'C' }, 'Spiral stairs up and down'],
    ] as [Settings, string][])('names a spiral going up and down by its tags: %o', (tags, name) => {
      expect(STAIRS.spec(of({ shape: 'spiral', going: 'upDown', ...tags })).name).toBe(name);
    });

    it.each(['top', 'middle', 'bottom'])(
      'writes both tags going up and down, each on its own way, at its %s',
      (place) => {
        const { calls } = draw(
          of({
            shape: 'spiral',
            going: 'upDown',
            upTag: 'A',
            upTagAt: place,
            downTag: 'B',
            downTagAt: place,
          }),
        );
        const texts = calls.filter((c) => c.name === 'fillText');
        expect(texts.map((c) => c.args[0])).toEqual(['A', 'B']);
        // The way up runs round the left (turning right, from the bottom), the way down round the right.
        const [a, b] = texts.map((c) => c.args[1] as number);
        expect(a).toBeLessThan(PX_PER_SQUARE);
        expect(b).toBeGreaterThan(PX_PER_SQUARE);
      },
    );

    it('keeps the arrows clear of the tag at either end, and on its shaft in the middle', () => {
      const arrow = { from: 10, to: 90, going: 'up' as const };
      expect(clearOfTag([arrow], 5, 10, 20)).toEqual([{ ...arrow, from: 15 }]);
      expect(clearOfTag([arrow], 95, 10, 20)).toEqual([{ ...arrow, to: 85 }]);
      expect(clearOfTag([arrow], 50, 10, 20)).toEqual([arrow]);
      // Backwards, it keeps its way.
      expect(clearOfTag([{ from: 47, to: 10, going: 'down' }], 50, 10, 20)).toEqual([
        { from: 40, to: 10, going: 'down' },
      ]);
      // Too short a rest, and it runs as it would.
      expect(clearOfTag([arrow], 5, 70, 20)).toEqual([arrow]);
    });

    it('bends the arrow with the line it follows, its tip where the line ends', () => {
      const line = [
        { x: 0, y: 100 },
        { x: 0, y: 50 },
        { x: 50, y: 0 },
      ];
      const outline = pathArrowOutline(line, 20, 18, 7);
      expect(outline).toContainEqual({ x: 50, y: 0 });
      // The shaft follows the line, as wide as asked.
      expect(outline[0]).toEqual({ x: 3.5, y: 100 });
      expect(outline[outline.length - 1]).toEqual({ x: -3.5, y: 100 });
    });

    it.each(
      [...SHAPES.slice(1), 'spiral open 90–180'].flatMap((shape) =>
        Object.keys(STAIR_MATERIALS).flatMap((material) =>
          ['right', 'left'].map((hand) => [shape, material, hand]),
        ),
      ),
    )('draws %s in %s, turning %s, within its canvas, tag and all', (shape, material, hand) => {
      const opening: Settings = shape === 'spiral open 90–180' ? { openFrom: 90, openTo: 180 } : {};
      const going = shape.startsWith('spiral') ? 'upDown' : 'up';
      const { spec, calls } = draw(
        of({
          shape: shape.split(' ')[0],
          ...opening,
          material,
          hand,
          going,
          tag: 'B',
          tagAt: 'middle',
          upTag: 'B',
          upTagAt: 'middle',
        }),
      );
      const points = placedPoints(calls);
      expect(points.length).toBeGreaterThan(0);
      for (const p of points) {
        expect(p.x).toBeGreaterThanOrEqual(-0.5);
        expect(p.x).toBeLessThanOrEqual(spec.width * PX_PER_SQUARE + 0.5);
        expect(p.y).toBeGreaterThanOrEqual(-0.5);
        expect(p.y).toBeLessThanOrEqual(spec.height * PX_PER_SQUARE + 0.5);
      }
      expect(calls.filter((c) => c.name === 'fillText').map((c) => c.args[0])).toEqual(['B']);
    });

    it('draws a spiral going up and down with an open arrow and a filled one', () => {
      const { calls } = draw(
        of({ shape: 'spiral', material: 'inkClear', going: 'upDown', shadow: false }),
      );
      // The steps of transparent ink are not filled: the fills are the two arrows'.
      expect(fillsBefore(calls, 'fill')).toEqual([
        arrowColors('up').fill,
        arrowColors('down').fill,
      ]);
    });

    it('draws a spiral’s pillar, and none at 0', () => {
      const arcs = (pillar: number) =>
        draw(of({ shape: 'spiral', material: 'ink', pillar })).calls.filter(
          (c) => c.name === 'arc',
        );
      expect(arcs(0.5)).toHaveLength(1);
      expect((arcs(0.5)[0].args as number[])[2]).toBeCloseTo(
        (0.5 * (2 * PX_PER_SQUARE - 2.8)) / 2,
        0,
      );
      expect(arcs(0)).toHaveLength(0);
    });

    it('textures limestone only where the steps are, the rest clear', () => {
      const { calls } = draw(
        of({ shape: 'spiral', openFrom: 90, openTo: 180, material: 'limestone' }),
      );
      const image = calls.find((c) => c.name === 'putImageData')!.args[0] as {
        width: number;
        data: Uint8ClampedArray;
      };
      const alpha = (x: number, y: number) => image.data[(y * image.width + x) * 4 + 3];
      // The open quarter, bottom right, and the corners are clear; the top left is stone.
      expect(alpha(210, 210)).toBe(0);
      expect(alpha(2, 2)).toBe(0);
      expect(alpha(70, 70)).toBe(255);
      expect(alpha(70, 210)).toBe(255);
    });

    it('brings no map walls unless asked', () => {
      expect(STAIRS.walls!(of({}), 1)).toEqual([]);
    });

    it('brings thin map walls along its sides, from its middle, its ends open', () => {
      const walls = STAIRS.walls!(of({ walls: true }), 1);
      expect(walls.every((w) => w.kind === 'WALL' && !w.open && w.thickness === 'THIN')).toBe(true);
      // In the Wall color, black unless chosen: the picture shows no walls of its own.
      expect(walls.every((w) => w.color === WALL_COLOR)).toBe(true);
      const sides = walls.map((w) => [w.x1, w.x2, Math.min(w.y1, w.y2), Math.max(w.y1, w.y2)]);
      expect(sides.sort()).toEqual([
        [-0.5, -0.5, -1, 1],
        [0.5, 0.5, -1, 1],
      ]);
    });

    it('draws its walls in the Wall color, black unless chosen, offered once it has walls', () => {
      const field = STAIRS.fields.find((f) => f.key === 'wallColor')!;
      expect(field.type).toBe('color');
      expect(STAIRS.defaults['wallColor']).toBe(WALL_COLOR);
      expect(WALL_COLOR).toBe('#000000');
      expect([false, true].map((walls) => field.showIf!(of({ walls })))).toEqual([false, true]);

      const colors = (more: Settings) =>
        new Set(STAIRS.walls!(of({ walls: true, ...more }), 1).map((w) => w.color));
      expect(colors({ wallColor: '#8b8680' })).toEqual(new Set(['#8b8680']));
      // Every wall, the spiral's pillar and the one where the ways up and down meet too.
      expect(colors({ shape: 'spiral', going: 'upDown', wallColor: '#C19A49' })).toEqual(
        new Set(['#c19a49']),
      );
      // Missing, as in a flight made before there was a Wall color, or not a color: black.
      const before = of({});
      delete before['wallColor'];
      expect(wallColorOf(before)).toBe(WALL_COLOR);
      expect(wallColorOf(of({ wallColor: 'red' }))).toBe(WALL_COLOR);
      // The picture does not change with it.
      expect(draw(of({ walls: true, wallColor: '#8b8680' })).calls).toEqual(
        draw(of({ walls: true })).calls,
      );
    });

    it('brings walls round a spiral and its pillar, as far from its middle as its edge and pillar', () => {
      const walls = STAIRS.walls!(of({ shape: 'spiral', walls: true, pillar: 0.5 }), 1);
      const across = (w: (typeof walls)[number]) =>
        Math.abs(Math.hypot(w.x1, w.y1) - Math.hypot(w.x2, w.y2)) > 0.4;
      // No wall across the steps, going one way.
      expect(walls.some(across)).toBe(false);
      // Going up and down, one where the way up meets the way down, from the pillar to the edge, opposite the opening.
      const upDown = STAIRS.walls!(
        of({ shape: 'spiral', walls: true, pillar: 0.5, going: 'upDown' }),
        1,
      );
      expect(upDown).toHaveLength(walls.length + 1);
      const parting = upDown.filter(across);
      expect(parting).toHaveLength(1);
      expect(parting[0].y1 + parting[0].y2).toBeLessThan(0);
      const distances = walls.flatMap((w) => [Math.hypot(w.x1, w.y1), Math.hypot(w.x2, w.y2)]);
      expect(distances.every((d) => Math.abs(d - 1) < 1e-5 || Math.abs(d - 0.5) < 1e-5)).toBe(true);
      expect(distances.some((d) => Math.abs(d - 0.5) < 1e-5)).toBe(true);
    });
  });

  it('draws no tag without one', () => {
    expect(draw(of({})).calls.some((c) => c.name === 'fillText')).toBe(false);
  });

  it('fits a long tag in a narrow flight, its letters smaller, under the arrow’s tail', () => {
    const across = 0.5 * PX_PER_SQUARE;
    const short = tagBox('A', across, 3 * PX_PER_SQUARE);
    const long = tagBox('Hall', across, 3 * PX_PER_SQUARE);
    expect(long.width).toBeGreaterThan(short.width);
    expect(long.width).toBeLessThanOrEqual(across);
    // Four letters fit a half-square flight at their full size; more would be smaller.
    expect(long.font).toBe(short.font);
    const longer = tagBox('ABCDEFGH', across, 3 * PX_PER_SQUARE);
    expect(longer.width).toBeLessThanOrEqual(across);
    expect(longer.font).toBeLessThan(short.font);
  });

  it.each([
    ['top', -1],
    ['middle', 0],
    ['bottom', 1],
  ] as [TagPlace, number][])('writes the tag at the %s of the flight', (place, side) => {
    const length = 3 * PX_PER_SQUARE;
    const box = tagBox('A', PX_PER_SQUARE, length, place);
    expect(Math.sign(Math.round(box.y / 10))).toBe(side);
    const outline = arrowOutline(PX_PER_SQUARE, length, box.room);
    const tail = Math.max(...outline.map((p) => p.y));
    const tip = Math.min(...outline.map((p) => p.y));
    const edge = { top: box.y - box.height / 2, bottom: box.y + box.height / 2 };
    if (place === 'top') {
      // The head stops below the tag; the tail stays where it was.
      expect(tip).toBeGreaterThan(edge.bottom);
      expect(tail).toBe(length * 0.36);
    } else if (place === 'bottom') {
      expect(tail).toBeLessThan(edge.top);
      expect(tip).toBe(-length * 0.38);
    } else {
      // On the shaft: the arrow runs its usual length beneath it.
      expect(box.room).toBeUndefined();
      expect(edge.top).toBeGreaterThan(outline[1].y);
      expect(edge.bottom).toBeLessThan(tail);
    }
  });

  it('shows the tag position only with a tag, at the top unless chosen', () => {
    const field = STAIRS.fields.find((f) => f.key === 'tagAt')!;
    expect(field.showIf!(of({}))).toBe(false);
    expect(field.showIf!(of({ tag: 'A' }))).toBe(true);
    expect(STAIRS.defaults['tagAt']).toBe('top');
    const h = 3 * PX_PER_SQUARE;
    // The box's middle, from the top of the picture (the flight is drawn about its middle).
    const tagY = (settings: Settings) => {
      const box = draw(of({ tag: 'A', ...settings })).calls.find((c) => c.name === 'roundRect')!;
      const [, y, , height] = box.args as number[];
      return h / 2 + y + height / 2;
    };
    expect(tagY({})).toBeLessThan(h / 3);
    expect(tagY({ tagAt: 'middle' })).toBeGreaterThan(h / 4);
    expect(tagY({ tagAt: 'middle' })).toBeLessThan((h * 3) / 4);
    expect(tagY({ tagAt: 'bottom' })).toBeGreaterThan((h * 2) / 3);
    // Anything else is the top.
    expect(tagY({ tagAt: 'side' })).toBe(tagY({}));
  });

  it('runs the arrow its usual length when the room a tag leaves is too short for it', () => {
    const usual = arrowOutline(PX_PER_SQUARE, PX_PER_SQUARE);
    expect(arrowOutline(PX_PER_SQUARE, PX_PER_SQUARE, { from: 5, to: 0 })).toEqual(usual);
  });

  it('points the arrow up the flight, its head no wider than half of it', () => {
    const outline = arrowOutline(280, 420);
    const tip = outline.reduce((a, b) => (b.y < a.y ? b : a));
    expect(tip).toEqual({ x: 0, y: -420 * 0.38 });
    expect(Math.max(...outline.map((p) => p.x)) * 2).toBeCloseTo(140);
    expect(outline.every((p) => Math.abs(p.y) < 210)).toBe(true);
  });

  it('draws the same picture for the same seed', () => {
    expect(draw(of({}), 3).calls).toEqual(draw(of({}), 3).calls);
  });
});
