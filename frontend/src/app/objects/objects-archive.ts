import { EFFECT_GENERATOR } from './effects';
import {
  GeneratorId,
  ObjectGenerator,
  ObjectSpec,
  ObjectWall,
  PicturePart,
  Settings,
} from './object-generator';
import { BUILDINGS } from './buildings';
import { PONDS } from './ponds';
import { STATUES } from './statues';
import { STONE_POOLS } from './stone-pools';
import { FURNITURE } from './furniture';
import { MISC } from './misc';
import { TREES } from './trees';
import { EZ_TREES } from './ez-trees';
import { STONES } from './stones';
import { STAIRS } from './stairs';
import { zip, ZipFile } from './zip-writer';
import type { Stairs } from '../core/models';

/** The kinds of objects the page makes, in the order of its tabs. */
export const GENERATORS: readonly ObjectGenerator[] = [
  TREES,
  EZ_TREES,
  STONES,
  PONDS,
  STONE_POOLS,
  FURNITURE,
  STATUES,
  BUILDINGS,
  STAIRS,
  EFFECT_GENERATOR,
  MISC,
];

export function generatorOf(id: GeneratorId): ObjectGenerator {
  return GENERATORS.find((g) => g.id === id) ?? TREES;
}

/** An object in the set being made: how to draw it again (generator, settings, seed), and its name. */
export interface SetItem {
  id: string;
  generator: GeneratorId;
  settings: Settings;
  seed: number;
  name: string;
}

/** The map object an item describes, under the name given to it. */
export function specOf(item: SetItem): ObjectSpec {
  const spec = generatorOf(item.generator).spec(item.settings, item.seed);
  return { ...spec, name: item.name.trim().slice(0, 50) || spec.name };
}

/** A name safe as a file name: letters, digits, spaces, dashes and underscores. */
export function safeName(name: string, otherwise = 'object'): string {
  const safe = name
    .replace(/[^\p{L}\p{N} _-]+/gu, '')
    .trim()
    .slice(0, 60);
  return safe || otherwise;
}

/** One object of objects.json, as ObjectImportService reads it. */
export interface ObjectEntry {
  name: string;
  description: string;
  width: number;
  height: number;
  round: boolean;
  color: string;
  opacity: number;
  blocksVision: boolean;
  visionLimit: number | null;
  /** The path inside the archive of the picture beneath the tokens; null for none (a plain shape). */
  image: string | null;
  /** The path inside the archive of the picture over the tokens (a crown, a roof); null for none. */
  overheadImage: string | null;
  /** Where it leads as stairs, by its tags; left out when it has none. */
  stairs?: Stairs;
  /** Map walls that come with the object (a house's walls, door and windows); left out when it brings none. */
  walls?: ObjectWall[];
}

/** The map walls the item brings, as its generator draws them. */
export function wallsOf(item: SetItem): ObjectWall[] {
  return generatorOf(item.generator).walls?.(item.settings, item.seed) ?? [];
}

/**
 * objects.json for the items, and the paths of each item's pictures beneath and over the tokens (null for none), in
 * the same order. An item with only a picture over the tokens has it under its own name; one with both has the one
 * over the tokens named "... overhead".
 */
export function describe(items: readonly SetItem[]): {
  file: { format: 'rrpg-objects'; version: 1; objects: ObjectEntry[] };
  images: (string | null)[];
  overheadImages: (string | null)[];
} {
  const used = new Set<string>();
  const pathFor = (name: string): string => {
    const base = safeName(name);
    let path = `images/${base}.png`;
    for (let n = 2; used.has(path.toLowerCase()); n++) {
      path = `images/${base} ${n}.png`;
    }
    used.add(path.toLowerCase());
    return path;
  };
  const images: (string | null)[] = [];
  const overheadImages: (string | null)[] = [];
  for (const item of items) {
    const spec = specOf(item);
    images.push(spec.image ? pathFor(spec.name) : null);
    overheadImages.push(
      spec.overhead ? pathFor(spec.image ? `${safeName(spec.name)} overhead` : spec.name) : null,
    );
  }
  const objects = items.map((item, i): ObjectEntry => {
    const { image: _, overhead: __, ...spec } = specOf(item);
    const walls = wallsOf(item);
    return {
      ...spec,
      image: images[i],
      overheadImage: overheadImages[i],
      ...(walls.length > 0 ? { walls } : {}),
    };
  });
  return { file: { format: 'rrpg-objects', version: 1, objects }, images, overheadImages };
}

/**
 * The archive for the items: objects.json and a PNG per picture, beneath or over the tokens, drawn by {@code render}.
 * The page imports it onto a map (see ObjectImportService).
 */
export async function buildArchive(
  items: readonly SetItem[],
  render: (item: SetItem, part: PicturePart) => Promise<Uint8Array>,
): Promise<Uint8Array> {
  const { file, images, overheadImages } = describe(items);
  const files: ZipFile[] = [
    { path: 'objects.json', data: new TextEncoder().encode(JSON.stringify(file, null, 2)) },
  ];
  for (let i = 0; i < items.length; i++) {
    const ground = images[i];
    if (ground) {
      files.push({ path: ground, data: await render(items[i], 'ground') });
    }
    const overhead = overheadImages[i];
    if (overhead) {
      files.push({ path: overhead, data: await render(items[i], 'overhead') });
    }
  }
  return zip(files);
}
