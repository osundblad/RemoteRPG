import { gearFromInput } from './gear';
import { CampaignStat, Gear, SheetInput } from './models';
import { withoutUnknownNames } from './sheet-yaml';
import { gearFromYaml } from './gear-yaml';
import { isYamlName, isZipName } from './file-names';
import { readZipBytes, roomFor, ZipRoom } from './zip-reader';

/** The longest YAML text read as gear or a creature, in characters: many times what the largest of them take. */
export const MAX_YAML_TEXT = 250_000;
/** The most pieces read at a time: far more than a campaign or a sheet may have. */
const MOST_PIECES = 2000;
/** How many of the things left out are named. */
const MOST_NAMED = 1000;
/** How much of each is shown, in characters, and how many of what is wrong with a file. */
const SHOWN_NAME = 200;
const SHOWN_PROBLEMS = 5;

/** The text, cut when it is longer than is shown of one; the character at the cut may be half of one, so it goes. */
function cut(text: string): string {
  return text.length > SHOWN_NAME
    ? `${[...text.slice(0, SHOWN_NAME)].slice(0, -1).join('')}...`
    : text;
}

/** A file to read gear from: its name and contents. */
export interface GearFileData {
  name: string;
  bytes: Uint8Array;
}

/** What {@link readGearFiles} found: the gear and weapons, what was left out, and the files that could not be read. */
export interface GearFilesRead {
  gear: Gear[];
  weapons: Gear[];
  ignored: string[];
  problems: string[];
}

/** The contents of files the user chose. */
export async function fileData(files: Iterable<File>): Promise<GearFileData[]> {
  const data: GearFileData[] = [];
  for (const file of files) {
    data.push({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
  }
  return data;
}

/** The YAML files of a ZIP archive by name, as text: stored or deflated, the methods archives use. */
export async function readZip(bytes: Uint8Array, room?: ZipRoom): Promise<Map<string, string>> {
  const utf8 = new TextDecoder();
  const files = new Map<string, string>();
  for (const [name, content] of await readZipBytes(bytes, isYamlName, room)) {
    files.set(name, utf8.decode(content));
  }
  return files;
}

/**
 * Reads the gear and weapons in files: YAML files (gear, weapons, sheet or campaign settings files) and ZIP archives of
 * them. With {@code weapons} a file of nothing but pieces by name is weapons, else gear. Stats and hit locations the
 * campaign does not have are left out ({@code ignored}); a file that cannot be read is named in {@code problems} and
 * the others still count, but none after {@link MOST_PIECES} pieces. {@code onSheet}: the pieces are for a sheet (on, a weapon with all its durability).
 */
export async function readGearFiles(
  files: readonly GearFileData[],
  options: {
    weapons: boolean;
    stats: readonly CampaignStat[];
    locations: readonly { name: string; number: number | null }[];
    onSheet: boolean;
  },
): Promise<GearFilesRead> {
  const result: GearFilesRead = { gear: [], weapons: [], ignored: [], problems: [] };
  // each file or archive entry in order, or why it could not be read
  const texts: { name: string; text: string; problem?: string }[] = [];
  const room = roomFor(files.filter((f) => isZipName(f.name)).map((f) => f.bytes));
  for (const file of files) {
    if (isZipName(file.name)) {
      try {
        const entries = await readZip(file.bytes, room);
        for (const [name, text] of entries) {
          texts.push({ name: `${file.name}: ${name}`, text });
        }
      } catch (e) {
        texts.push({
          name: file.name,
          text: '',
          problem: e instanceof Error ? e.message : 'not a ZIP archive',
        });
      }
    } else {
      texts.push({ name: file.name, text: new TextDecoder().decode(file.bytes) });
    }
  }
  const emptySheet: SheetInput = { stats: {}, skills: {}, hp: { total: null, locations: {} } };
  // A few files may name very much, as YAML can repeat what it has: it is cut, not spread into a call.
  const leaveOut = (names: readonly string[]) => {
    const room = MOST_NAMED - result.ignored.length;
    if (room > 0) {
      result.ignored.push(
        ...names.slice(0, room).map(cut),
        ...(names.length > room ? ['...'] : []),
      );
    }
  };
  let pieces = 0;
  for (const { name, text, problem } of texts) {
    if (problem) {
      result.problems.push(`${name}: ${problem}`);
      continue;
    }
    if (text.length > MAX_YAML_TEXT) {
      result.problems.push(`${name}: too long for a file of gear`);
      continue;
    }
    const ignored: string[] = [];
    const read = gearFromYaml(text, ignored, options.weapons ? 'weapons' : 'gear');
    leaveOut(ignored);
    if (!read.ok) {
      result.problems.push(
        `${name}: ${read.problems.slice(0, SHOWN_PROBLEMS).map(cut).join(', ')}`,
      );
      continue;
    }
    pieces += read.gear.length + read.weapons.length;
    if (pieces > MOST_PIECES) {
      result.problems.push(
        `${name}: more than ${MOST_PIECES} pieces in all, so the rest was left out`,
      );
      break;
    }
    const known = withoutUnknownNames(
      { ...emptySheet, gear: options.weapons ? [] : read.gear, weapons: read.weapons },
      options.stats,
      options.locations,
    );
    leaveOut(known.ignored);
    result.gear.push(
      ...(known.sheet.gear ?? []).map((g) => gearFromInput(g, options.stats, options.onSheet)),
    );
    result.weapons.push(
      ...(known.sheet.weapons ?? []).map((g) =>
        gearFromInput(g, options.stats, options.onSheet, true),
      ),
    );
  }
  return result;
}

/**
 * The list with the incoming pieces in it: one with the name of a piece in the list (ignoring case) replaces it,
 * keeping that piece's id (so the server updates it); the rest are added at the end, the first of a name only.
 */
export function mergeByName(
  list: readonly Gear[],
  incoming: readonly Gear[],
): { list: Gear[]; added: number; replaced: number } {
  const key = (g: Gear) => g.name.trim().toLowerCase();
  const merged = [...list];
  let added = 0;
  let replaced = 0;
  const seen = new Set<string>();
  for (const piece of incoming) {
    const name = key(piece);
    if (seen.has(name)) {
      continue;
    }
    seen.add(name);
    const at = merged.findIndex((g) => key(g) === name);
    if (at >= 0) {
      merged[at] = { ...piece, id: merged[at].id };
      replaced++;
    } else {
      merged.push(piece);
      added++;
    }
  }
  return { list: merged, added, replaced };
}

/** Whether the piece's name, damage or skill has the query in it, ignoring case; every piece for an empty query. */
export function gearMatches(gear: Gear, query: string): boolean {
  const q = query.trim().toLowerCase();
  return (
    !q ||
    [gear.name, gear.damage, gear.skill].some((text) => !!text && text.toLowerCase().includes(q))
  );
}
