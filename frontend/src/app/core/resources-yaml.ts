import {
  DEFAULT_RESTS,
  MAX_RESOURCE_FORMULA,
  MAX_RESOURCE_NAME,
  MAX_RESOURCES,
  MAX_REST_NAME,
  MAX_RESTS,
  MOST_OF_A_RESOURCE,
  Resource,
  Rest,
} from './models';
import { flag, isRecord, shown, unknownKeys, wholeNumberIn } from './plain-values';

const RESOURCE_KEYS = ['max', 'for', 'rest', 'counts up', 'everyone sees it'];
const REST_KEYS = ['heals'];

/** What a file writes for a maximum that is each character's own. */
const OWN_MAX = 'own';

/** Whether the rests are those of a campaign that named none: one plain Rest. */
function defaultRests(rests: readonly Rest[]): boolean {
  return (
    rests.length === DEFAULT_RESTS.length &&
    rests.every((r, i) => r.name === DEFAULT_RESTS[i].name && !!r.heals === DEFAULT_RESTS[i].heals)
  );
}

/**
 * The campaign's resources and rests as a settings file has them, each keyed by name: a resource's maximum (a number,
 * a formula, or {@code own}; left out for none), who has it ({@code for: pcs}; left out for PCs and NPCs), the rest
 * that brings it back, and {@code counts up} and {@code everyone sees it} when on; a rest's {@code heals} when on.
 * Each is left out when the campaign has none of its own (no resources, the one plain Rest).
 */
export function resourcesEntry(
  resources: readonly Resource[],
  rests: readonly Rest[],
): { resources?: Map<string, unknown>; rests?: Map<string, unknown> } {
  return {
    ...(resources.length
      ? {
          resources: new Map(
            resources.map((r) => {
              const max = r.ownMax ? OWN_MAX : r.formula ? r.formula : r.max;
              const entry = {
                ...(max !== null && max !== undefined ? { max } : {}),
                ...(r.pcsOnly ? { for: 'pcs' } : {}),
                ...(r.rest ? { rest: r.rest } : {}),
                ...(r.restEmpties ? { 'counts up': true } : {}),
                ...(r.everyone ? { 'everyone sees it': true } : {}),
              };
              return [r.name, Object.keys(entry).length ? entry : null];
            }),
          ),
        }
      : {}),
    ...(rests.length && !defaultRests(rests)
      ? { rests: new Map(rests.map((r) => [r.name, r.heals ? { heals: true } : null])) }
      : {}),
  };
}

/**
 * The rests of a settings file: Name, or Name: { heals: true }. Names that are too long or used twice (ignoring case),
 * and rests beyond the server's limit, are left out; a file without rests has the one plain Rest.
 */
export function readRests(value: unknown, ignored: string[]): Rest[] {
  if (value === undefined || value === null) {
    return [...DEFAULT_RESTS];
  }
  if (!isRecord(value)) {
    ignored.push('rests');
    return [...DEFAULT_RESTS];
  }
  const names = new Set<string>();
  const rests: Rest[] = [];
  for (const [key, entry] of Object.entries(value)) {
    const name = key.trim();
    if (!name || name.length > MAX_REST_NAME || names.has(name.toLowerCase())) {
      ignored.push(`rest ${key}`);
      continue;
    }
    if (entry !== null && !isRecord(entry)) {
      ignored.push(`rest ${name} ${shown(entry)}`);
      continue;
    }
    if (rests.length >= MAX_RESTS) {
      ignored.push(`rest ${name}`);
      continue;
    }
    const fields = entry ?? {};
    ignored.push(...unknownKeys(fields, REST_KEYS).map((k) => `rest ${name} ${k}`));
    names.add(name.toLowerCase());
    rests.push({ name, heals: flag(fields, 'heals', false, `rest ${name}`, ignored) });
  }
  return rests.length ? rests : [...DEFAULT_RESTS];
}

/**
 * The resources of a settings file, given its rests (see {@link resourcesEntry}). A name that is too long or used twice
 * (ignoring case), resources beyond the server's limit, and a maximum that is no number from 0 to 999, formula or
 * {@code own} are left out; so are an unknown {@code for} and a rest the file does not have, the resource keeping
 * the rest of what it says. The server checks the formulas.
 */
export function readResources(
  value: unknown,
  rests: readonly Rest[],
  ignored: string[],
): Resource[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!isRecord(value)) {
    ignored.push('resources');
    return [];
  }
  const names = new Set<string>();
  const resources: Resource[] = [];
  for (const [key, entry] of Object.entries(value)) {
    const name = key.trim();
    const what = `resource ${name}`;
    if (!name || name.length > MAX_RESOURCE_NAME || names.has(name.toLowerCase())) {
      ignored.push(`resource ${key}`);
      continue;
    }
    if (entry !== null && !isRecord(entry)) {
      ignored.push(`${what} ${shown(entry)}`);
      continue;
    }
    const fields = entry ?? {};
    const max = readMax(fields['max']);
    if (!max) {
      ignored.push(`${what} max ${shown(fields['max'])}`);
      continue;
    }
    if (resources.length >= MAX_RESOURCES) {
      ignored.push(what);
      continue;
    }
    ignored.push(...unknownKeys(fields, RESOURCE_KEYS).map((k) => `${what} ${k}`));
    names.add(name.toLowerCase());
    resources.push({
      id: null,
      name,
      ...max,
      pcsOnly: readFor(fields['for'], what, ignored),
      rest: readRest(fields['rest'], rests, what, ignored),
      restEmpties: flag(fields, 'counts up', false, what, ignored),
      everyone: flag(fields, 'everyone sees it', false, what, ignored),
    });
  }
  return resources;
}

/** A maximum as a file writes it; null for one that is none of a number from 0 to 999, a formula and {@code own}. */
function readMax(value: unknown): Pick<Resource, 'max' | 'formula' | 'ownMax'> | null {
  if (value === undefined || value === null) {
    return { max: null, formula: null, ownMax: false };
  }
  if (wholeNumberIn(value, 0, MOST_OF_A_RESOURCE)) {
    return { max: value, formula: null, ownMax: false };
  }
  if (typeof value !== 'string' || !value.trim() || value.length > MAX_RESOURCE_FORMULA) {
    return null;
  }
  return value.trim().toLowerCase() === OWN_MAX
    ? { max: null, formula: null, ownMax: true }
    : { max: null, formula: value.trim(), ownMax: false };
}

/** Whether only PCs have it: {@code for: pcs}; PCs and NPCs when left out or {@code pcs and npcs}. */
function readFor(value: unknown, what: string, ignored: string[]): boolean {
  if (value === undefined || value === null) {
    return false;
  }
  const word = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (word === 'pcs') {
    return true;
  }
  if (word !== 'pcs and npcs') {
    ignored.push(`${what} for ${shown(value)}`);
  }
  return false;
}

/** The rest that brings it back, as the rests spell it; null when left out or the file has no such rest. */
function readRest(
  value: unknown,
  rests: readonly Rest[],
  what: string,
  ignored: string[],
): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  const rest =
    typeof value === 'string'
      ? rests.find((r) => r.name.toLowerCase() === value.trim().toLowerCase())
      : undefined;
  if (!rest) {
    ignored.push(`${what} rest ${shown(value)}`);
    return null;
  }
  return rest.name;
}

/** The read resources with the ids of the campaign's of the same names (ignoring case), so sheets keep what they have. */
export function matchedResources(
  resources: readonly Resource[],
  current: readonly Resource[],
): Resource[] {
  return resources.map((r) => ({
    ...r,
    id: current.find((c) => c.name.trim().toLowerCase() === r.name.toLowerCase())?.id ?? null,
  }));
}
