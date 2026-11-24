import type { Ornament, Part } from './chairs';
import { random } from './noise';

/**
 * The decoration of a high seat or throne, from plain to kitschy: carving, then gilding, gems, pearls and hearts, on its
 * back and the rear of its sides first, and only at the gaudiest on the rest of its arms.
 */

/** Where a seat may be decorated, in pixels. */
export interface SeatLayout {
  /** The shorter side of the seat's picture, and how far across it the seat may reach. */
  u: number;
  left: number;
  right: number;
  /** The rail of its back between its finials: its ends, its rear and front edges. */
  back: { left: number; right: number; rear: number; front: number };
  /** Its arms, the left one first: across, and from their rear to their front. */
  arms: { x: number; w: number; rear: number; front: number }[];
  /** Its finials. */
  finials: { x: number; y: number; r: number }[];
  /** Whether there is something in the middle of its back, or at the rear of its arms, already. */
  middleTaken: boolean;
  sidesTaken: boolean;
}

const GILDING = '#d4ad45';
const PEARL = '#f1ebe0';
const JEWELS = ['#b3202f', '#1f7a4d', '#2450a8', '#7d2f9b', '#d3487f'];
const HEART = '#cf2d57';

/** From which level each thing comes, from 0 (plain) to 1 (kitschy). */
const FROM = {
  studs: 0.04,
  rosettes: 0.12,
  scrolls: 0.22,
  gilding: 0.3,
  frontStuds: 0.36,
  gems: 0.45,
  sideScrolls: 0.52,
  crown: 0.6,
  pearls: 0.68,
  armGems: 0.74,
  moreGems: 0.8,
  hearts: 0.88,
};

/** The seat's decorations, each moving with what it is on; the higher the level, the more of them, and never fewer. */
export function seatDecoration(layout: SeatLayout, level: number, seed: number): Part[] {
  if (level < FROM.studs) {
    return [];
  }
  // Rolled whatever the level, so a higher one only adds to it.
  const rand = random(seed ^ 0x1a2f7c4d);
  const roll = {
    design: (rand() < 0.5 ? 'rosette' : 'diamond') as Ornament,
    jewel: Math.floor(rand() * JEWELS.length),
    second: 1 + Math.floor(rand() * (JEWELS.length - 1)),
    crest: (rand() < 0.5 ? 'crown' : 'heart') as Ornament,
  };
  const jewel = (i: number) => JEWELS[(roll.jewel + (i % 2 ? roll.second : 0)) % JEWELS.length];
  const at = (from: number) => level >= from;
  const gilt = at(FROM.gilding) ? GILDING : undefined;
  const { u, back, arms, finials } = layout;
  const parts: Part[] = [];
  const add = (
    x: number,
    y: number,
    r: number,
    design: Ornament,
    group: string,
    tint?: string,
    more: Partial<Part> = {},
  ) =>
    parts.push({
      shape: { type: 'ellipse', x, y, rx: r, ry: r },
      material: 'ornament',
      role: 'ornament',
      level: group === 'back' ? 4.2 : 3.1,
      along: 'x',
      ornament: design,
      tint,
      group,
      ...more,
    });
  const middle = (back.left + back.right) / 2;
  const half = (back.right - back.left) / 2;
  const deep = back.front - back.rear;
  const line = (back.rear + back.front) / 2;
  const bead = at(FROM.pearls) ? PEARL : gilt;
  /** A row of studs along the back's edge. */
  const row = (y: number) => {
    const studs = 2 * Math.round(4 + 5 * level) + 1;
    for (let i = 0; i < studs; i++) {
      add(back.left + ((i + 0.5) / studs) * 2 * half, y, u * 0.011, 'dot', 'back', bead);
    }
  };
  row(back.rear + deep * 0.13);
  if (at(FROM.frontStuds)) {
    row(back.front - deep * 0.13);
  }
  // The middle of the back, and what stands beside it.
  const size = Math.min(u * 0.055, deep * 0.3);
  if (!layout.middleTaken && at(FROM.rosettes)) {
    const crest = at(FROM.hearts) ? roll.crest : at(FROM.gems) ? 'gem' : 'rosette';
    const tint = crest === 'gem' ? jewel(0) : crest === 'heart' ? HEART : gilt;
    add(middle, line, size * 1.15, crest, 'back', tint, { level: 4.4 });
  } else if (layout.middleTaken && at(FROM.gems)) {
    // A wreath round what is there.
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const r = size * 1.25;
      add(middle + Math.cos(a) * r, line + Math.sin(a) * r, u * 0.011, 'dot', 'back', bead);
    }
  }
  for (const side of [-1, 1]) {
    if (at(FROM.scrolls)) {
      add(middle + side * half * 0.4, line, size, 'scroll', 'back', gilt, {
        along: side < 0 ? 'x' : 'y',
      });
    }
    if (at(FROM.gems)) {
      add(middle + side * half * 0.66, line, size * 0.65, 'gem', 'back', jewel(0));
    }
    if (at(FROM.moreGems)) {
      add(middle + side * half * 0.88, line, size * 0.6, 'heart', 'back', HEART);
    }
  }
  if (at(FROM.crown)) {
    // Little balls standing up along the back's rear edge, the tallest in the middle.
    const balls = 7;
    for (let i = 0; i < balls; i++) {
      const t = (i / (balls - 1)) * 2 - 1;
      const r = u * (0.024 - 0.008 * Math.abs(t));
      parts.push({
        shape: {
          type: 'ellipse',
          x: middle + t * half * 0.92,
          y: back.rear + r * 0.35,
          rx: r,
          ry: r,
        },
        material: 'ornament',
        role: 'ornament',
        level: 4.1,
        along: 'x',
        ornament: 'gem',
        tint: GILDING,
        group: 'back',
      });
    }
  }
  if (at(FROM.moreGems)) {
    for (const [i, f] of finials.entries()) {
      add(f.x, f.y, f.r * 0.5, 'gem', 'back', jewel(i + 1), { level: 4.6 });
    }
  }
  // The sides, at their rear.
  for (const [i, arm] of arms.entries()) {
    const group = `arm${i}`;
    const x = arm.x + arm.w / 2;
    const long = arm.front - arm.rear;
    const r = Math.min(arm.w * 0.34, u * 0.045);
    const outer = i ? arm.x + arm.w : arm.x;
    const place = (share: number) => arm.rear + long * share;
    if (!layout.sidesTaken && at(FROM.rosettes)) {
      add(
        x,
        place(0.16),
        r,
        at(FROM.hearts) ? 'heart' : roll.design,
        group,
        at(FROM.hearts) ? HEART : gilt,
      );
    }
    if (at(FROM.scrolls)) {
      add(x, place(0.3), r * 0.95, 'scroll', group, gilt, { along: i ? 'y' : 'x' });
    }
    if (at(FROM.gems)) {
      add(x, place(0.42), r * 0.7, 'gem', group, jewel(i));
    }
    if (at(FROM.sideScrolls)) {
      // Volutes curling out from the rear of the sides, as far as there is room.
      for (const [share, size] of [
        [0.08, 1],
        [0.24, 0.75],
      ]) {
        const far = r * size;
        const beyond = i
          ? Math.min(layout.right - far, outer + far * 0.45)
          : Math.max(layout.left + far, outer - far * 0.45);
        add(beyond, place(share), far, 'scroll', group, gilt, { along: i ? 'y' : 'x', level: 2.6 });
      }
    }
    if (at(FROM.frontStuds)) {
      // Studs along both edges: the rear half's, or at the gaudiest the whole arm's.
      const till = at(FROM.armGems) ? 0.86 : 0.5;
      for (let k = 0; k < Math.round(till * 18); k++) {
        for (const edge of [0.12, 0.88]) {
          add(arm.x + arm.w * edge, place(0.05 + k / 18), u * 0.009, 'dot', group, bead);
        }
      }
    }
    if (at(FROM.armGems)) {
      add(x, place(0.56), r * 0.55, 'gem', group, jewel(i + 1));
      add(x, place(0.68), r * 0.55, 'gem', group, jewel(i));
    }
  }
  return parts;
}
