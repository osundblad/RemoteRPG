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
