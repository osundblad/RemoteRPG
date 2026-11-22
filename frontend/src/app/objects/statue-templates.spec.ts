import { describe, expect, it } from 'vitest';
import { FIGURE_CENTRE, statuePart } from './statue-parts';
import {
  apply,
  composeStatue,
  Composition,
  multiply,
  Placed,
  STATUE_TEMPLATES,
  statueTemplate,
} from './statue-templates';

const KINDS = STATUE_TEMPLATES.map((t) => t.id);
/** The kinds that are a statue standing, not pieces lying about. */
const STATUES = STATUE_TEMPLATES.filter((t) => !t.scatter).map((t) => t.id);
const SEEDS = Array.from({ length: 30 }, (_, i) => i * 7919 + 3);

/** How far a point of a placed part is from the figure's centre, in figure units. */
const distance = (placed: Placed, x: number, y: number) => {
  const p = apply(placed.transform, { x, y });
  return Math.hypot(p.x - FIGURE_CENTRE.x, p.y - FIGURE_CENTRE.y);
};

/** The angle a placed part is turned by, in degrees, from its transform. */
const angleOf = (placed: Placed) =>
  (Math.atan2(placed.transform[1], Math.abs(placed.transform[0])) * 180) / Math.PI;

const slot = (c: Composition, name: string) => c.parts.find((p) => p.slot === name);

describe('transforms', () => {
  it('apply the second transform first, and move points', () => {
    const moveRight = [1, 0, 0, 1, 10, 0] as const;
    const double = [2, 0, 0, 2, 0, 0] as const;
    expect(apply(multiply(moveRight, double), { x: 1, y: 1 })).toEqual({ x: 12, y: 2 });
    expect(apply(multiply(double, moveRight), { x: 1, y: 1 })).toEqual({ x: 22, y: 2 });
  });
});

describe('composeStatue', () => {
  it.each(KINDS)(
    'puts a %s together the same way for the same seed, and differently for others',
    (kind) => {
      const first = composeStatue(kind, {}, 42);
      expect(composeStatue(kind, {}, 42)).toEqual(first);
      const others = SEEDS.map((seed) => JSON.stringify(composeStatue(kind, {}, seed)));
      expect(new Set(others).size).toBeGreaterThan(1);
    },
  );

  it('draws wings last, over the back, on every statue that has them', () => {
    const winged = STATUES.filter((kind) =>
      statueTemplate(kind).slots.some((s) => s.name.startsWith('wing')),
    );
    expect(winged).toEqual(expect.arrayContaining(['angel', 'gargoyle', 'dragon']));
    for (const kind of winged) {
      for (const seed of SEEDS) {
        const slots = composeStatue(kind, { condition: 'kept' }, seed).parts.map((p) => p.slot);
        const wings = slots.filter((slot) => slot.startsWith('wing'));
        expect(wings.length).toBeGreaterThan(0);
        expect(slots.slice(-wings.length)).toEqual(wings);
      }
    }
  });

  it.each(STATUES)(
    'fills the slots of a kept %s, in drawing order, with nothing fallen',
    (kind) => {
      const template = statueTemplate(kind);
      for (const seed of SEEDS) {
        const c = composeStatue(kind, { condition: 'kept' }, seed);
        expect(c.fallen).toEqual([]);
        const filled = c.parts.map((p) => p.slot);
        // Every slot that is always filled, and perhaps some that are only sometimes.
        for (const s of template.slots) {
          if ((s.chance ?? 1) >= 1) {
            expect(filled).toContain(s.name);
          }
        }
        expect(filled.every((name) => template.slots.some((s) => s.name === name))).toBe(true);
        const layers = c.parts.map((p) => p.layer);
        expect(layers).toEqual([...layers].sort((a, b) => a - b));
        for (const p of c.parts) {
          const s = template.slots.find((t) => t.name === p.slot)!;
          expect(
            s.parts.includes(p.part) || Object.values(s.choice?.parts ?? {}).includes(p.part),
          ).toBe(true);
        }
      }
    },
  );

  it('places the parts on their joints: the head on the neck, the weapon in the hand', () => {
    const c = composeStatue('warrior', {}, 9);
    const body = slot(c, 'body')!;
    const head = slot(c, 'head')!;
    const neck = apply(body.transform, statuePart('body-armour').sockets!['neck']);
    const headCentre = apply(head.transform, statuePart(head.part).pivot);
    expect(headCentre.x).toBeCloseTo(neck.x);
    expect(headCentre.y).toBeCloseTo(neck.y);

    const arm = slot(c, 'armR')!;
    const weapon = slot(c, 'weapon')!;
    const hand = apply(arm.transform, statuePart(arm.part).sockets!['hand']);
    const grip = apply(weapon.transform, statuePart(weapon.part).pivot);
    expect(grip.x).toBeCloseTo(hand.x);
    expect(grip.y).toBeCloseTo(hand.y);
  });

  it('mirrors the left arm of the right one about the figure, and turns parts only within their range', () => {
    for (const seed of SEEDS) {
      const c = composeStatue('knight', {}, seed);
      const left = slot(c, 'armL')!;
      expect(left.transform[0]).toBeLessThan(0);
      expect(Math.abs(angleOf(slot(c, 'head')!))).toBeLessThanOrEqual(6.001);
      expect(Math.abs(angleOf(slot(c, 'armR')!))).toBeLessThanOrEqual(4.001);
      expect(Math.abs(angleOf(left))).toBeLessThanOrEqual(4.001);
    }
  });

  it('gives a warrior the chosen weapon, and any of them for "any"', () => {
    for (const weapon of ['sword', 'spear', 'mace', 'axe']) {
      expect(slot(composeStatue('warrior', { settings: { weapon } }, 5), 'weapon')!.part).toBe(
        weapon,
      );
    }
    const any = new Set(
      SEEDS.map(
        (seed) =>
          slot(composeStatue('warrior', { settings: { weapon: 'any' } }, seed), 'weapon')!.part,
      ),
    );
    expect(any.size).toBeGreaterThan(2);
  });

  it.each(KINDS)('keeps what a %s holds inside the picture, without a plinth too', (kind) => {
    // Without a plinth the figure is 95% of the square picture: its edges are 100 / 0.95 figure units from the centre
    // across and down.
    const edge = 100 / 0.95;
    for (const seed of SEEDS) {
      for (const p of composeStatue(kind, {}, seed).parts) {
        const part = statuePart(p.part);
        if (part.width < 200) {
          const end = apply(p.transform, { x: part.width / 2, y: part.height });
          expect(Math.abs(end.x - FIGURE_CENTRE.x), `${p.part}'s far end`).toBeLessThan(edge);
          expect(Math.abs(end.y - FIGURE_CENTRE.y), `${p.part}'s far end`).toBeLessThan(edge);
        }
      }
    }
  });

  it.each(STATUES)(
    'breaks a ruined %s: a part off with a stump left, or one snapped, the pieces nearby',
    (kind) => {
      const bound = 110;
      let lost = 0;
      let snapped = 0;
      for (const seed of SEEDS) {
        const c = composeStatue(kind, { condition: 'ruined', bound }, seed);
        expect(c.fallen.length).toBeGreaterThan(0);
        for (const piece of c.fallen) {
          const part = statuePart(piece.part);
          const centre = piece.cut
            ? { x: part.width / 2, y: (piece.cut.line[0].y + part.height) / 2 }
            : part.pivot;
          expect(distance(piece, centre.x, centre.y)).toBeLessThanOrEqual(bound);
          if (piece.cut) {
            snapped++;
            // The standing part keeps the other side of the same line.
            const standing = slot(c, piece.slot)!;
            expect(standing.cut).toEqual({ line: piece.cut.line, keep: 'before' });
          } else {
            lost++;
            expect(slot(c, piece.slot)!.part).toBe('neck-stump');
          }
        }
      }
      const template = statueTemplate(kind);
      if (template.slots.some((s) => s.breaks === 'off')) {
        expect(lost).toBeGreaterThan(0);
      }
      if (template.slots.some((s) => s.breaks === 'snap')) {
        expect(snapped).toBeGreaterThan(0);
      }
    },
  );

  it('varies the parts of a ruined statue no differently from a kept one, apart from the damage', () => {
    for (const seed of SEEDS) {
      const kept = composeStatue('warrior', { condition: 'kept' }, seed);
      const ruined = composeStatue('warrior', { condition: 'ruined' }, seed);
      expect(slot(ruined, 'body')).toEqual(slot(kept, 'body'));
      expect(slot(ruined, 'shield')).toEqual(slot(kept, 'shield'));
    }
  });

  it('fills an optional slot on some designs and not on others', () => {
    const crowned = SEEDS.map((seed) => !!slot(composeStatue('face', {}, seed), 'crown'));
    expect(crowned).toContain(true);
    expect(crowned).toContain(false);
  });

  it('scatters a few broken pieces and rubble inside the picture, nothing standing', () => {
    const template = statueTemplate('pieces');
    const bound = 110;
    for (const seed of SEEDS) {
      const c = composeStatue('pieces', { bound }, seed);
      expect(c.parts).toEqual([]);
      const big = c.fallen.filter((p) => p.slot !== template.scatter!.rubble);
      const rubble = c.fallen.filter((p) => p.slot === template.scatter!.rubble);
      expect(big.length).toBeGreaterThanOrEqual(2);
      expect(big.length).toBeLessThanOrEqual(3);
      expect(new Set(big.map((p) => p.slot)).size).toBe(big.length);
      expect(rubble.length).toBeGreaterThanOrEqual(3);
      expect(rubble.length).toBeLessThanOrEqual(6);
      for (const piece of c.fallen) {
        const pivot = statuePart(piece.part).pivot;
        expect(distance(piece, pivot.x, pivot.y)).toBeLessThanOrEqual(bound);
      }
    }
    expect(composeStatue('pieces', { bound }, 8)).toEqual(composeStatue('pieces', { bound }, 8));
  });

  it('makes a warrior of an unknown kind', () => {
    expect(composeStatue('dragon?', {}, 1)).toEqual(composeStatue('warrior', {}, 1));
  });
});
