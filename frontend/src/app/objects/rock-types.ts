import { isRecord } from '../core/plain-values';
import { Settings } from './object-generator';

/** What runs through a rock, besides gl-rock's noise and cracks (see rock-patterns.ts). */
export type RockPattern = 'plain' | 'speckles' | 'layers' | 'veins' | 'pits' | 'patches' | 'facets';

/** The patterns, in the order they are offered. */
export const ROCK_PATTERNS: readonly { value: RockPattern; label: string }[] = [
  { value: 'plain', label: 'Plain' },
  { value: 'speckles', label: 'Speckles' },
  { value: 'layers', label: 'Layers' },
  { value: 'veins', label: 'Veins' },
  { value: 'pits', label: 'Pits' },
  { value: 'patches', label: 'Patches' },
  { value: 'facets', label: 'Facets' },
];

export function isRockPattern(value: unknown): value is RockPattern {
  return ROCK_PATTERNS.some((p) => p.value === value);
}

/** A kind of rock: its texture. */
export interface RockType {
  label: string;
  /** The palette's colors, gl-rock's aColor, bColor and cColor: from dark to light. */
  a: string;
  b: string;
  c: string;
  colorStrength: number;
  cracksStrength: number;
  pattern: RockPattern;
  patternColor: string;
  patternScale: number;
  patternStrength: number;
  gloss: number;
}

/** The kinds of rock, relatives together. Those sharing a pattern differ clearly in color (see rock-types.spec.ts). */
export const ROCK_TYPES: Record<string, RockType> = {
  granite: {
    label: 'Granite',
    a: '#6f6d69',
    b: '#8e8a84',
    c: '#b9b4ab',
    colorStrength: 1,
    cracksStrength: 0.3,
    pattern: 'speckles',
    patternColor: '#26262a',
    patternScale: 1,
    patternStrength: 0.7,
    gloss: 0,
  },
  roseGranite: {
    label: 'Rose granite',
    a: '#a5483a',
    b: '#dc8270',
    c: '#f8bfae',
    colorStrength: 1,
    cracksStrength: 0.2,
    pattern: 'speckles',
    patternColor: '#4a1f20',
    patternScale: 1.2,
    patternStrength: 0.75,
    gloss: 0.1,
  },
  sandstone: {
    label: 'Sandstone',
    // gl-rock's own palette.
    a: '#806650',
    b: '#99735e',
    c: '#b5a896',
    colorStrength: 1,
    cracksStrength: 0.25,
    pattern: 'layers',
    patternColor: '#d8c3a0',
    patternScale: 1,
    patternStrength: 0.7,
    gloss: 0,
  },
  redSandstone: {
    label: 'Red sandstone',
    a: '#74260f',
    b: '#ad421c',
    c: '#d8743a',
    colorStrength: 1,
    cracksStrength: 0.2,
    pattern: 'layers',
    patternColor: '#ec9f62',
    patternScale: 1.3,
    patternStrength: 0.8,
    gloss: 0,
  },
  slate: {
    label: 'Slate',
    a: '#3b434c',
    b: '#525c66',
    c: '#6e7782',
    colorStrength: 1,
    cracksStrength: 0.4,
    pattern: 'layers',
    patternColor: '#2c3138',
    patternScale: 0.5,
    patternStrength: 0.7,
    gloss: 0.1,
  },
  limestone: {
    label: 'Limestone',
    a: '#a19c90',
    b: '#c0bbae',
    c: '#dcd8cc',
    colorStrength: 1,
    cracksStrength: 0.2,
    pattern: 'plain',
    patternColor: '#8f8877',
    patternScale: 1,
    patternStrength: 0.7,
    gloss: 0,
  },
  chalk: {
    label: 'Chalk',
    a: '#e9e7e0',
    b: '#f5f4ee',
    c: '#ffffff',
    colorStrength: 1,
    cracksStrength: 0.05,
    pattern: 'plain',
    patternColor: '#8a8780',
    patternScale: 1,
    patternStrength: 0.7,
    gloss: 0,
  },
  marble: {
    label: 'Marble',
    a: '#bfbab1',
    b: '#dedad2',
    c: '#f3f1ec',
    colorStrength: 1,
    cracksStrength: 0.15,
    pattern: 'veins',
    patternColor: '#62666e',
    patternScale: 1,
    patternStrength: 0.8,
    gloss: 0.35,
  },
  basalt: {
    label: 'Basalt',
    a: '#2e2f33',
    b: '#46474c',
    c: '#63646a',
    colorStrength: 1,
    cracksStrength: 0.35,
    pattern: 'pits',
    patternColor: '#101114',
    patternScale: 0.9,
    patternStrength: 0.9,
    gloss: 0,
  },
  volcanicRed: {
    label: 'Volcanic red',
    a: '#5c2115',
    b: '#8f3a26',
    c: '#b85a41',
    colorStrength: 1,
    cracksStrength: 0.15,
    pattern: 'pits',
    patternColor: '#2a0f0b',
    patternScale: 1.9,
    patternStrength: 1,
    gloss: 0,
  },
  obsidian: {
    label: 'Obsidian',
    a: '#0b0b0f',
    b: '#15151b',
    c: '#26262f',
    colorStrength: 1,
    cracksStrength: 0.02,
    pattern: 'facets',
    patternColor: '#3a3c46',
    patternScale: 2.4,
    patternStrength: 0.9,
    gloss: 1,
  },
  iceCrystal: {
    label: 'Ice-blue crystal',
    a: '#3f8fc4',
    b: '#7fc6ea',
    c: '#d6f3ff',
    colorStrength: 1,
    cracksStrength: 0.08,
    pattern: 'facets',
    patternColor: '#f4fdff',
    patternScale: 1.1,
    patternStrength: 0.85,
    gloss: 0.8,
  },
  fieldstone: {
    label: 'Fieldstone',
    a: '#5d6268',
    b: '#7b664b',
    c: '#a98f5e',
    colorStrength: 1,
    cracksStrength: 0.25,
    pattern: 'patches',
    patternColor: '#8b8f86',
    patternScale: 1,
    patternStrength: 0.65,
    gloss: 0,
  },
};

/** The rock type's texture as settings: what picking it sets. */
export function rockTypeSettings(type: string): Settings {
  const t = ROCK_TYPES[type] ?? ROCK_TYPES['granite'];
  return {
    aColor: t.a,
    bColor: t.b,
    cColor: t.c,
    colorStrength: t.colorStrength,
    cracksStrength: t.cracksStrength,
    pattern: t.pattern,
    patternColor: t.patternColor,
    patternScale: t.patternScale,
    patternStrength: t.patternStrength,
    gloss: t.gloss,
  };
}

/**
 * Stones settings kept from before there were patterns: with their type's pattern when the texture is the type's own,
 * and plain, as they looked, when it was changed. Others are returned as they are.
 */
export function withRockPattern(settings: unknown): unknown {
  if (!isRecord(settings) || 'pattern' in settings) {
    return settings;
  }
  const texture = rockTypeSettings(String(settings['rockType'] ?? 'granite'));
  const own = ['aColor', 'bColor', 'cColor', 'colorStrength', 'cracksStrength'].every(
    (key) => settings[key] === undefined || settings[key] === texture[key],
  );
  return own ? { ...settings, ...texture } : { ...settings, pattern: 'plain', gloss: 0 };
}
