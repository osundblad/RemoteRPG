import { gearFromInput } from './gear';
import { CampaignStat, Gear, SheetInput } from './models';
import { withoutUnknownNames } from './sheet-yaml';
import { gearFromYaml } from './gear-yaml';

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

/** The entries of a ZIP archive by name, as text: stored or deflated, the methods archives use. */
export async function readZip(bytes: Uint8Array): Promise<Map<string, string>> {
  const utf8 = new TextDecoder();
  const files = new Map<string, string>();
  for (const [name, content] of await readZipBytes(bytes)) {
    files.set(name, utf8.decode(content));
  }
  return files;
}

/** The entries of a ZIP archive by name, as they are (e.g. pictures): stored or deflated. */
export async function readZipBytes(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) {
    end--;
  }
  if (end < 0) {
    throw new Error('Not a ZIP archive');
  }
  const count = view.getUint16(end + 10, true);
  let entry = view.getUint32(end + 16, true);
  const files = new Map<string, Uint8Array>();
  const utf8 = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (view.getUint32(entry, true) !== 0x02014b50) {
      throw new Error('Bad central directory');
    }
    const method = view.getUint16(entry + 10, true);
    const size = view.getUint32(entry + 20, true);
    const nameLength = view.getUint16(entry + 28, true);
    const extraLength = view.getUint16(entry + 30, true);
    const commentLength = view.getUint16(entry + 32, true);
    const local = view.getUint32(entry + 42, true);
    const name = utf8.decode(bytes.subarray(entry + 46, entry + 46 + nameLength));
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = bytes.slice(start, start + size);
    if (method !== 0 && method !== 8) {
      throw new Error(`${name}: an unknown compression`);
    }
    const content =
      method === 0
        ? data
        : new Uint8Array(
            await new Response(
              new ReadableStream<BufferSource>({
                start(controller) {
                  controller.enqueue(data);
                  controller.close();
                },
              }).pipeThrough(new DecompressionStream('deflate-raw')),
            ).arrayBuffer(),
          );
    files.set(name, content);
    entry += 46 + nameLength + extraLength + commentLength;
  }
  return files;
}

/** Whether a file name is a YAML file's. */
function isYaml(name: string): boolean {
  return /\.ya?ml$/i.test(name);
}

/**
 * Reads the gear and weapons in files: YAML files (gear, weapons, sheet or campaign settings files) and ZIP archives of
 * them. With {@code weapons} a file of nothing but pieces by name is weapons, else gear. Stats and hit locations the
 * campaign does not have are left out ({@code ignored}); a file that cannot be read is named in {@code problems} and
 * the others still count. {@code onSheet}: the pieces are for a sheet (on, a weapon with all its durability).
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
  for (const file of files) {
    if (/\.zip$/i.test(file.name)) {
      try {
        const entries = await readZip(file.bytes);
        for (const [name, text] of entries) {
          if (isYaml(name)) {
            texts.push({ name: `${file.name}: ${name}`, text });
          }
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
  for (const { name, text, problem } of texts) {
    if (problem) {
      result.problems.push(`${name}: ${problem}`);
      continue;
    }
    const read = gearFromYaml(text, result.ignored, options.weapons ? 'weapons' : 'gear');
    if (!read.ok) {
      result.problems.push(`${name}: ${read.problems.join(', ')}`);
      continue;
    }
    const known = withoutUnknownNames(
      { ...emptySheet, gear: options.weapons ? [] : read.gear, weapons: read.weapons },
      options.stats,
      options.locations,
    );
    result.ignored.push(...known.ignored);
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
