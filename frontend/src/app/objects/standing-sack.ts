import type { BagCut, BagShape } from './cloth-bag';
import { between, perlin, random } from './noise';

/**
 * Sacks standing up, seen from above: a tied one's shoulders, folded towards the cord round its neck, and the ruff bunched
 * over it; or an open one's rim, rolled down round the grain in it. Round, so made as such rather than simulated as a lying
 * bag is (cloth-bag.ts).
 */

/** How far down its cloth a tied sack's cord is, and how far from the middle an open one's grain reaches along it. */
const TIE = 0.2;
const GRAIN = 0.3;
/** How far from the middle the ruff's edge is along the cloth, and how wide the neck is inside its cord. */
const RUFF = 0.1;
const NECK = 0.12;
/** How high a tied and an open sack stand, for a sack 1 wide. */
const TIED_HEIGHT = 0.95;
const OPEN_HEIGHT = 0.8;
/** The points round each half of a sack, and down it. */
const COLS = 45;
const ROWS = 61;

const smooth = (a: number, b: number, t: number) => {
  const u = Math.max(0, Math.min(1, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/** How far from the middle and how high the sack is at {@code v} down it, at an angle round it. */
type Profile = (v: number, angle: number) => { r: number; z: number };

/** A tied sack, its folds each its own length and width. */
function tiedProfile(seed: number): Profile {
  const rand = random(seed ^ 0x2f1b6a9d);
  const folds = Math.round(between(rand, 8, 12));
  const pleats = Math.round(between(rand, 5, 7));
  const phase = rand() * Math.PI * 2;
  return (v, angle) => {
    const x = Math.cos(angle);
    const y = Math.sin(angle);
    const bent = perlin(x, y, 0.8, seed + 3) * 0.5;
    // The cord stands out round the neck.
    const cord = 0.05 * Math.exp(-(((v - TIE) / 0.03) ** 2));
    if (v < TIE) {
      // The bunched ruff: its crumpled inside from the middle out to its edge, then down to the cord.
      const pleat = Math.cos(angle * pleats + phase + bent * 2);
      const edge = 0.15 + 0.03 * pleat + perlin(x, y, 0.5, seed + 5) * 0.06;
      if (v < RUFF) {
        const out = v / RUFF;
        const crumple = perlin(x * out, y * out, 0.4, seed + 13) * 0.08;
        return {
          r: edge * out,
          z: TIED_HEIGHT * (0.95 + 0.1 * out ** 2) + (0.05 * pleat * out + crumple * out) * 0.9,
        };
      }
      const down = (v - RUFF) / (TIE - RUFF);
      return {
        r: edge + (NECK - edge) * down + cord,
        z: TIED_HEIGHT * (1.05 - 0.17 * down) + 0.045 * pleat * (1 - down),
      };
    }
    const t = (v - TIE) / (1 - TIE);
    // Creases between rounded folds, fading out on the way down, each at its own place.
    const crease = Math.abs(Math.sin((angle * folds) / 2 + phase + bent * 1.6));
    const reach = 0.5 + perlin(x, y, 0.35, seed + 7) * 0.22;
    const deep = smooth(0.02, 0.1, t) * (1 - smooth(0.12, Math.max(0.2, reach), t));
    const fold = (Math.sqrt(crease) - 0.75) * deep;
    const swell = 1 + perlin(x * 0.9, y * 0.9 + t, 0.6, seed + 11) * 0.06;
    const shoulder = Math.min(1, t / 0.6) * (Math.PI / 2);
    const side = Math.max(0, (t - 0.6) / 0.4);
    const r =
      NECK + cord + (0.36 * Math.sin(shoulder) ** 0.92 + 0.03 * Math.sin(side * Math.PI)) * swell;
    const z =
      TIED_HEIGHT * (side > 0 ? 0.42 * (1 - side) : 0.42 + 0.44 * Math.cos(shoulder) ** 0.9);
    return { r: r * (1 + fold * 0.14), z: z + fold * 0.13 };
  };
}

/** An open sack: its grain heaped a little, its rim rolled outwards, uneven as rolled by hand. */
function openProfile(seed: number): Profile {
  const rand = random(seed ^ 0x5bd1e995);
  const full = between(rand, -0.16, -0.06);
  const heap = between(rand, 0.04, 0.1);
  const aside = rand() * Math.PI * 2;
  return (v, angle) => {
    const x = Math.cos(angle);
    const y = Math.sin(angle);
    const level = OPEN_HEIGHT + full;
    const inner = 0.35 + perlin(x, y, 0.7, seed + 3) * 0.025;
    if (v <= GRAIN) {
      const r = (v / GRAIN) * inner;
      const lumps = perlin(x * r, y * r, 0.22, seed + 5) * 0.025;
      const tilt = Math.cos(angle - aside) * r * 0.1;
      return { r, z: level + heap * (1 - (v / GRAIN) ** 2) + lumps + tilt };
    }
    const edge = perlin(x * inner, y * inner, 0.22, seed + 5) * 0.025;
    const rim = level + edge + Math.cos(angle - aside) * inner * 0.1;
    const tube = 0.062 + perlin(x, y, 0.45, seed + 9) * 0.016;
    const wrinkle = perlin(x * 3, y * 3, 0.45, seed + 13) * 0.012;
    const top = OPEN_HEIGHT + perlin(x, y, 0.8, seed + 15) * 0.04;
    if (v < 0.4) {
      const t = (v - GRAIN) / (0.4 - GRAIN);
      return { r: inner + 0.015 * t, z: rim + (top - tube - rim) * t };
    }
    if (v < 0.68) {
      // Over the roll, from its inside round to under its outside.
      const round = Math.PI * (1 - (v - 0.4) / 0.28) * 1.15 - Math.PI * 0.15;
      const r = inner + 0.015 + tube + Math.cos(round) * (tube + wrinkle);
      return { r, z: top - tube + Math.sin(round) * (tube + wrinkle) };
    }
    const t = (v - 0.68) / 0.32;
    const swell = 1 + perlin(x, y + t, 0.6, seed + 11) * 0.04;
    const r = (inner + 0.11 + 0.07 * Math.sin(Math.min(1, t * 1.25) * Math.PI)) * swell;
    return { r, z: (top - 1.4 * tube) * (1 - t) };
  };
}

/** The sack of the cut ({@link BagCut.standing}), 1 wide or a little more; the same cut always gives the same shape. */
export function standingSack(cut: BagCut): BagShape {
  const open = !!cut.standing?.open;
  const profile = (open ? openProfile : tiedProfile)(cut.seed);
  const rand = random(cut.seed ^ 0x71374491);
  // The ruff leans to a side; the sack stands a little askew; its bottom corners stick out where its sides are sewn.
  const lean = { angle: rand() * Math.PI * 2, far: open ? 0 : between(rand, 0.02, 0.06) };
  const askew = { angle: rand() * Math.PI * 2, far: between(rand, 0, 0.05) };
  const ears = between(rand, 0.06, 0.13);
  const sheets: [number[], number[]] = [[], []];
  for (const [sheet, points] of sheets.entries()) {
    for (let j = 0; j < ROWS; j++) {
      const v = j / (ROWS - 1);
      for (let i = 0; i < COLS; i++) {
        const u = i / (COLS - 1);
        // The front half from its left side round to its right; the back half the same way.
        const angle = Math.PI * (1 - u) * (sheet ? -1 : 1);
        const { r, z } = profile(v, angle);
        const low = smooth(0.82, 1, v);
        const ear = ears * low * Math.abs(Math.cos(angle)) ** 14;
        const up = open ? 0 : Math.max(0, 1 - v / TIE);
        points.push(
          Math.cos(angle) * (r + ear) +
            Math.cos(lean.angle) * lean.far * up +
            Math.cos(askew.angle) * askew.far * z,
          Math.sin(angle) * r +
            Math.sin(lean.angle) * lean.far * up +
            Math.sin(askew.angle) * askew.far * z,
          Math.max(0, z),
        );
      }
    }
  }
  return centred(sheets, open ? null : TIE, open ? GRAIN : null);
}

/** The sheets as a shape, moved so its extent is about its middle. */
function centred(
  sheets: [number[], number[]],
  tie: number | null,
  contents: number | null,
): BagShape {
  const all = [...sheets[0], ...sheets[1]];
  const range = (k: number) => {
    const values = all.filter((_, at) => at % 3 === k);
    return [Math.min(...values), Math.max(...values)];
  };
  const [x0, x1] = range(0);
  const [y0, y1] = range(1);
  const middle = [(x0 + x1) / 2, (y0 + y1) / 2, 0];
  const [top, bottom] = sheets.map((points) =>
    Float32Array.from(points, (value, at) => value - middle[at % 3]),
  );
  return {
    cols: COLS,
    rows: ROWS,
    top,
    bottom,
    halfWidth: (x1 - x0) / 2,
    halfHeight: (y1 - y0) / 2,
    tall: range(2)[1],
    tie,
    contents,
  };
}
