import { isRecord } from '../core/plain-values';
import { GeneratorId, Settings } from '../objects/object-generator';
import { furnitureOfTable, migratedFurniture } from '../objects/furniture';
import { GENERATORS, SetItem } from '../objects/objects-archive';
import { withRockPattern } from '../objects/rock-types';

/**
 * What the object generator page keeps in this browser (the kind chosen, each kind's settings, the set, the file name,
 * the detail and the locks), and that read back from an older version or edited by hand: migrated to what this one
 * has, and what it cannot show left out.
 */

/** A set holds at most as many objects as one import takes (ObjectImportService.MAX_OBJECTS). */
export const MAX_SET = 200;

export interface Saved {
  generator: GeneratorId;
  settings: Partial<Record<GeneratorId, Settings>>;
  items: SetItem[];
  fileName: string;
  /** The level of detail chosen for the generators that have more than one. */
  detail?: number;
  /** The settings locked against Randomize, by generator: their keys. */
  locks?: Partial<Record<GeneratorId, string[]>>;
}

/**
 * What was saved by an older version, as this one has it: in the chosen tab, the settings and the set.
 */
export function migrated(saved: Partial<Saved>): Partial<Saved> {
  return withFurniture(withPondsAndPatterns(saved));
}

/**
 * Before the natural pools were renamed ponds (and "pools" became the stone ones), their generator id "pool" is "pond"
 * now; and stones being made before there were patterns get one ({@link withRockPattern}), while those in the set stay
 * plain.
 */
function withPondsAndPatterns(saved: Partial<Saved>): Partial<Saved> {
  const id = (generator: string | undefined) =>
    (generator === 'pool' ? 'pond' : generator) as GeneratorId;
  const settings = saved.settings as Record<string, Settings> | undefined;
  const { pool, ...others } = isRecord(settings) ? settings : {};
  if ('stone' in others) {
    others['stone'] = withRockPattern(others['stone']) as Settings;
  }
  return {
    ...saved,
    ...(saved.generator ? { generator: id(saved.generator) } : {}),
    ...(settings ? { settings: pool && !others['pond'] ? { ...others, pond: pool } : others } : {}),
    ...(Array.isArray(saved.items)
      ? {
          // Anything that is not an object is left for usable() to drop.
          items: saved.items.map((item) =>
            item && typeof item === 'object' ? { ...item, generator: id(item.generator) } : item,
          ),
        }
      : {}),
  };
}

/** Tables, which once had a tab of their own, and furniture from when every piece was a kind (see furniture.ts). */
function withFurniture(saved: Partial<Saved>): Partial<Saved> {
  const chosen = saved.generator === 'table';
  const next = { ...saved, ...(chosen ? { generator: 'furniture' as const } : {}) };
  const settings = saved.settings ?? {};
  if (isRecord(settings)) {
    const { table, furniture, ...others } = settings;
    if (chosen || isRecord(table) || isRecord(furniture)) {
      const own = isRecord(furniture) ? migratedFurniture(furniture) : {};
      const {
        kind: _,
        shape,
        ...dressing
      } = isRecord(table) ? furnitureOfTable(table) : ({} as Settings);
      next.settings = {
        ...others,
        furniture: {
          ...own,
          ...dressing,
          // The furniture stays the piece it was, unless it was a table that was being made.
          ...(chosen ? { kind: 'table', ...(shape === undefined ? {} : { shape }) } : {}),
        },
      };
    }
  }
  if (Array.isArray(saved.items)) {
    next.items = saved.items.map((item) =>
      !isRecord(item) || !isRecord(item.settings)
        ? item
        : item.generator === 'table'
          ? { ...item, generator: 'furniture', settings: furnitureOfTable(item.settings) }
          : item.generator === 'furniture'
            ? { ...item, settings: migratedFurniture(item.settings) }
            : item,
    );
  }
  return next;
}

/**
 * What was saved, without anything this page could not show: saved data may be from an older version or edited by
 * hand, and one broken item must not keep the page from opening. Keeps the set's well-formed items (at most a full
 * set), and the settings and chosen generator only when they are of the right kind.
 */
export function usable(saved: Partial<Saved>): Partial<Saved> {
  const known = (id: unknown): id is GeneratorId => GENERATORS.some((g) => g.id === id);
  const items = Array.isArray(saved.items)
    ? saved.items
        .filter(
          (item: unknown): item is SetItem =>
            isRecord(item) &&
            typeof item['id'] === 'string' &&
            typeof item['name'] === 'string' &&
            known(item['generator']) &&
            isRecord(item['settings']) &&
            Number.isFinite(item['seed']),
        )
        .slice(0, MAX_SET)
    : undefined;
  return {
    ...(known(saved.generator) ? { generator: saved.generator } : {}),
    ...(isRecord(saved.settings) ? { settings: saved.settings } : {}),
    ...(items ? { items } : {}),
    ...(typeof saved.fileName === 'string' ? { fileName: saved.fileName } : {}),
    ...(Number.isInteger(saved.detail) ? { detail: saved.detail } : {}),
    ...(isRecord(saved.locks)
      ? {
          locks: Object.fromEntries(
            Object.entries(saved.locks)
              .filter(([id, keys]) => known(id) && Array.isArray(keys))
              .map(([id, keys]) => [id, (keys as unknown[]).filter((k) => typeof k === 'string')]),
          ),
        }
      : {}),
  };
}
