import { describe, expect, it } from 'vitest';
import { recordingContext } from '../../testing/recording-context';
import {
  Bed,
  BED_KINDS,
  BedKind,
  bedParts,
  bedPatternChance,
  drawBed,
  FURS,
  strawHeap,
  withinPicture,
} from './beds';
import { boxOf } from './chairs';
import { bedOf, CLOTH, FURNITURE } from './furniture';
import { PX_PER_SQUARE, Settings } from './object-generator';

const SEEDS = Array.from({ length: 60 }, (_, i) => i * 7919 + 1);

/** The settings of a bed of the kind, sized as picking the kind sizes it. */
const settingsOf = (kind: BedKind, more: Settings = {}): Settings => ({
  ...FURNITURE.adjust!('kind', { ...FURNITURE.defaults, kind }),
  ...more,
});
const bed = (kind: BedKind, more: Settings = {}, seed = 3): Bed =>
  bedOf(settingsOf(kind, more), seed);

describe('beds', () => {
  it('come in seven kinds, each sized to fit when picked', () => {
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
      for (const part of parts) {
        const box = boxOf(part.shape);
        expect(box.x, `${kind} ${part.role}`).toBeGreaterThanOrEqual(-0.5);
        expect(box.y).toBeGreaterThanOrEqual(-0.5);
        expect(box.x + box.w).toBeLessThanOrEqual(b.width + 0.5);
        expect(box.y + box.h).toBeLessThanOrEqual(b.height + 0.5);
        // Only the fur lies turned, wherever it was thrown; no cloth of a bed has a fringe.
        expect(part.move === undefined || part.outline === 'pelt').toBe(true);
        expect(part.fringe).toBeUndefined();
      }
    },
  );

  it('shows the settings each kind has', () => {
    const shown = (kind: string, more: Settings = {}) =>
      FURNITURE.fields
        .filter((f) => !f.showIf || f.showIf({ ...FURNITURE.defaults, kind, ...more }))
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
    expect(shown('bedroll')).not.toContain('fur');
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
    expect(parts.some((p) => p.outline === 'pelt' && FURS.includes(p.cloth!))).toBe(true);
    // Pillows shaped as pillows are, with a seam inside the edge.
    const pillows = parts.filter((p) => p.role === 'pillow');
    expect(pillows.every((p) => p.outline === 'pillow' && p.pattern?.pattern === 'band')).toBe(
      true,
    );
    const plain = bedParts(bed('doubleBed', { pillows: 'none', sheet: false, fur: false }));
    expect(plain.filter((p) => p.role === 'pillow')).toHaveLength(0);
    expect(plain.some((p) => p.cloth === '#e6e1d4')).toBe(false);
    expect(plain.some((p) => p.outline === 'pelt')).toBe(false);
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

  it('pulls the bedding about the messier the bed: the blanket, the pillows, the fur', () => {
    const moved = (messiness: number) =>
      SEEDS.reduce((sum, seed) => {
        const parts = bedParts(bed('doubleBed', { messiness, fur: true, wear: 0 }, seed));
        return (
          sum +
          parts
            .filter((p) => p.outline !== 'pelt')
            .reduce(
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
    for (const seed of SEEDS) {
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
    expect(heap?.straws?.length).toBeGreaterThan(300);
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
    // The straws vary a little in colour: many different shades among them.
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
    const heap = bedParts(b).find((p) => p.material === 'straw')!.straws!;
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
