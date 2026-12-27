import { DraftContext } from '../../board/panels/sheet/sheet-draft';
import { creatureText, formParts } from '../../core/creature-form';
import { libraryName } from '../../core/creatures';
import { safeFileName } from '../../core/download';
import { isYamlName, isZipName } from '../../core/file-names';
import { GearFileData, MAX_YAML_TEXT } from '../../core/gear-files';
import { leftOut } from '../../core/left-out';
import { cutName } from '../../core/plain-values';
import { readZipBytes, roomFor } from '../../core/zip-reader';
import { CampaignSkill, Creature } from '../../core/models';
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
 * A creature read from a sheet file: its library name (the file's name without a number, else the file's), its form
 * (the file without its name, look and description, which may roll), its description and look (missing: as a new
 * creature has it), and the picture the file names, when the archive it is in has it.
 */
export interface CreatureFile {
  name: string;
  form: string;
  description: string | null;
  size: number | null;
  color: string | null;
  picture: CreaturePicture | null;
  /**
   * The table project's form a creature file of before rolled instead ({@code form: "orch normal.yaml"}), whose text
   * the creature gets when the campaign's table projects have it.
   */
  formFile: string | null;
}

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

/** The kind of picture a file name is, by its ending; null when it is none the campaign takes. */
function pictureType(name: string): string | null {
  const ending = /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase() ?? '';
  return Object.hasOwn(PICTURE_TYPES, ending) ? PICTURE_TYPES[ending] : null;
}

/**
 * Reads creatures from files: sheet files and creatures' forms (YAML), and ZIP archives of them with the pictures they
 * name beside them (as Download library writes). A file's {@code type} does not matter: PCs' files make creatures
 * too. A picture that cannot be used is named in {@code ignored}, after the creature's name; a file that cannot be
 * read is named in {@code problems}, and the others still count.
 */
export async function readCreatureFiles(
  files: readonly GearFileData[],
): Promise<CreatureFilesRead> {
  const result: CreatureFilesRead = { creatures: [], ignored: leftOut(), problems: [] };
  const utf8 = new TextDecoder();
  const room = roomFor(files.filter((f) => isZipName(f.name)).map((f) => f.bytes));
  for (const file of files) {
    if (isZipName(file.name)) {
      let entries: Map<string, Uint8Array>;
      try {
        entries = await readZipBytes(
          file.bytes,
          (name) => isYamlName(name) || pictureType(name) !== null,
          room,
        );
      } catch (e) {
        result.problems.push(
          `${cutName(file.name)}: ${e instanceof Error ? e.message : 'not a ZIP archive'}`,
        );
        continue;
      }
      for (const [path, bytes] of entries) {
        if (isYamlName(path)) {
          readOne(
            `${cutName(file.name)}: ${cutName(path)}`,
            stem(path),
            utf8.decode(bytes),
            result,
            (picture) => pictureIn(entries, path, picture),
          );
        }
      }
    } else if (isYamlName(file.name)) {
      readOne(
        cutName(file.name),
        stem(file.name),
        utf8.decode(file.bytes),
        result,
        () => undefined,
      );
    } else {
      result.problems.push(
        `${cutName(file.name)}: not a sheet file (YAML) or a ZIP archive of them`,
      );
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
  if (text.length > MAX_YAML_TEXT) {
    result.problems.push(`${label}: too long for a creature`);
    return;
  }
  const parts = formParts(text);
  if (parts.problem) {
    result.problems.push(`${label}: ${parts.problem}`);
    return;
  }
  const name = cutName(libraryName(parts.name ?? fallbackName));
  let picture: CreaturePicture | null = null;
  if (parts.look.picture) {
    const found = findPicture(parts.look.picture);
    if (found) {
      picture = found;
    } else {
      result.ignored.push(
        `${name}: picture ${cutName(parts.look.picture)} (${found === null ? 'not a PNG, JPEG, GIF or WebP' : 'not beside it'})`,
      );
    }
  }
  result.ignored.push(...parts.ignored.map((left) => `${name}: ${left}`));
  result.creatures.push({
    name,
    form: parts.form,
    description: parts.description,
    size: parts.look.size ?? null,
    color: parts.look.color ?? null,
    picture,
    formFile: parts.formFile,
  });
}

/**
 * The creature as a sheet file: its name (unless its form rolls one), size, color, description, the name of its
 * picture in a ZIP archive ({@code picture}, when it goes with it), and its form.
 */
export function creatureYaml(creature: Creature, picture?: string): string {
  return creatureText(creature, picture);
}

/**
 * A ZIP archive of the creatures' sheet files, with the pictures {@code pictures} gives (by image id) beside them,
 * as Upload creatures reads it again. Two creatures whose names give the same file name get a number after it.
 */
export function creatureArchive(
  creatures: readonly Creature[],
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
      data: encoder.encode(creatureYaml(creature, pictureName)),
    });
    if (picture && pictureName) {
      files.push({ path: pictureName, data: picture.bytes });
    }
  }
  return zip(files);
}
