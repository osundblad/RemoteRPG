import { describe, expect, it } from 'vitest';
import { placedPoints, recordingContext } from '../../testing/recording-context';
import { channels, PX_PER_SQUARE, randomSetting, Settings } from './object-generator';
import { GENERATORS } from './objects-archive';
import {
  arrowColors,
  arrowOutline,
  Going,
  STAIR_MATERIALS,
  STAIRS,
  stepCount,
  stepHeight,
  TAG_LENGTH,
  INK,
  lineColorOf,
  THICKEST_INK,
  lineWidthOf,
  TagPlace,
  tagBox,
  tagOf,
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

  it('starts as a stone flight three squares long and one wide, going down, its length up the picture', () => {
    expect(STAIRS.spec(STAIRS.defaults)).toMatchObject({
      name: 'Stairs down',
      width: 1,
      height: 3,
      image: true,
      blocksVision: false,
    });
    expect(STAIRS.defaults).toMatchObject({
      going: 'down',
      length: 3,
      width: 1,
      material: 'stone',
    });
    expect(STAIRS.fields.map((f) => f.key)).toEqual([
      'going',
      'length',
      'width',
      'material',
      'inkLine',
      'inkColor',
      'shadow',
      'tag',
      'tagAt',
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
      const steps = stepCount(3);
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
    const steps = stepCount(3);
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
