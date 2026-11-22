import { describe, expect, it } from 'vitest';
import { recordingContext } from '../../testing/recording-context';
import { Bed, BED_KINDS, BedKind, bedParts, drawBed, FURS } from './beds';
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
        expect(part.move).toBeUndefined();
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
        'pattern',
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
      bed('doubleBed', { pattern: 'band', patternColor: 'gold', fur: true, sheet: true }),
    );
    const blanket = parts.find((p) => p.group === 'blanket' && p.pattern);
    expect(blanket?.pattern).toMatchObject({ pattern: 'band', color: CLOTH['gold'].color });
    expect(blanket?.cloth).toBe(CLOTH['red'].color);
    expect(parts.filter((p) => p.role === 'pillow')).toHaveLength(2);
    // The turned-down sheet over the blanket's top, and the sheet under all.
    expect(parts.filter((p) => p.cloth === '#e6e1d4' && p.role === 'bedding')).toHaveLength(2);
    expect(parts.some((p) => p.grain === 1 && FURS.includes(p.cloth!))).toBe(true);
    const plain = bedParts(bed('doubleBed', { pillows: 'none', sheet: false, fur: false }));
    expect(plain.filter((p) => p.role === 'pillow')).toHaveLength(0);
    expect(plain.some((p) => p.cloth === '#e6e1d4')).toBe(false);
    expect(plain.some((p) => p.grain === 1)).toBe(false);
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
