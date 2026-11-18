import { EFFECT_GENERATOR } from './effects';
import { GeneratorId, ObjectGenerator, ObjectSpec, Settings } from './object-generator';
import { BUILDINGS } from './buildings';
import { PONDS } from './ponds';
import { STATUES } from './statues';
import { STONE_POOLS } from './stone-pools';
import { TABLES } from './tables';
import { TREES } from './trees';
import { zip, ZipFile } from './zip-writer';

/** The kinds of objects the page makes, in the order of its tabs. */
export const GENERATORS: readonly ObjectGenerator[] = [
  TREES,
  PONDS,
  STONE_POOLS,
  TABLES,
  STATUES,
  BUILDINGS,
  EFFECT_GENERATOR,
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
  const spec = generatorOf(item.generator).spec(item.settings);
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
  /** The image's path inside the archive; null for a plain shape. */
  image: string | null;
}

/** objects.json for the items, and the path of each item's image (null for none), in the same order. */
export function describe(items: readonly SetItem[]): {
  file: { format: 'rrpg-objects'; version: 1; objects: ObjectEntry[] };
  images: (string | null)[];
} {
  const used = new Set<string>();
  const images = items.map((item) => {
    const spec = specOf(item);
    if (!spec.image) {
      return null;
    }
    const base = safeName(spec.name);
    let path = `images/${base}.png`;
    for (let n = 2; used.has(path.toLowerCase()); n++) {
      path = `images/${base} ${n}.png`;
    }
    used.add(path.toLowerCase());
    return path;
  });
  const objects = items.map((item, i): ObjectEntry => {
    const { image: _, ...spec } = specOf(item);
    return { ...spec, image: images[i] };
  });
  return { file: { format: 'rrpg-objects', version: 1, objects }, images };
}

/**
 * The archive for the items: objects.json and a PNG per object with a picture, drawn by {@code render}. The page
 * imports it onto a map (see ObjectImportService).
 */
export async function buildArchive(
  items: readonly SetItem[],
  render: (item: SetItem) => Promise<Uint8Array>,
): Promise<Uint8Array> {
  const { file, images } = describe(items);
  const files: ZipFile[] = [
    { path: 'objects.json', data: new TextEncoder().encode(JSON.stringify(file, null, 2)) },
  ];
  for (let i = 0; i < items.length; i++) {
    const path = images[i];
    if (path) {
      files.push({ path, data: await render(items[i]) });
    }
  }
  return zip(files);
}
