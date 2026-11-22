/**
 * @license
 * The tree presets of EZ-Tree (https://github.com/dgreenheck/ez-tree), src/lib/presets, MIT License, Copyright (c) 2024
 * Daniel Greenheck; the full notice is in skeleton.ts.
 */

import { TreeOptions } from './skeleton';

/**
 * EZ-Tree's presets, as the options {@link grow} takes: the species of broadleaf trees, pines and bushes its author
 * tuned by eye. Each value is given per level of branches, from the trunk; the textures and colours they name are left
 * out (the trees are coloured by their scheme here).
 */

const UP = { x: 0, y: 1, z: 0 };

export const OAK_MEDIUM: TreeOptions = {
  type: 'deciduous',
  branch: {
    levels: 3,
    angle: [0, 54, 58, 32],
    children: [6, 4, 3],
    force: { direction: UP, strength: 0.02 },
    gnarliness: [0, -0.1, -0.15, 0.09],
    length: [37.24, 11.08, 12.39, 7.16],
    radius: [1.41, 0.9, 0.69, 1.19],
    sections: [8, 6, 3, 1],
    start: [0, 0.49, 0.06, 0.12],
    taper: [0.73, 0.42, 0.69, 0.75],
    twist: [-0.23, 0.42, 0, 0],
  },
  leaves: {
    type: 'oak',
    angle: 42,
    count: 18,
    start: 0.16,
    size: 2.5,
    sizeVariance: 0.7,
    double: true,
  },
};

export const OAK_LARGE: TreeOptions = {
  type: 'deciduous',
  branch: {
    levels: 3,
    angle: [0, 54, 43, 32],
    children: [9, 5, 3],
    force: { direction: UP, strength: 0.02 },
    gnarliness: [-0.04, 0.16, -0.06, 0.09],
    length: [47.7, 29.39, 17.62, 7.16],
    radius: [3, 0.69, 0.69, 1.19],
    sections: [16, 9, 8, 3],
    start: [0, 0.35, 0.1, 0],
    taper: [0.73, 0.42, 0.69, 0.75],
    twist: [-0.23, 0.42, 0, 0],
  },
  leaves: {
    type: 'oak',
    angle: 36,
    count: 10,
    start: 0.16,
    size: 4.5,
    sizeVariance: 0.7,
    double: true,
  },
};

export const ASH_MEDIUM: TreeOptions = {
  type: 'deciduous',
  branch: {
    levels: 3,
    angle: [0, 48, 75, 60],
    children: [7, 4, 3],
    force: { direction: UP, strength: 0.01 },
    gnarliness: [0.03, 0.25, 0.2, 0.09],
    length: [43.47, 27.14, 9.51, 4.6],
    radius: [2, 0.63, 0.76, 0.7],
    sections: [12, 8, 6, 4],
    start: [0, 0.23, 0.33, 0],
    taper: [0.7, 0.7, 0.7, 0.7],
    twist: [0.09, -0.07, 0, 0],
  },
  leaves: {
    type: 'ash',
    angle: 55,
    count: 16,
    start: 0,
    size: 2.67,
    sizeVariance: 0.72,
    double: true,
  },
};

export const ASH_LARGE: TreeOptions = {
  type: 'deciduous',
  branch: {
    levels: 3,
    angle: [0, 39, 39, 51],
    children: [10, 4, 3],
    force: { direction: UP, strength: 0.01 },
    gnarliness: [-0.05, 0.2, 0.16, 0.05],
    length: [45, 29.42, 15.3, 4.6],
    radius: [3.03, 0.53, 0.79, 1.11],
    sections: [12, 8, 6, 4],
    start: [0, 0.32, 0.34, 0],
    taper: [0.7, 0.62, 0.76, 0],
    twist: [0.09, -0.07, 0, 0],
  },
  leaves: {
    type: 'ash',
    angle: 30,
    count: 10,
    start: 0.01,
    size: 4.62,
    sizeVariance: 0.72,
    double: true,
  },
};

export const ASPEN_MEDIUM: TreeOptions = {
  type: 'deciduous',
  branch: {
    levels: 2,
    angle: [0, 75, 32],
    children: [10, 3],
    force: { direction: UP, strength: 0.0148 },
    gnarliness: [0.05, 0.12, 0.12],
    length: [50, 6.07, 11.19],
    radius: [0.72, 0.41, 0.7],
    sections: [12, 10, 8],
    start: [0, 0.59, 0.35],
    taper: [0.37, 0.13, 0.7],
    twist: [0, 0, 0],
  },
  leaves: {
    type: 'aspen',
    angle: 30,
    count: 11,
    start: 0.124,
    size: 2.5,
    sizeVariance: 0.7,
    double: true,
  },
};

export const ASPEN_LARGE: TreeOptions = {
  type: 'deciduous',
  branch: {
    levels: 2,
    angle: [0, 47, 63],
    children: [10, 6],
    force: { direction: UP, strength: 0.0217 },
    gnarliness: [0.05, -0.03, 0.12],
    length: [69.6, 18.56, 11.19],
    radius: [1.11, 0.58, 0.7],
    sections: [12, 10, 8],
    start: [0, 0.62, 0.05],
    taper: [0.7, 0.13, 0.7],
    twist: [0, 0, 0],
  },
  leaves: {
    type: 'aspen',
    angle: 36,
    count: 20,
    start: 0.152,
    size: 3.48,
    sizeVariance: 0.7,
    double: true,
  },
};

export const PINE_MEDIUM: TreeOptions = {
  type: 'evergreen',
  branch: {
    levels: 1,
    angle: [0, 110],
    children: [82],
    force: { direction: UP, strength: -0.003 },
    gnarliness: [0.05, 0.08],
    length: [50, 23.87],
    radius: [1.05, 0.36],
    sections: [12, 10],
    start: [0, 0.27],
    taper: [0.7, 0.7],
    twist: [0, 0],
  },
  leaves: {
    type: 'pine',
    angle: 39,
    count: 30,
    start: 0.09,
    size: 1.435,
    sizeVariance: 0.201,
    double: true,
  },
};

export const PINE_LARGE: TreeOptions = {
  type: 'evergreen',
  branch: {
    levels: 1,
    angle: [0, 129.13],
    children: [100],
    force: { direction: UP, strength: 0.009 },
    gnarliness: [0.05, 0.08],
    length: [65.25, 34.85],
    radius: [1.27, 0.366],
    sections: [12, 10],
    start: [0, 0.293],
    taper: [0.7, 0.7],
    twist: [0, 0],
  },
  leaves: {
    type: 'pine',
    angle: 17,
    count: 18,
    start: 0.076,
    size: 2.61,
    sizeVariance: 0.201,
    double: true,
  },
};

export const BUSH_1: TreeOptions = {
  type: 'deciduous',
  branch: {
    levels: 3,
    angle: [0, 21.52, 62.61, 60],
    children: [7, 3, 2],
    force: { direction: UP, strength: 0 },
    gnarliness: [0.11, 0.09, 0.05, 0.09],
    length: [0.1, 15.3, 5.59, 4.6],
    radius: [0.58, 0.95, 0.76, 0.7],
    sections: [6, 6, 10, 10],
    start: [0, 0.53, 0.33, 0],
    taper: [0.7, 0.7, 0.7, 0.7],
    twist: [0.3, -0.07, 0, 0],
  },
  leaves: {
    type: 'ash',
    angle: 55,
    count: 12,
    start: 0,
    size: 2.45,
    sizeVariance: 0.717,
    double: true,
  },
};

export const BUSH_2: TreeOptions = {
  type: 'deciduous',
  branch: {
    levels: 2,
    angle: [0, 19.57, 27.39],
    children: [10, 3],
    force: { direction: UP, strength: 0 },
    gnarliness: [0.022, 0.109, 0.05],
    length: [0.1, 19.65, 7.7],
    radius: [0.58, 0.95, 0.76],
    sections: [3, 4, 10],
    start: [0, 0.641, 0.707],
    taper: [0.7, 0.7, 0.7],
    twist: [0.359, -0.043, 0],
  },
  leaves: {
    type: 'aspen',
    angle: 55,
    count: 7,
    start: 0,
    size: 2.45,
    sizeVariance: 0.717,
    double: true,
  },
};

export const BUSH_3: TreeOptions = {
  type: 'evergreen',
  branch: {
    levels: 3,
    angle: [0, 66.52, 52.83, 0],
    children: [13, 4, 4],
    force: { direction: UP, strength: 0 },
    gnarliness: [0.054, 0.065, 0.05, 0.09],
    length: [10.96, 21.82, 13.13, 5.53],
    radius: [0.58, 0.95, 0.686, 0.739],
    sections: [4, 3, 3, 10],
    start: [0, 0.141, 0.293, 0],
    taper: [0.7, 0.7, 0.7, 0.7],
    twist: [0.3, -0.033, 0, 0],
  },
  leaves: {
    type: 'pine',
    angle: 54,
    count: 3,
    start: 0.152,
    size: 3.04,
    sizeVariance: 0.457,
    double: true,
  },
};

export const OAK_SMALL: TreeOptions = {
  type: 'deciduous',
  branch: {
    levels: 3,
    angle: [0, 54, 58, 32],
    children: [4, 2, 3],
    force: { direction: UP, strength: 0.01 },
    gnarliness: [0.07, -0.08, 0.11, 0.09],
    length: [28.08, 4.55, 9.78, 7.16],
    radius: [1, 1.02, 0.69, 1.19],
    sections: [16, 9, 8, 1],
    start: [0, 0.49, 0.06, 0.12],
    taper: [0.73, 0.42, 0.69, 0.75],
    twist: [-0.23, 0.42, 0, 0],
  },
  leaves: {
    type: 'oak',
    angle: 42,
    count: 14,
    start: 0.16,
    size: 1.38,
    sizeVariance: 0.7,
    double: true,
  },
};

export const ASH_SMALL: TreeOptions = {
  type: 'deciduous',
  branch: {
    levels: 2,
    angle: [0, 48, 75],
    children: [10, 3],
    force: { direction: UP, strength: 0.01 },
    gnarliness: [0.11, 0.09, 0.05],
    length: [23.87, 18, 5.59],
    radius: [0.81, 0.56, 0.76],
    sections: [12, 10, 10],
    start: [0, 0.53, 0.33],
    taper: [0.7, 0.7, 0.7],
    twist: [0.3, -0.07, 0],
  },
  leaves: {
    type: 'ash',
    angle: 55,
    count: 30,
    start: 0,
    size: 2.05,
    sizeVariance: 0.717,
    double: true,
  },
};

export const ASPEN_SMALL: TreeOptions = {
  type: 'deciduous',
  branch: {
    levels: 2,
    angle: [0, 70, 35],
    children: [4, 3],
    force: { direction: UP, strength: 0.0109 },
    gnarliness: [0.04, -0.01, 0.12],
    length: [23.99, 3.36, 7.7],
    radius: [0.37, 0.41, 0.7],
    sections: [12, 10, 8],
    start: [0, 0.45, 0.33],
    taper: [0.37, 0.13, 0.7],
    twist: [0, 0, 0],
  },
  leaves: {
    type: 'aspen',
    angle: 30,
    count: 13,
    start: 0.2,
    size: 2.5,
    sizeVariance: 0.7,
    double: true,
  },
};

export const PINE_SMALL: TreeOptions = {
  type: 'evergreen',
  branch: {
    levels: 1,
    angle: [0, 117],
    children: [91],
    force: { direction: UP, strength: 0 },
    gnarliness: [0.05, 0.08],
    length: [39.55, 12.12],
    radius: [0.55, 0.41],
    sections: [12, 10],
    start: [0, 0.16],
    taper: [0.7, 0.7],
    twist: [0, 0],
  },
  leaves: {
    type: 'pine',
    angle: 10,
    count: 21,
    start: 0,
    size: 0.965,
    sizeVariance: 0.7,
    double: true,
  },
};

/**
 * EZ-Tree's own defaults (src/lib/options.js), per level of branches: the values a preset of fewer levels leaves out,
 * used when more levels are asked for.
 */
export const DEFAULT_BRANCH: Omit<TreeOptions['branch'], 'levels' | 'force' | 'broken'> = {
  angle: [0, 70, 60, 60],
  children: [7, 7, 5],
  gnarliness: [0.15, 0.2, 0.3, 0.02],
  length: [20, 20, 10, 1],
  radius: [1.5, 0.7, 0.7, 0.7],
  sections: [12, 10, 8, 6],
  start: [0, 0.4, 0.3, 0.3],
  taper: [0.7, 0.7, 0.7, 0.7],
  twist: [0, 0, 0, 0],
};
