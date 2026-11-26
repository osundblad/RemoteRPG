import { between, Random } from './noise';
import { Point } from './shapes';
import { boxOf, circle, middleOf, Part } from './parts';

/**
 * How a high seat or a throne lies when it is nearly broken (its wear past BROKEN, parts.ts): its back, each arm and
 * each knob with a fate of its own. The chairs and stools break in chairs.ts.
 */

/** What may have become of a seat's back, of an arm, and of a knob. */
type BackDamage = 'whole' | 'askew' | 'off';
type ArmDamage = 'whole' | 'askew' | 'off' | 'missing';
type KnobDamage = 'whole' | 'off' | 'missing';

/** One of the fates, each as likely as its weight says. */
function fate<T extends string>(rand: Random, weights: Record<T, number>): T {
  const all = Object.entries(weights) as [T, number][];
  let left = rand() * all.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [name, weight] of all) {
    left -= weight;
    if (left < 0) {
      return name;
    }
  }
  return all[0][0];
}

/**
 * A high seat or throne nearly broken, each its own way: its back pushed askew or fallen off behind it, or still in
 * place; each arm whole, snapped and turned, fallen off beside the seat, or gone but for a splintered stub; each knob in
 * place, rolled away, or gone, its peg left; what covers the seat pushed aside.
 */
export function brokenSeat(parts: Part[], rand: Random, u: number): Part[] {
  const knobs = parts.filter((p) => p.corner);
  let back: BackDamage;
  let arms: ArmDamage[];
  let lost: KnobDamage[];
  do {
    back = fate(rand, { whole: 45, askew: 35, off: 20 });
    arms = [0, 1].map(() => fate(rand, { whole: 38, askew: 22, off: 22, missing: 18 }));
    lost = knobs.map(() => fate(rand, { whole: 58, off: 18, missing: 24 }));
    // Nearly broken: at least two things wrong, and not only with its knobs.
  } while (
    [back, ...arms, ...lost].filter((d) => d !== 'whole').length < 2 ||
    [back, ...arms].every((d) => d === 'whole')
  );
  const firstOf = (group: string) => parts.find((p) => p.group === group)!;
  const pivotOf = (group: string) => middleOf(firstOf(group).shape);
  const side = rand() < 0.5 ? -1 : 1;
  const moves: Record<string, Part['move']> = {};
  if (back !== 'whole') {
    moves['back'] = {
      dx: side * u * (back === 'off' ? between(rand, 0, 0.1) : 0.05),
      dy: back === 'off' ? -u * between(rand, 0.09, 0.14) : u * 0.02,
      turn: side * between(rand, back === 'off' ? 0.05 : 0.1, back === 'off' ? 0.2 : 0.3),
      pivot: pivotOf('back'),
    };
  }
  const stubs: Record<string, Part> = {};
  arms.forEach((damage, i) => {
    const group = `arm${i}`;
    const sign = i ? 1 : -1;
    if (damage === 'askew') {
      moves[group] = {
        dx: sign * u * 0.02,
        dy: u * 0.04,
        turn: sign * between(rand, 0.2, 0.45),
        pivot: pivotOf(group),
      };
    } else if (damage === 'off') {
      moves[group] = {
        dx: sign * u * between(rand, 0.09, 0.13),
        dy: u * between(rand, 0, 0.05),
        turn: between(rand, -0.2, 0.2),
        pivot: pivotOf(group),
      };
    } else if (damage === 'missing') {
      stubs[group] = stubOf(firstOf(group), rand);
    }
  });
  const within = (part: Part, stub: Part) => {
    const box = boxOf(stub.shape);
    const m = middleOf(part.shape);
    return m.y <= box.y + box.h - boxOf(part.shape).h / 2;
  };
  return parts.flatMap((part): Part[] => {
    const group = part.group ?? '';
    const gone = stubs[group];
    const knobAt = knobs.indexOf(part);
    if (knobAt >= 0 && lost[knobAt] === 'off') {
      // Rolled away: what it was on no longer carries it.
      const away = group === 'back' ? -1 : 1;
      return [
        {
          ...part,
          level: 0.5,
          move: {
            dx: between(rand, -1, 1) * u * 0.1,
            dy: away * u * between(rand, 0.06, 0.13),
            turn: 0,
            pivot: middleOf(part.shape),
          },
        },
      ];
    }
    if (gone) {
      return part === firstOf(group)
        ? [gone]
        : part.role === 'ornament' && within(part, gone)
          ? [part]
          : [];
    }
    if (knobAt >= 0 && lost[knobAt] === 'missing') {
      const m = middleOf(part.shape);
      const peg: Part = { ...part, shape: circle(m.x, m.y, boxOf(part.shape).w * 0.19) };
      return [moves[group] ? { ...peg, move: moves[group] } : peg];
    }
    if (part.role === 'ornament' && onLostKnob(part, knobs, lost)) {
      return [];
    }
    if (moves[group]) {
      const off = group.startsWith('arm') && arms[Number(group.slice(3))] === 'off';
      // Fallen off, it lies on the floor, under what stands.
      return [{ ...part, move: moves[group], level: off ? part.level - 2.4 : part.level }];
    }
    if (part.role === 'cushion') {
      return [
        {
          ...part,
          move: {
            dx: between(rand, -1, 1) * u * 0.06,
            dy: between(rand, 0, 1) * u * 0.05,
            turn: between(rand, -0.4, 0.4),
            pivot: middleOf(part.shape),
          },
        },
      ];
    }
    return [part];
  });
}

/** Whether an ornament sits on a knob that is not in its place. */
function onLostKnob(part: Part, knobs: Part[], lost: KnobDamage[]): boolean {
  const m = middleOf(part.shape);
  return knobs.some((knob, i) => {
    const k = middleOf(knob.shape);
    return lost[i] !== 'whole' && Math.hypot(m.x - k.x, m.y - k.y) < boxOf(knob.shape).w * 0.25;
  });
}

/** What is left of an arm broken off: its rear end, splintered. */
function stubOf(arm: Part, rand: Random): Part {
  const box = boxOf(arm.shape);
  const left = box.h * between(rand, 0.22, 0.4);
  const points: Point[] = [
    { x: box.x, y: box.y },
    { x: box.x + box.w, y: box.y },
  ];
  const splinters = 7;
  for (let i = 0; i <= splinters; i++) {
    const long = (i % 2 ? 0.72 : 1) * left + between(rand, -0.06, 0.06) * left;
    points.push({ x: box.x + box.w * (1 - i / splinters), y: box.y + long });
  }
  return { ...arm, shape: { type: 'poly', points }, splintered: true };
}
