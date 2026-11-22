import { between, random, wholeBetween } from './noise';
import { mixColors, shade } from './object-generator';

/** The colour schemes of trees and bushes, shared by both levels of detail (trees.ts, trees-classic.ts). */

/** The colors of a tree's leaves in a season or setting. */
export interface Scheme {
  /** The shaded underside of the leaves. */
  dark: string;
  base: string;
  light: string;
  /** Outlines. */
  ink: string;
  /** Blossoms, berries, odd leaves or snow, sprinkled on top; none when null. */
  accent: string | null;
  /** Bare branches. */
  bark: string;
}

export const TREE_SCHEMES: Record<string, Scheme> = {
  summer: {
    dark: '#2a5520',
    base: '#3f7a2f',
    light: '#7cc456',
    ink: '#1d3315',
    accent: null,
    bark: '#6b5240',
  },
  spring: {
    dark: '#3b7428',
    base: '#5aa03c',
    light: '#a8e070',
    ink: '#24451a',
    accent: '#f4c2d7',
    bark: '#6b5240',
  },
  autumn: {
    dark: '#7a3412',
    base: '#b3541e',
    light: '#f2b84b',
    ink: '#4a2410',
    accent: '#d8402a',
    bark: '#5e4635',
  },
  winter: {
    dark: '#2f4a3c',
    base: '#4d6b5a',
    light: '#9fb8a8',
    ink: '#22332a',
    accent: '#f4f8fb',
    bark: '#7a6e66',
  },
  dark: {
    dark: '#132619',
    base: '#1f3d2b',
    light: '#47704f',
    ink: '#0b150e',
    accent: null,
    bark: '#3f3129',
  },
};

/** A colour of leaves with its shades: the shaded underside, the middle, and the lit tops. */
export interface Tone {
  dark: string;
  base: string;
  light: string;
}

/**
 * The colours autumn leaves turn, as templates each tree varies: a green a little darker than summer's (leaves not
 * yet turned), yellow, orange and red.
 */
export const AUTUMN_TONES: readonly Tone[] = [
  { dark: '#22461a', base: '#33682a', light: '#689f45' },
  { dark: '#76590f', base: '#bf9620', light: '#f3d860' },
  { dark: '#7a3412', base: '#b3541e', light: '#f2b84b' },
  { dark: '#5c1610', base: '#9a2a1c', light: '#e0623c' },
];

/** The green among {@link AUTUMN_TONES}: never a tree's only colour. */
const STILL_GREEN = 0;

/** Each template's neighbours, which its nuances lean towards: green and yellow, yellow and orange, orange and red. */
const NEIGHBOURS: readonly (readonly number[])[] = [[1], [0, 2], [1, 3], [2]];

/**
 * The base colours of an autumn tree's leaves, as indexes into {@link AUTUMN_TONES}, by the tree's seed: one or two of
 * them, never the green alone.
 */
export function autumnPicks(seed: number): number[] {
  const rand = random(seed ^ 0x6a09e667);
  const count = wholeBetween(rand, 1, 2);
  const order = AUTUMN_TONES.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const picks = order.slice(0, count);
  return count === 1 && picks[0] === STILL_GREEN ? [order[1]] : picks;
}

/**
 * Matte leaves: the lit tops only a little brighter than the middle colour (bright tops looked like metal), the
 * shaded hollows a little less dark.
 */
const matte = (tone: Tone): Tone => ({
  dark: mixColors(tone.dark, tone.base, 0.2),
  base: tone.base,
  light: mixColors(tone.light, tone.base, 0.75),
});

/**
 * The nuances of an autumn tree's base colours (see {@link autumnPicks}): each base varied for the tree (a little
 * lighter or darker, leaning a little towards another colour), then one to four nuances of it, lighter or darker and
 * leaning towards a neighbouring colour; all matte.
 */
export function autumnNuances(seed: number): Tone[][] {
  const rand = random(seed ^ 0x3c6ef372);
  return autumnPicks(seed).map((pick) => {
    const template = AUTUMN_TONES[pick];
    const towards = AUTUMN_TONES[Math.floor(rand() * AUTUMN_TONES.length)];
    const lean = between(rand, 0, 0.2);
    const lighter = between(rand, -0.12, 0.12);
    const each = (f: (key: keyof Tone) => string): Tone => ({
      dark: f('dark'),
      base: f('base'),
      light: f('light'),
    });
    const base = each((key) => shade(mixColors(template[key], towards[key], lean), lighter));
    const count = wholeBetween(rand, 1, 4);
    return Array.from({ length: count }, (_, k) => {
      if (k === 0) {
        return matte(base);
      }
      const near = NEIGHBOURS[pick];
      const neighbour = AUTUMN_TONES[near[Math.floor(rand() * near.length)]];
      const hue = between(rand, 0, 0.3);
      const light = between(rand, -0.16, 0.16);
      return matte(each((key) => shade(mixColors(base[key], neighbour[key], hue), light)));
    });
  });
}

/** Each base colour's share of the clumps, the same whatever its number of nuances: 12 is a multiple of 1 to 4. */
const SHARE = 12;

/**
 * The colours an autumn tree's clumps of leaves take, one each (see {@link autumnNuances}): every nuance repeated so
 * that each base colour has as many clumps as the other, whatever its number of nuances.
 */
export function autumnTones(seed: number): Tone[] {
  return autumnNuances(seed).flatMap((nuances) =>
    nuances.flatMap((tone) => Array.from({ length: SHARE / nuances.length }, () => tone)),
  );
}

/**
 * The colours a tree's clumps of leaves take, one each: several in autumn (see {@link autumnTones}), otherwise none
 * apart from the scheme's own.
 */
export function leafTones(scheme: Scheme, seed: number): Tone[] | null {
  return scheme === TREE_SCHEMES['autumn'] ? autumnTones(seed) : null;
}

/** A pine in autumn: it keeps its needles, green a little darker than in summer. */
const AUTUMN_PINE: Scheme = {
  dark: shade(TREE_SCHEMES['summer'].dark, -0.12),
  base: shade(TREE_SCHEMES['summer'].base, -0.12),
  light: shade(TREE_SCHEMES['summer'].light, -0.12),
  ink: TREE_SCHEMES['summer'].ink,
  accent: null,
  bark: TREE_SCHEMES['autumn'].bark,
};

/** The colours of a tree of {@code type} in a scheme: as the scheme has them, but an evergreen pine does not turn in autumn. */
export function schemeFor(scheme: Scheme, type: string): Scheme {
  return type === 'pine' && scheme === TREE_SCHEMES['autumn'] ? AUTUMN_PINE : scheme;
}
