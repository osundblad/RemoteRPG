import { describe, expect, it } from 'vitest';
import { furniturePiece } from '../../testing/furniture-piece';
import { placedPoints, recordingContext } from '../../testing/recording-context';
import {
  Bed,
  BED_KINDS,
  BedKind,
  bedParts,
  bedPatternChance,
  drawBed,
  FRAMED,
  FUR_COLORS,
  FUR_LARGEST,
  FUR_OVER,
  FURS,
  hairLength,
  peltHairs,
  strawHeap,
  withinPicture,
} from './beds';
import { peltInside } from './carpet-shape';
import { pastFold } from './carpet-fold';
import { cushionOf, drawParts, isStuffed, stuffedOf } from './part-drawing';
import { boxOf, Part, Strand } from './parts';
import { bedOf, FURNITURE } from './furniture';
import { CLOTH } from './carpets';
import { PX_PER_SQUARE, Settings } from './object-generator';
import { wornColor } from './worn-wood';

const SEEDS = Array.from({ length: 60 }, (_, i) => i * 7919 + 1);

/** The settings of a bed of the type, sized as picking the type sizes it. */
const settingsOf = (kind: BedKind, more: Settings = {}): Settings => ({
  ...FURNITURE.adjust!('bedType', { ...FURNITURE.defaults, ...furniturePiece(kind) }),
  ...more,
});
const bed = (kind: BedKind, more: Settings = {}, seed = 3): Bed =>
  bedOf(settingsOf(kind, more), seed);
/** Whether a part is of the fur: its skin, or its hairs. */
const ofFur = (p: Part) => p.outline === 'pelt' || p.material === 'fur';

// Several tests make a hundred or more beds, fur and all: one to two seconds each alone, past Vitest's 5 s by itself
// when the whole suite shares the machine (8 s seen), so they get the time the other generator specs have.
describe('beds', { timeout: 30_000 }, () => {
  it('come in seven types, each sized to fit when picked', () => {
    expect(Object.keys(BED_KINDS)).toEqual([
      'singleBed',
      'doubleBed',
      'fourPoster',
      'bunk',
      'cot',
      'pallet',
      'bedroll',
    ]);
    for (const [kind, k] of Object.entries(BED_KINDS)) {
      expect(FURNITURE.spec(settingsOf(kind as BedKind))).toMatchObject({
        name: k.name,
        width: k.width,
        height: k.length,
        round: false,
        image: true,
        overhead: false,
        color: CLOTH['red'].color,
      });
    }
  });

  it.each(Object.keys(BED_KINDS))(
    'lays out a %s within its picture when made and whole',
    (kind) => {
      const b = bed(kind as BedKind, { messiness: 0, wear: 0, fur: true });
      const parts = bedParts(b);
      expect(parts.length).toBeGreaterThan(2);
      // The fur may reach past the bed (see below).
      for (const part of parts.filter((p) => !ofFur(p))) {
        const box = boxOf(part.shape);
        expect(box.x, `${kind} ${part.role}`).toBeGreaterThanOrEqual(-0.5);
        expect(box.y).toBeGreaterThanOrEqual(-0.5);
        expect(box.x + box.w).toBeLessThanOrEqual(b.width + 0.5);
        expect(box.y + box.h).toBeLessThanOrEqual(b.height + 0.5);
        // Only the fur lies turned, wherever it was thrown; no cloth of a bed has a fringe.
        expect(part.move === undefined || ofFur(part)).toBe(true);
        expect(part.fringe).toBeUndefined();
      }
    },
  );

  it('shows the settings each kind has', () => {
    const shown = (kind: string, more: Settings = {}) =>
      FURNITURE.fields
        .filter(
          (f) => !f.showIf || f.showIf({ ...FURNITURE.defaults, ...furniturePiece(kind), ...more }),
        )
        .map((f) => f.key);
    expect(shown('doubleBed')).toEqual(
      expect.arrayContaining([
        'material',
        'paint',
        'color',
        'blanketPattern',
        'pillows',
        'sheet',
        'fur',
        'messiness',
        'wear',
      ]),
    );
    expect(shown('doubleBed')).not.toContain('canopy');
    expect(shown('fourPoster')).toContain('canopy');
    expect(shown('pallet')).not.toContain('material');
    expect(shown('pallet')).not.toContain('sheet');
    expect(shown('bedroll')).not.toContain('pillows');
    expect(shown('bedroll')).toContain('fur');
    // The fur's length, once there is a fur; a bed's linen has no grain to choose.
    expect(shown('doubleBed')).not.toContain('furLength');
    expect(shown('doubleBed', { fur: true })).toEqual(
      expect.arrayContaining(['furColor', 'furSize', 'furLength']),
    );
    expect(shown('doubleBed')).not.toContain('furSize');
    expect(shown('bedroll', { fur: true })).toContain('furLength');
    expect(shown('doubleBed')).not.toContain('grain');
    expect(shown('carpet')).toContain('grain');
    expect(shown('chair')).not.toContain('messiness');
  });

  it('dress the bed: a blanket with its pattern, pillows, a turned-down sheet, a fur', () => {
    const parts = bedParts(
      bed('doubleBed', { blanketPattern: 'band', patternColor: 'gold', fur: true, sheet: true }),
    );
    const blanket = parts.find((p) => p.group === 'blanket' && p.pattern);
    expect(blanket?.pattern).toMatchObject({ pattern: 'band', color: CLOTH['gold'].color });
    expect(blanket?.cloth).toBe(CLOTH['red'].color);
    expect(parts.filter((p) => p.role === 'pillow')).toHaveLength(2);
    // The turned-down sheet over the blanket's top, and the sheet under all.
    expect(parts.filter((p) => p.cloth === '#e6e1d4' && p.role === 'bedding')).toHaveLength(2);
    // The fur: its skin and undercoat, and thousands of hairs of its pelt's color over it.
    expect(parts.some((p) => p.outline === 'pelt')).toBe(true);
    const fur = parts.find((p) => p.material === 'fur');
    expect(FURS).toContain(fur?.cloth);
    expect(fur?.strands?.length).toBeGreaterThan(1000);
    // Pillows stuffed as pillows are, not cloth lying flat.
    const pillows = parts.filter((p) => p.role === 'pillow');
    expect(pillows.every((p) => p.outline === 'pillow' && isStuffed(p))).toBe(true);
    expect(parts.filter((p) => p.role === 'bedding').some(isStuffed)).toBe(false);
    // In linen a little different from the sheets', so they stand out on them.
    expect(pillows.every((p) => p.cloth !== '#e6e1d4' && p.cloth === pillows[0].cloth)).toBe(true);
    const plain = bedParts(bed('doubleBed', { pillows: 'none', sheet: false, fur: false }));
    expect(plain.filter((p) => p.role === 'pillow')).toHaveLength(0);
    expect(plain.some((p) => p.cloth === '#e6e1d4')).toBe(false);
    expect(plain.some((p) => p.outline === 'pelt' || p.material === 'fur')).toBe(false);
  });

  it("may have no blanket: then a framed bed shows its sheet, and the blanket's settings are put away", () => {
    const field = FURNITURE.fields.find((f) => f.key === 'blanketPattern')!;
    expect(field.label).toBe('Blanket');
    expect(field.type === 'select' && field.options.at(-1)).toEqual({
      value: 'none',
      label: 'No blanket',
    });
    const shown = (kind: string, more: Settings = {}) =>
      FURNITURE.fields
        .filter(
          (f) => !f.showIf || f.showIf({ ...FURNITURE.defaults, ...furniturePiece(kind), ...more }),
        )
        .map((f) => f.key);
    const bare = shown('doubleBed', { blanketPattern: 'none' });
    for (const key of ['color', 'sheet', 'patternColor', 'borderWidth', 'bandInset', 'bandWidth']) {
      expect(bare).not.toContain(key);
    }
    expect(bare).toContain('blanketPattern');
    // A bedroll's roll keeps its color.
    expect(shown('bedroll', { blanketPattern: 'none' })).toContain('color');

    for (const kind of Object.keys(BED_KINDS) as BedKind[]) {
      const b = bed(kind, { blanketPattern: 'none', sheet: false, messiness: 0.5 });
      expect(b.blanket).toBe(false);
      const parts = bedParts(b);
      expect(
        parts.some((p) => p.group === 'blanket'),
        kind,
      ).toBe(false);
      // A framed bed's sheet over its mattress, ticked or not.
      const framed = !['pallet', 'bedroll'].includes(kind);
      expect(
        parts.some((p) => p.cloth === '#e6e1d4' && p.role === 'bedding'),
        kind,
      ).toBe(framed);
    }
    expect(bed('doubleBed').blanket).toBe(true);
  });

  it('puts two pillows side by side on a wide bed, one on the other on a narrow one', () => {
    const pillowsOf = (kind: BedKind) =>
      bedParts(bed(kind, { pillows: 'two', messiness: 0 })).filter((p) => p.role === 'pillow');
    const [a, b] = pillowsOf('doubleBed').map((p) => boxOf(p.shape));
    expect(b.x).toBeGreaterThan(a.x + a.w * 0.9);
    const [c, d] = pillowsOf('singleBed').map((p) => boxOf(p.shape));
    expect(d.x).toBeCloseTo(c.x, 6);
    expect(d.y).toBeGreaterThan(c.y);
  });

  it('pulls the bedding about the messier the bed: the blanket, the pillows', () => {
    const moved = (messiness: number) =>
      SEEDS.reduce((sum, seed) => {
        // Without the fur, which lies anywhere however neat the bed is (see below).
        const parts = bedParts(bed('doubleBed', { messiness, wear: 0 }, seed));
        return (
          sum +
          parts.reduce(
            (s, p) =>
              s + (p.move ? Math.hypot(p.move.dx, p.move.dy) + Math.abs(p.move.turn) * 50 : 0),
            0,
          )
        );
      }, 0);
    expect(moved(0)).toBe(0);
    expect(moved(0.9)).toBeGreaterThan(moved(0.3) * 2);
    // The turned-down sheet moves with the blanket.
    const parts = bedParts(bed('doubleBed', { messiness: 0.8, sheet: true }, 5));
    const blanket = parts.filter((p) => p.group === 'blanket');
    expect(blanket).toHaveLength(2);
    expect(JSON.stringify(blanket[0].move)).toBe(JSON.stringify(blanket[1].move));
  });

  it('crumples the bedding the messier the bed: the blanket in deep folds from a little messy, the linen less', () => {
    const crumpleOf = (messiness: number) => {
      const b = bed('doubleBed', { messiness, sheet: true, pillows: 'two' });
      const parts = bedParts(b);
      const linen = parts.filter((p) => p.cloth === '#e6e1d4' && p.role === 'bedding');
      const blanket = parts.find((p) => p.group === 'blanket' && p.pattern)!;
      // The blanket's picture is drawn crumpled as its part is.
      expect(cushionOf(b, blanket, 0).crumple).toBe(blanket.crumple);
      return {
        blanket: blanket.crumple,
        sheet: linen.find((p) => p.group !== 'blanket')!.crumple,
        turnedDown: linen.find((p) => p.group === 'blanket')!.crumple,
        pillows: parts.filter((p) => p.role === 'pillow').map((p) => stuffedOf(b, p, 0).messiness),
      };
    };
    expect(crumpleOf(0)).toEqual({ blanket: 0, sheet: 0, turnedDown: 0, pillows: [0, 0] });
    // Hardly at all at the default, a little messy.
    expect(crumpleOf(0.15).blanket).toBe(0);
    expect(crumpleOf(FURNITURE.defaults['messiness'] as number).blanket).toBeLessThan(0.02);
    expect(crumpleOf(1)).toEqual({ blanket: 1, sheet: 0.35, turnedDown: 0.3, pillows: [1, 1] });
    let last = 0;
    for (let messiness = 0; messiness <= 1; messiness += 0.1) {
      const now = crumpleOf(messiness).blanket!;
      expect(now).toBeGreaterThanOrEqual(last);
      last = now;
    }
  });

  it('throws a top corner of the blanket back from a little past half messy, the more the messier, the top sheet with it', () => {
    const H = BED_KINDS.doubleBed.length * PX_PER_SQUARE;
    for (const seed of SEEDS.slice(0, 12)) {
      const thrown = (messiness: number, sheet = true) => {
        const parts = bedParts(bed('doubleBed', { messiness, sheet }, seed));
        const blanket = parts.find((p) => p.group === 'blanket' && p.pattern)!;
        const turnedDown = parts.find((p) => p.group === 'blanket' && !p.pattern);
        return { blanket, turnedDown, box: boxOf(blanket.shape) };
      };
      expect(thrown(0).blanket.fold).toBeUndefined();
      expect(thrown(0.35).blanket.fold).toBeUndefined();
      const messy = thrown(1);
      const fold = messy.blanket.fold!;
      // The sheet's underside up; without a sheet, the blanket's own.
      expect(fold.underside).toBe('#e6e1d4');
      expect(thrown(1, false).blanket.fold!.underside).toBeUndefined();
      // A top corner of its picture turned over, landing within it.
      const { w, h } = messy.box;
      const corners = [
        [0, 0],
        [w, 0],
        [0, h],
        [w, h],
      ].filter(([x, y]) => pastFold(fold, x, y) > 0);
      expect(corners.length).toBeGreaterThanOrEqual(1);
      expect(corners.every(([, y]) => y === 0)).toBe(true);
      // The sheet turned down over the blanket's top: cut along the same line, under the blanket's flap.
      expect(messy.turnedDown!.fold).toEqual({
        x: fold.x,
        y: fold.y + 0.015 * H,
        angle: fold.angle,
        hidden: true,
      });
      // The messier, the more of it thrown back.
      const deepest = (messiness: number) => {
        const f = thrown(messiness).blanket.fold;
        return f ? Math.max(pastFold(f, 0, 0), pastFold(f, w, 0)) : 0;
      };
      let last = 0;
      for (let messiness = 0.4; messiness <= 1; messiness += 0.1) {
        expect(deepest(messiness)).toBeGreaterThan(last);
        last = deepest(messiness);
      }
    }
    // Its picture: turned back as its part is.
    const b = bed('doubleBed', { messiness: 1 });
    const blanket = bedParts(b).find((p) => p.group === 'blanket' && p.pattern)!;
    expect(cushionOf(b, blanket, 0).fold).toEqual(blanket.fold);
  });

  it('breaks when nearly broken: the headboard and footboard knocked off, a four-poster losing its canopy', () => {
    const moved = (kind: BedKind, wear: number, group: string) =>
      bedParts(bed(kind, { wear, messiness: 0, canopy: true })).some(
        (p) => p.group === group && p.move,
      );
    expect(moved('doubleBed', 0.9, 'head')).toBe(true);
    expect(moved('doubleBed', 0.9, 'foot')).toBe(true);
    expect(moved('doubleBed', 0.7, 'head')).toBe(false);
    expect(moved('fourPoster', 0.9, 'canopy')).toBe(true);
    expect(moved('bunk', 0.9, 'ladder')).toBe(true);
  });

  it.each(Object.keys(BED_KINDS) as BedKind[])(
    'draws a broken %s within its picture, grown for what lies past it, the bed in the middle',
    (kind) => {
      const whole = BED_KINDS[kind];
      let grown = 0;
      for (const seed of Array.from({ length: 25 }, (_, i) => i * 7919 + 1)) {
        for (const [wear, messiness] of [
          [0.8, 0],
          [1, 0],
          [1, 1],
        ]) {
          const settings = settingsOf(kind, { wear, messiness, canopy: true });
          const spec = FURNITURE.spec(settings, seed);
          const w = spec.width * PX_PER_SQUARE;
          const h = spec.height * PX_PER_SQUARE;
          const pad = bedOf(settings, seed).pad ?? 0;
          expect(w).toBeCloseTo(whole.width * PX_PER_SQUARE + 2 * pad, 6);
          expect(h).toBeCloseTo(whole.length * PX_PER_SQUARE + 2 * pad, 6);
          // All but a pallet's straws, which have specs of their own.
          const parts = bedParts(bedOf(settings, seed)).filter((p) => p.material !== 'straw');
          const { ctx, calls } = recordingContext(w, h);
          ctx.translate(pad, pad);
          drawParts(ctx, bedOf(settings, seed), parts);
          const off = placedPoints(calls).filter(
            (p) => p.x < -1 || p.x > w + 1 || p.y < -1 || p.y > h + 1,
          );
          expect(off, `${kind} ${seed} ${wear} ${messiness}`).toEqual([]);
          grown = Math.max(grown, pad);
        }
      }
      // A pallet and a bedroll have no frame to break.
      expect(grown > 0).toBe(FRAMED.includes(kind));
      expect(grown).toBeLessThan(0.3 * PX_PER_SQUARE);
      expect(FURNITURE.spec(settingsOf(kind, { wear: 0.79 }), 3).width).toBe(whole.width);
      expect(FURNITURE.spec(settingsOf(kind, { wear: 1 })).width).toBe(whole.width);
    },
  );

  it('grows for the more of a fur and its broken parts', () => {
    const pad = (more: Settings) => bed('fourPoster', { messiness: 0, ...more }).pad!;
    expect(pad({ fur: true })).toBe(FUR_OVER);
    expect(pad({ wear: 1 })).toBeGreaterThan(0);
    expect(pad({ wear: 1, fur: true })).toBe(Math.max(FUR_OVER, pad({ wear: 1 })));
    // The breaking is the same with and without the fur.
    const moves = (fur: boolean) =>
      bedParts(bed('bunk', { wear: 1, fur }))
        .filter((p) => p.material === 'wood')
        .map((p) => p.move);
    expect(moves(true)).toEqual(moves(false));
  });

  it('has a patterned blanket left to chance: most four-posters, hardly any other bed', () => {
    const many = Array.from({ length: 300 }, (_, i) => i * 104729 + 7);
    const patterned = (kind: BedKind) =>
      many.filter((seed) => bed(kind, {}, seed).pattern !== 'plain').length / many.length;
    expect(bedPatternChance('fourPoster')).toBe(0.6);
    expect(bedPatternChance('doubleBed')).toBe(0.01);
    expect(patterned('fourPoster')).toBeGreaterThan(0.45);
    expect(patterned('fourPoster')).toBeLessThan(0.75);
    expect(patterned('doubleBed')).toBeLessThan(0.04);
    // Chosen, it is as chosen.
    expect(bed('doubleBed', { blanketPattern: 'both' }).pattern).toBe('both');
    expect(bed('fourPoster', { blanketPattern: 'plain' }).pattern).toBe('plain');
  });

  it('throws its fur anywhere on the foot half, turned any way', () => {
    const turns = new Set<number>();
    for (const seed of SEEDS.slice(0, 30)) {
      const b = bed('doubleBed', { fur: true, messiness: 0 }, seed);
      const fur = bedParts(b).find((p) => p.outline === 'pelt')!;
      expect(fur.move!.pivot.y).toBeGreaterThan(b.height / 2);
      turns.add(Math.round(fur.move!.turn * 4));
    }
    expect(turns.size).toBeGreaterThan(8);
  });

  it('stains its bedding darker, multiplying the stain in', () => {
    const b = bed('doubleBed', { wear: 0.75, messiness: 0 });
    const { ctx, calls } = recordingContext(b.width, b.height);
    drawBed(ctx, b);
    expect(
      calls.some((c) => c.name === 'set globalCompositeOperation' && c.args[0] === 'multiply'),
    ).toBe(true);
  });

  it('lays a straw pallet as a heap of straws, no cloth under them', () => {
    const parts = bedParts(bed('pallet', { messiness: 0 }));
    const heap = parts.find((p) => p.material === 'straw');
    expect(heap?.strands?.length).toBeGreaterThan(300);
    expect(parts.some((p) => p.material === 'cloth' && p.level < 1)).toBe(false);
  });

  it('heaps straws from points inside the heap, a fifth to a quarter of a square long, some bent, some reaching out', () => {
    const area = { x: 20, y: 20, w: 90, h: 220 };
    const W = 126;
    const H = 266;
    const straws = strawHeap(area, W, H, 4);
    expect(straws.length).toBeGreaterThan(area.w * area.h * 0.025);
    let out = 0;
    for (const s of straws) {
      expect(s.from.x).toBeGreaterThanOrEqual(area.x);
      expect(s.from.x).toBeLessThanOrEqual(area.x + area.w);
      expect(s.from.y).toBeGreaterThanOrEqual(area.y);
      expect(s.from.y).toBeLessThanOrEqual(area.y + area.h);
      // Within the picture, though not always within the heap.
      for (const p of [s.to, ...(s.bend ? [s.bend] : [])]) {
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.x).toBeLessThanOrEqual(W);
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeLessThanOrEqual(H);
      }
      if (
        s.to.x < area.x ||
        s.to.x > area.x + area.w ||
        s.to.y < area.y ||
        s.to.y > area.y + area.h
      ) {
        out++;
      }
      const length = s.bend
        ? Math.hypot(s.bend.x - s.from.x, s.bend.y - s.from.y) +
          Math.hypot(s.to.x - s.bend.x, s.to.y - s.bend.y)
        : Math.hypot(s.to.x - s.from.x, s.to.y - s.from.y);
      expect(length).toBeGreaterThanOrEqual(0.2 * PX_PER_SQUARE - 1e-6);
      expect(length).toBeLessThanOrEqual(0.25 * PX_PER_SQUARE + 1e-6);
      if (s.bend) {
        const share = Math.hypot(s.bend.x - s.from.x, s.bend.y - s.from.y) / length;
        expect(share).toBeGreaterThanOrEqual(0.3 - 1e-6);
        expect(share).toBeLessThanOrEqual(0.7 + 1e-6);
      }
    }
    expect(out).toBeGreaterThan(0);
    const bent = straws.filter((s) => s.bend).length / straws.length;
    expect(bent).toBeGreaterThan(0.05);
    expect(bent).toBeLessThan(0.2);
    // The straws vary a little in color: many different shades among them.
    expect(new Set(straws.map((s) => s.color)).size).toBeGreaterThan(40);
    expect(strawHeap(area, W, H, 4)).toEqual(straws);
  });

  it("lays its straws lowest first: higher the later, lower near the heap's edge", () => {
    const area = { x: 20, y: 20, w: 90, h: 220 };
    const straws = strawHeap(area, 126, 266, 6);
    expect(straws.every((s) => s.height! >= 0 && s.height! <= 1)).toBe(true);
    const mean = (list: typeof straws) => list.reduce((sum, s) => sum + s.height!, 0) / list.length;
    const third = Math.floor(straws.length / 3);
    expect(mean(straws.slice(-third))).toBeGreaterThan(mean(straws.slice(0, third)) + 0.4);
    // Of the straws laid in the middle half, those starting near the heap's edge lie lower.
    const middle = straws.slice(third, 2 * third);
    const nearEdge = middle.filter((s) => s.from.x - area.x < 8 || area.x + area.w - s.from.x < 8);
    const inner = middle.filter((s) => s.from.x - area.x > 30 && area.x + area.w - s.from.x > 30);
    expect(mean(nearEdge)).toBeLessThan(mean(inner) - 0.1);
  });

  it('draws each straw after its shadow, the lower ones darker', () => {
    const b = bed('pallet', { pillows: 'none', messiness: 0 }, 4);
    const heap = bedParts(b).find((p) => p.material === 'straw')!.strands!;
    const { ctx, calls } = recordingContext(b.width, b.height);
    drawBed(ctx, b);
    const strokes = calls.filter((c) => c.name === 'set strokeStyle').map((c) => String(c.args[0]));
    // Three strokes a straw: its shadow (see-through), its edge, the straw itself.
    expect(strokes.length).toBeGreaterThanOrEqual(heap.length * 3);
    expect(strokes[0]).toMatch(/^rgba\(.*, 0\.25\)$/);
    const brightness = (hex: string) =>
      parseInt(hex.slice(1, 3), 16) + parseInt(hex.slice(3, 5), 16);
    const straws = strokes.filter((c) => c.startsWith('#')).slice(0, heap.length);
    const firstTenth = straws.slice(0, 50).map(brightness);
    const lastTenth = straws.slice(-50).map(brightness);
    const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(avg(lastTenth)).toBeGreaterThan(avg(firstTenth) + 20);
  });

  it('keeps a messy blanket within the picture, turning it less where there is no room', () => {
    const box = { x: 10, y: 50, w: 100, h: 140 };
    const kept = withinPicture(
      { dx: 80, dy: 90, turn: 0.4, pivot: { x: 60, y: 120 } },
      box,
      120,
      200,
    );
    expect(kept.turn).toBeLessThan(0.4);
    const reachX =
      (box.w / 2) * Math.cos(kept.turn) + (box.h / 2) * Math.sin(kept.turn) - box.w / 2;
    expect(box.x + box.w + kept.dx + reachX).toBeLessThanOrEqual(120 + 1e-6);
    expect(box.y + box.h + kept.dy).toBeLessThanOrEqual(200 + 1e-6);
    // With room enough, it moves as it would.
    const free = withinPicture(
      { dx: 5, dy: 5, turn: 0.05, pivot: { x: 60, y: 120 } },
      box,
      400,
      400,
    );
    expect(free).toMatchObject({ dx: 5, dy: 5, turn: 0.05 });
  });

  it.each(['singleBed', 'fourPoster', 'bunk', 'cot'] as BedKind[])(
    'darkens its frame with wear: %s',
    (kind) => {
      const fills = (wear: number) => {
        const b = bed(kind, { wear, material: 'oak', paint: 'none' });
        const { ctx, calls } = recordingContext(b.width, b.height);
        drawParts(ctx, b, bedParts(b));
        return calls.filter((c) => c.name === 'set fillStyle').map((c) => c.args[0]);
      };
      const oak = bed(kind, { material: 'oak', paint: 'none' }).material;
      expect(fills(0)).toContain(oak);
      expect(fills(0.7)).toContain(wornColor(oak, 0.7));
      expect(fills(0.7)).not.toContain(oak);
    },
  );

  it("makes a bedroll's mat and straps of leather, and no other bed's cloth", () => {
    const LEATHER = '#5a3e28';
    const b = bed('bedroll');
    const parts = bedParts(b);
    const leathern = parts.filter((p) => p.leather);
    // The mat; and the two straps round its roll.
    expect(leathern).toHaveLength(1);
    const roll = parts.find((p) => p.outline === 'roll')!;
    expect(roll.straps).toMatchObject({ at: [0.28, 0.72], color: LEATHER });
    expect(stuffedOf(b, roll, 0)).toMatchObject({ kind: 'roll', straps: roll.straps });
    expect(leathern.every((p, i) => cushionOf(b, p, i).leather)).toBe(true);
    expect(
      parts
        .filter((p) => p.material === 'cloth' && !p.leather)
        .every((p) => !cushionOf(b, p, 0).leather),
    ).toBe(true);
    for (const kind of ['singleBed', 'fourPoster', 'pallet', 'cot'] as BedKind[]) {
      expect(bedParts(bed(kind, { fur: true })).some((p) => p.leather)).toBe(false);
    }
  });

  it('keeps its linen smooth, as a tablecloth is, whatever the grain; a sacking pillow is coarse', () => {
    expect(bed('doubleBed', { grain: 1 }).grain).toBe(0);
    const pillows = (kind: BedKind) =>
      bedParts(bed(kind, { grain: 1, pillows: 'one' })).filter((p) => p.role === 'pillow');
    expect(pillows('doubleBed').every((p) => p.grain === undefined)).toBe(true);
    expect(pillows('pallet').every((p) => p.grain! > 0.4)).toBe(true);
  });

  /** A hair's length, along its bend. */
  const lengthOf = (h: Strand) =>
    Math.hypot(h.bend!.x - h.from.x, h.bend!.y - h.from.y) +
    Math.hypot(h.to.x - h.bend!.x, h.to.y - h.bend!.y);
  const PELT = { x: 20, y: 20, w: 130, h: 150 };
  const PELT_MIDDLE = { x: 85, y: 95 };
  const inPelt = (p: { x: number; y: number }) =>
    peltInside(p.x - PELT_MIDDLE.x, p.y - PELT_MIDDLE.y, PELT.w / 2, PELT.h / 2);

  it("grows a pelt's hairs as a coat lies: down the back from the neck, out over the flanks, shaggy at the rim", () => {
    const hairs = peltHairs(PELT, FURS[0], 1, 0, 0, 5);
    expect(hairs.length).toBeGreaterThan(2500);
    expect(hairs.every((h) => inPelt(h.from) > 0)).toBe(true);
    // Some tips reach past the pelt's edge, so its rim is soft.
    expect(hairs.filter((h) => inPelt(h.to) < 0).length).toBeGreaterThan(hairs.length * 0.03);
    const way = (h: Strand) => ({ x: h.to.x - h.from.x, y: h.to.y - h.from.y });
    const mean = (list: Strand[], f: (h: Strand) => number) =>
      list.reduce((sum, h) => sum + f(h), 0) / list.length;
    const deep = hairs.filter((h) => inPelt(h.from) > 12);
    const left = deep.filter((h) => h.from.x < PELT_MIDDLE.x - 30);
    const right = deep.filter((h) => h.from.x > PELT_MIDDLE.x + 30);
    const spine = deep.filter((h) => Math.abs(h.from.x - PELT_MIDDLE.x) < 6);
    expect(mean(left, (h) => way(h).x)).toBeLessThan(-1);
    expect(mean(right, (h) => way(h).x)).toBeGreaterThan(1);
    expect(mean(spine, (h) => way(h).y)).toBeGreaterThan(
      Math.abs(mean(spine, (h) => way(h).x)) + 1,
    );
    // The later, the higher, and lower at the rim; each its own shade of the pelt's color.
    expect(mean(hairs.slice(-500), (h) => h.height!)).toBeGreaterThan(
      mean(hairs.slice(0, 500), (h) => h.height!) + 0.5,
    );
    expect(new Set(hairs.map((h) => h.color)).size).toBeGreaterThan(50);
    expect(peltHairs(PELT, FURS[0], 1, 0, 0, 5)).toEqual(hairs);
  });

  it('grows shorter hairs, and more of them, the shorter the fur', () => {
    expect(hairLength(0)).toBeCloseTo(hairLength(1) / 3);
    expect(hairLength(0.5)).toBeCloseTo((hairLength(0) + hairLength(1)) / 2);
    const long = peltHairs(PELT, FURS[1], 1, 0, 0, 7);
    const short = peltHairs(PELT, FURS[1], 0, 0, 0, 7);
    for (const [hairs, length] of [
      [long, hairLength(1)],
      [short, hairLength(0)],
    ] as const) {
      const lengths = hairs.map(lengthOf);
      expect(Math.min(...lengths)).toBeGreaterThanOrEqual(length * 0.75 - 1e-6);
      expect(Math.max(...lengths)).toBeLessThanOrEqual(length * 1.25 + 1e-6);
    }
    expect(short.length).toBeGreaterThan(long.length * 1.8);
    expect(bed('doubleBed', { fur: true, furLength: 0.3 }).furLength).toBe(0.3);
    expect(FURNITURE.defaults['furLength']).toBe(1);
  });

  it('thins a worn fur to bald patches, and ruffles it the messier the bed', () => {
    const whole = peltHairs(PELT, FURS[2], 1, 0, 0, 9);
    expect(peltHairs(PELT, FURS[2], 1, 0.95, 0, 9).length).toBeLessThan(whole.length * 0.6);
    // How far the hairs' ways differ, from 0 (all alike) to 1.
    const spread = (hairs: Strand[]) => {
      const units = hairs.map((h) => {
        const x = h.bend!.x - h.from.x;
        const y = h.bend!.y - h.from.y;
        return { x: x / Math.hypot(x, y), y: y / Math.hypot(x, y) };
      });
      const sum = units.reduce((s, u) => ({ x: s.x + u.x, y: s.y + u.y }), { x: 0, y: 0 });
      return 1 - Math.hypot(sum.x, sum.y) / units.length;
    };
    const spineOf = (hairs: Strand[]) =>
      hairs.filter((h) => Math.abs(h.from.x - PELT_MIDDLE.x) < 10 && inPelt(h.from) > 12);
    expect(spread(spineOf(peltHairs(PELT, FURS[2], 1, 0, 1, 9)))).toBeGreaterThan(
      spread(spineOf(whole)) + 0.05,
    );
  });

  it('draws each hair after its shadow, from root to middle and on, finer, to its tip', () => {
    const hairs = peltHairs(PELT, FURS[0], 1, 0, 0, 5).slice(0, 40);
    const fur: Part = {
      shape: { type: 'rect', ...PELT, r: 0 },
      material: 'fur',
      role: 'bedding',
      level: 1,
      along: 'x',
      cloth: FURS[0],
      strands: hairs,
    };
    const { ctx, calls } = recordingContext(200, 200);
    drawParts(ctx, bed('doubleBed', { wear: 0 }), [fur]);
    expect(calls.filter((c) => c.name === 'stroke')).toHaveLength(hairs.length * 3);
    const widths = calls.filter((c) => c.name === 'set lineWidth').map((c) => c.args[0] as number);
    expect(widths[0]).toBeCloseTo(hairs[0].width + 0.6);
    expect(widths[1]).toBeCloseTo(hairs[0].width);
    expect(widths[2]).toBeCloseTo(hairs[0].width * 0.6);
  });

  it("folds a fur over a framed bed's edge a fifteenth of a square past it, a pallet's or bedroll's lies as it falls", () => {
    /** How far past the bed the fur's hairs reach, at most, wherever it has slipped to and however turned. */
    const past = (b: Bed) => {
      const parts = bedParts(b);
      const skin = parts.find((p) => p.outline === 'pelt')!;
      const fur = parts.find((p) => p.material === 'fur')!;
      expect(fur.move).toEqual(skin.move);
      expect(fur.clip).toEqual(skin.clip);
      const { dx, dy, turn, pivot } = fur.move!;
      let most = -Infinity;
      for (const h of fur.strands!) {
        for (const p of [h.from, h.to]) {
          const ox = p.x - pivot.x;
          const oy = p.y - pivot.y;
          const x = pivot.x + dx + ox * Math.cos(turn) - oy * Math.sin(turn);
          const y = pivot.y + dy + ox * Math.sin(turn) + oy * Math.cos(turn);
          most = Math.max(most, -x, -y, x - b.width, y - b.height);
        }
      }
      return { most, clip: fur.clip };
    };
    let folded = false;
    for (const kind of Object.keys(BED_KINDS) as BedKind[]) {
      // A large fur has thousands of hairs: two of them on each bed.
      for (const [i, seed] of SEEDS.slice(0, 4).entries()) {
        for (const [messiness, furSize] of i > 1
          ? [
              [0, 1],
              [1, 1],
            ]
          : [[i, 2.4]]) {
          const b = bed(kind, { fur: true, messiness, furLength: 1, furSize }, seed);
          const { most, clip } = past(b);
          const label = `${kind} ${seed} ${messiness} ${furSize}`;
          if (FRAMED.includes(kind)) {
            // Seen no further than a little past the bed: beyond, it hangs down over the edge.
            expect(clip, label).toEqual({
              x: -FUR_OVER,
              y: -FUR_OVER,
              w: b.width + 2 * FUR_OVER,
              h: b.height + 2 * FUR_OVER,
            });
            expect(b.pad).toBe(FUR_OVER);
            folded ||= most > FUR_OVER;
          } else {
            // Lying round it as far as it reaches, within its picture, grown round it to hold it.
            expect(clip, label).toBeUndefined();
            expect(most, label).toBeLessThanOrEqual(b.pad!);
          }
        }
      }
    }
    // A large one folds over the edge.
    expect(folded).toBe(true);
    expect(bed('doubleBed', { fur: false }).pad).toBe(0);
    // Folded where the picture is, before it is turned.
    const b = bed('singleBed', { fur: true, furSize: 2.4, messiness: 0.5 });
    const { ctx, calls } = recordingContext(200, 400);
    drawParts(
      ctx,
      b,
      bedParts(b).filter((p) => p.material === 'fur'),
    );
    const clipAt = calls.findIndex((c) => c.name === 'clip');
    expect(clipAt).toBeGreaterThan(-1);
    expect(calls.findIndex((c) => c.name === 'rotate')).toBeGreaterThan(clipAt);
  });

  it("turns a fur as it was thrown, whatever its size and the bed's", () => {
    for (const kind of Object.keys(BED_KINDS) as BedKind[]) {
      for (const seed of SEEDS.slice(0, 2)) {
        const turn = (furSize: number) =>
          bedParts(bed(kind, { fur: true, furSize, messiness: 0 }, seed)).find(
            (p) => p.material === 'fur',
          )!.move!.turn;
        expect(turn(2.4), `${kind} ${seed}`).toBe(turn(1));
      }
    }
  });

  it('grows the fur up to 2.4 times as long and wide, on any bed', () => {
    const area = (kind: BedKind, furSize: number) =>
      SEEDS.slice(0, 2).reduce((sum, seed) => {
        const fur = bedParts(bed(kind, { fur: true, furSize }, seed)).find(
          (p) => p.material === 'fur',
        )!;
        return sum + boxOf(fur.shape).w * boxOf(fur.shape).h;
      }, 0);
    // However large, on any bed: what reaches past a framed bed folds over its edge.
    for (const kind of Object.keys(BED_KINDS) as BedKind[]) {
      expect(area(kind, 2.4) / area(kind, 1), kind).toBeCloseTo(2.4 ** 2, 6);
    }
    expect(FURNITURE.defaults['furSize']).toBe(1);
    expect(FURNITURE.fields.find((f) => f.key === 'furSize')).toMatchObject({
      type: 'slider',
      min: 1,
      max: FUR_LARGEST,
    });
    expect(FUR_LARGEST).toBe(2.4);
  });

  it('gives the blanket its pile, and no other cloth of the bed', () => {
    const parts = bedParts(bed('doubleBed', { pile: 0.7, sheet: true, messiness: 0.5 }));
    const blanket = parts.find((p) => p.group === 'blanket' && p.pattern)!;
    expect(blanket.pile).toBe(0.7);
    expect(parts.filter((p) => p.material === 'cloth' && p !== blanket).every((p) => !p.pile)).toBe(
      true,
    );
    const flat = bedParts(bed('doubleBed', { pile: 0 })).find(
      (p) => p.group === 'blanket' && p.pattern,
    )!;
    expect(flat.pile).toBeUndefined();
  });

  it('grows its picture round the bed for a fur, and draws the bed within it', () => {
    const settings = (kind: BedKind, more: Settings) => settingsOf(kind, { fur: true, ...more });
    const grown = FURNITURE.spec(settings('doubleBed', {}));
    expect(grown.width).toBeCloseTo(BED_KINDS.doubleBed.width + 2 / 15, 9);
    expect(grown.height).toBeCloseTo(BED_KINDS.doubleBed.length + 2 / 15, 9);
    expect(FURNITURE.spec(settingsOf('doubleBed')).width).toBe(BED_KINDS.doubleBed.width);
    // A pallet's grows with its fur.
    const small = FURNITURE.spec(settings('pallet', { furSize: 1 })).width;
    const large = FURNITURE.spec(settings('pallet', { furSize: 2.4 })).width;
    expect(large).toBeGreaterThan(small);
    const b = bed('pallet', { fur: true, furSize: 2.4 });
    expect(FURNITURE.spec(settings('pallet', { furSize: 2.4 })).width).toBeCloseTo(
      BED_KINDS.pallet.width + (2 * b.pad!) / PX_PER_SQUARE,
      9,
    );
    const { ctx, calls } = recordingContext(200, 400);
    drawBed(ctx, b);
    expect(calls.find((c) => c.name === 'translate')?.args).toEqual([b.pad, b.pad]);
  });

  it("takes the fur's color as chosen, or by chance one of the pelts'", () => {
    expect(bed('doubleBed', { fur: true, furColor: 'fox' }).furColor).toBe(FUR_COLORS['fox'].color);
    const chance = SEEDS.map((seed) => bed('doubleBed', { fur: true, furColor: 'chance' }, seed));
    expect(chance.every((b) => FURS.includes(b.furColor))).toBe(true);
    expect(new Set(chance.map((b) => b.furColor)).size).toBe(FURS.length);
    expect(FURNITURE.defaults['furColor']).toBe('chance');
    const fur = bedParts(bed('doubleBed', { fur: true, furColor: 'cream' })).find(
      (p) => p.material === 'fur',
    )!;
    expect(fur.cloth).toBe(FUR_COLORS['cream'].color);
  });

  it('has a fur pelt and paint that come with the design', () => {
    expect(new Set(SEEDS.map((seed) => bed('doubleBed', {}, seed).furColor)).size).toBeGreaterThan(
      2,
    );
    const painted = SEEDS.filter(
      (seed) => bed('singleBed', { wear: 0 }, seed).paint !== null,
    ).length;
    expect(painted).toBeGreaterThan(SEEDS.length * 0.3);
    expect(SEEDS.every((seed) => bed('pallet', {}, seed).paint === null)).toBe(true);
  });

  it('draws every kind', () => {
    for (const kind of Object.keys(BED_KINDS) as BedKind[]) {
      const b = bed(kind, { wear: 0.9, messiness: 0.9, fur: true });
      const { ctx, calls } = recordingContext(b.width, b.height);
      drawBed(ctx, b);
      expect(calls.length, kind).toBeGreaterThan(10);
      const spec = FURNITURE.spec(settingsOf(kind));
      const generated = recordingContext(spec.width * PX_PER_SQUARE, spec.height * PX_PER_SQUARE);
      FURNITURE.draw(generated.ctx, settingsOf(kind), 2);
      expect(generated.calls.length).toBeGreaterThan(10);
    }
  });
});
