import { DraftContext, sheetOfInput } from '../../board/panels/sheet/sheet-draft';
import { creatureSheet, libraryName } from '../../core/creatures';
import { safeFileName } from '../../core/download';
import { GearFileData, readZipBytes } from '../../core/gear-files';
import { CampaignSkill, Creature, SheetInput } from '../../core/models';
import { sheetFromYaml, sheetToYaml } from '../../core/sheet-yaml';
import { zip, ZipFile } from '../../objects/zip-writer';

/** The kinds of picture a creature's file may name, by the ending of the file name. */
const PICTURE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
};

/** A picture beside a sheet file in a ZIP archive: its file name, bytes and kind. */
export interface CreaturePicture {
  name: string;
  bytes: Uint8Array;
  type: string;
}

/**
 * A creature read from a sheet file: its library name (the file's name without a number, else the file's), sheet and
 * look (missing: as a new creature has it), and the picture the file names, when the archive it is in has it.
 */
export interface CreatureFile {
  name: string;
  sheet: SheetInput;
  size: number | null;
  color: string | null;
  picture: CreaturePicture | null;
  /** The name of the form the creature rolls (its file's {@code form}), found in the campaign's table projects. */
  form: string | null;
}

/** A creature file's {@code form}: the name of the form it rolls, on a line of its own, maybe in quotes. */
const FORM_LINE = /^form:[ \t]*(.*?)[ \t]*$/m;

/** What {@link readCreatureFiles} found: the creatures, what of them was left out, and the files that could not be read. */
export interface CreatureFilesRead {
  creatures: CreatureFile[];
  ignored: string[];
  problems: string[];
}

/** What the campaign's sheet files are written against: its stats, skills, hit points and attributes. */
export type CreatureContext = DraftContext & { skills: readonly CampaignSkill[] };

/** The name of a file without its folders. */
function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/** The name of a file without its folders and ending, e.g. "Orc" of "monsters/Orc.yaml". */
function stem(path: string): string {
  return baseName(path).replace(/\.[^.]+$/, '');
}

function isYaml(name: string): boolean {
  return /\.ya?ml$/i.test(name);
}

/** The kind of picture a file name is, by its ending; null when it is none the campaign takes. */
function pictureType(name: string): string | null {
  return PICTURE_TYPES[/\.([^.]+)$/.exec(name)?.[1]?.toLowerCase() ?? ''] ?? null;
}

/**
 * Reads creatures from files: sheet files (YAML), and ZIP archives of them with the pictures they name beside them
 * (as Download library writes). A file's {@code type} does not matter: PCs' files make creatures too. What a file
 * gives that cannot be used is named in {@code ignored}, after the creature's name; a file that cannot be read is
 * named in {@code problems}, and the others still count.
 */
export async function readCreatureFiles(
  files: readonly GearFileData[],
): Promise<CreatureFilesRead> {
  const result: CreatureFilesRead = { creatures: [], ignored: [], problems: [] };
  const utf8 = new TextDecoder();
  for (const file of files) {
    if (/\.zip$/i.test(file.name)) {
      let entries: Map<string, Uint8Array>;
      try {
        entries = await readZipBytes(file.bytes);
      } catch (e) {
        result.problems.push(
          `${file.name}: ${e instanceof Error ? e.message : 'not a ZIP archive'}`,
        );
        continue;
      }
      for (const [path, bytes] of entries) {
        if (isYaml(path)) {
          readOne(`${file.name}: ${path}`, stem(path), utf8.decode(bytes), result, (picture) =>
            pictureIn(entries, path, picture),
          );
        }
      }
    } else if (isYaml(file.name)) {
      readOne(file.name, stem(file.name), utf8.decode(file.bytes), result, () => undefined);
    } else {
      result.problems.push(`${file.name}: not a sheet file (YAML) or a ZIP archive of them`);
    }
  }
  return result;
}

/**
 * The picture {@code picture} names beside the sheet file at {@code path}: in the same folder of the archive, else
 * anywhere in it by that name (ignoring case); undefined when it has none, null when it is no picture.
 */
function pictureIn(
  entries: ReadonlyMap<string, Uint8Array>,
  path: string,
  picture: string,
): CreaturePicture | null | undefined {
  const type = pictureType(picture);
  if (!type) {
    return null;
  }
  const folder = path.slice(0, path.lastIndexOf('/') + 1);
  const wanted = baseName(picture).toLowerCase();
  const found =
    entries.get(folder + picture) ??
    [...entries].find(([name]) => baseName(name).toLowerCase() === wanted)?.[1];
  return found ? { name: baseName(picture), bytes: found, type } : undefined;
}

/** Reads one sheet file into {@code result}; {@code findPicture} finds the picture it names. */
function readOne(
  label: string,
  fallbackName: string,
  text: string,
  result: CreatureFilesRead,
  findPicture: (picture: string) => CreaturePicture | null | undefined,
): void {
  const read = sheetFromYaml(text);
  if (!read.ok) {
    result.problems.push(`${label}: ${read.problems.join(', ')}`);
    return;
  }
  const formText = FORM_LINE.exec(text)?.[1] ?? '';
  const form = formText.replace(/^(["'])(.*)\1$/, '$2').trim() || null;
  const name = libraryName(read.name ?? fallbackName);
  let picture: CreaturePicture | null = null;
  if (read.look.picture) {
    const found = findPicture(read.look.picture);
    if (found) {
      picture = found;
    } else {
      result.ignored.push(
        `${name}: picture ${read.look.picture} (${found === null ? 'not a PNG, JPEG, GIF or WebP' : 'not beside it'})`,
      );
    }
  }
  result.ignored.push(
    ...read.ignored.filter((left) => left !== 'form').map((left) => `${name}: ${left}`),
  );
  result.creatures.push({
    name,
    sheet: creatureSheet(read.sheet),
    size: read.look.size ?? null,
    color: read.look.color ?? null,
    picture,
    form,
  });
}

/**
 * The creature as a sheet file of the campaign, with its size and color, the name of its picture in a ZIP archive
 * ({@code picture}, when it goes with it), and the name of the form it rolls ({@code form}, found again by name in
 * the table projects of the campaign it is uploaded to).
 */
export function creatureYaml(
  creature: Creature,
  context: CreatureContext,
  picture?: string,
): string {
  const form = creature.form ? `form: ${JSON.stringify(creature.form.name)}\n` : '';
  return (
    sheetToYaml(
      'NPC',
      creature.name,
      sheetOfInput(creature.sheet, 'creature', context),
      context.stats,
      context.skills,
      context.hitPoints,
      context.fields,
      { size: creature.size, color: creature.color, ...(picture ? { picture } : {}) },
    ) + form
  );
}

/**
 * A ZIP archive of the creatures' sheet files, with the pictures {@code pictures} gives (by image id) beside them,
 * as Upload creatures reads it again. Two creatures whose names give the same file name get a number after it.
 */
export function creatureArchive(
  creatures: readonly Creature[],
  context: CreatureContext,
  pictures: ReadonlyMap<string, { bytes: Uint8Array; type: string }>,
): Uint8Array {
  const encoder = new TextEncoder();
  const files: ZipFile[] = [];
  const taken = new Set<string>();
  for (const creature of creatures) {
    const base = safeFileName(creature.name, 'creature');
    let name = base;
    for (let n = 2; taken.has(name.toLowerCase()); n++) {
      name = `${base} (${n})`;
    }
    taken.add(name.toLowerCase());
    const picture = creature.imageId ? pictures.get(creature.imageId) : undefined;
    const ending = picture
      ? Object.entries(PICTURE_TYPES).find(([, type]) => type === picture.type)?.[0]
      : undefined;
    const pictureName = picture && ending ? `${name}.${ending}` : undefined;
    files.push({
      path: `${name}.yaml`,
      data: encoder.encode(creatureYaml(creature, context, pictureName)),
    });
    if (picture && pictureName) {
      files.push({ path: pictureName, data: picture.bytes });
    }
  }
  return zip(files);
}
