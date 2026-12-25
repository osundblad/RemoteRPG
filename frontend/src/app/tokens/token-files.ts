import { listed } from '../core/words';
import { zipEntries, ZipTooLarge } from '../core/zip-reader';
import { PictureFile } from './token-batch';

/** The most pictures worked on at a time. */
export const MAX_PICTURES = 200;
/** The most bytes the pictures of the ZIP files added together may unpack to: 500 MB. */
const MAX_UNPACKED_BYTES = 500 * 1024 * 1024;
/** The most files of one ZIP file that are looked at, pictures or not; as many as the server takes. */
const MAX_ZIP_FILES = 2000;
/** How much of a file's name is shown, in characters. */
const SHOWN_NAME = 80;
/** How many of the files that are no pictures a message names. */
const NAMED_FILES = 10;

/** What reading the files the user added found. */
export interface FilesRead {
  readonly pictures: PictureFile[];
  /** The names of the files that are no pictures this browser can read. */
  readonly unread: string[];
  /** What else went wrong, in sentences. */
  readonly problems: string[];
  /** Whether it was all of one ZIP file, by its name; null for other files. */
  readonly onlyZip: string | null;
}

/** Decodes a picture for its size and a small copy of it; fails for what is not a picture the browser can read. */
export type OpenPicture = (blob: Blob) => Promise<Omit<PictureFile, 'name' | 'blob'>>;

const isZip = (file: File) =>
  /\.zip$/i.test(file.name) || /^application\/(x-)?zip(-compressed)?$/.test(file.type);

/** Files archivers and systems put beside the user's own: passed over without a word. */
function isHidden(path: string): boolean {
  const parts = path.split('/');
  return (
    parts.some((part) => part.startsWith('.') || part === '__MACOSX') ||
    /^(thumbs\.db|desktop\.ini)$/i.test(parts.at(-1)!)
  );
}

/**
 * The name of a file without its folders, as it is shown: a ZIP file may hold any, so without what cannot be seen or
 * turns the text round, and no longer than fits a message.
 */
function baseName(path: string): string {
  const name = [
    ...path
      .slice(path.lastIndexOf('/') + 1)
      .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu, ''),
  ];
  return name.length > SHOWN_NAME ? `${name.slice(0, SHOWN_NAME - 3).join('')}...` : name.join('');
}

/** What a picture is called: its file's name without the extension. */
function pictureName(path: string): string {
  return baseName(path.replace(/\.[^./]*$/, '')).trim() || 'token';
}

/** An SVG picture is known only by its type; every other kind the browser knows by its bytes. */
const typeOf = (name: string) => (/\.svg$/i.test(name) ? 'image/svg+xml' : '');

interface ReadOptions {
  /** The most bytes the files of the ZIP files may unpack to, all together. */
  readonly maxUnpacked?: number;
  /** Asked before each file: whether nobody waits for the pictures any more. */
  readonly stopped?: () => boolean;
}

/**
 * Reads the pictures in files and ZIP files, at most {@code room} of them, one after the other. Whether a file is a
 * picture is decided by {@code open}, whatever it is called.
 */
export async function readPictures(
  files: readonly File[],
  room: number,
  open: OpenPicture,
  { maxUnpacked = MAX_UNPACKED_BYTES, stopped = () => false }: ReadOptions = {},
): Promise<FilesRead> {
  const read: FilesRead = {
    pictures: [],
    unread: [],
    problems: [],
    onlyZip: files.length === 1 && isZip(files[0]) ? baseName(files[0].name) : null,
  };
  const unpacked = { left: maxUnpacked };
  let leftOut = 0;
  const take = async (path: string, blob: () => Promise<Blob>) => {
    if (stopped()) {
      return;
    }
    if (read.pictures.length >= room) {
      leftOut++;
      return;
    }
    try {
      const bytes = await blob();
      const opened = await open(bytes);
      read.pictures.push({ ...opened, name: pictureName(path), blob: bytes });
    } catch (e) {
      if (e instanceof ZipTooLarge) {
        throw e;
      }
      read.unread.push(baseName(path));
    }
  };
  for (const file of files) {
    if (stopped()) {
      break;
    }
    if (!isZip(file)) {
      await take(file.name, async () => file);
      continue;
    }
    try {
      let looked = 0;
      for (const entry of zipEntries(new Uint8Array(await file.arrayBuffer()))) {
        if (stopped()) {
          break;
        }
        if (entry.name.endsWith('/') || isHidden(entry.name)) {
          continue;
        }
        if (++looked > MAX_ZIP_FILES) {
          read.problems.push(
            `${baseName(file.name)} holds more than ${MAX_ZIP_FILES} files: the rest of it was left out.`,
          );
          break;
        }
        await take(
          entry.name,
          async () => new Blob([await entry.read(unpacked)], { type: typeOf(entry.name) }),
        );
      }
    } catch (e) {
      read.problems.push(
        e instanceof ZipTooLarge
          ? `At most 500 MB is unpacked at a time: the rest of ${baseName(file.name)} was left out.`
          : `${baseName(file.name)} could not be read as a ZIP file.`,
      );
    }
  }
  if (leftOut) {
    read.problems.push(
      `At most ${MAX_PICTURES} pictures at a time: ${leftOut} ${leftOut === 1 ? 'file was' : 'files were'} left out.`,
    );
  }
  return read;
}

/** The names of files, the first ten of them, and "..." for more. */
export function namesOf(files: readonly string[]): string {
  return files.length > NAMED_FILES
    ? `${files.slice(0, NAMED_FILES).join(', ')}, ...`
    : files.join(', ');
}

/** What to tell about files that were read, when something of them was left out; null when all of them are pictures. */
export function readMessage({ pictures, unread, problems, onlyZip }: FilesRead): string | null {
  const said: string[] = [];
  const count = unread.length;
  if (!pictures.length && onlyZip && !problems.length) {
    said.push(`No pictures found in ${onlyZip}.`);
  } else if (!pictures.length && count && count <= 3) {
    said.push(
      `Could not read ${listed(unread)}. Try saving ${count === 1 ? 'it' : 'them'} as PNG or JPEG.`,
    );
  } else if (count) {
    const added = pictures.length;
    said.push(
      ...(added ? [`Added ${added} ${added === 1 ? 'picture' : 'pictures'}.`] : []),
      `${count} ${count === 1 ? 'file' : 'files'} could not be read as ${count === 1 ? 'a picture' : 'pictures'}: ${namesOf(unread)}`,
    );
  }
  said.push(...problems);
  return said.length ? said.join(' ') : null;
}
