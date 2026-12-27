import { pictureTooLarge } from '../core/limits';
import { fileSize } from '../ui/file-size';
import { ZipEntry, zipEntries, ZipTooLarge } from '../core/zip-reader';
import { Described, LABEL_FILE, readLabelFile } from './label-file';

/** What the upload button takes: pictures, ZIP files of them, and the label file of one that was unpacked. */
export const UPLOAD_ACCEPT =
  'image/png,image/jpeg,image/gif,image/webp,.zip,application/zip,.json,application/json';

/** The largest ZIP file read, and the most its pictures may unpack to: more than any the server makes (500 MB). */
const MAX_ZIP_BYTES = 510 * 1024 * 1024;
const MAX_LABEL_FILE_BYTES = 5 * 1024 * 1024;
/** The most files of a ZIP file that are looked at, as on the server. */
const MAX_ZIP_FILES = 2000;

const TYPES = new Map([
  ['png', 'image/png'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['gif', 'image/gif'],
  ['webp', 'image/webp'],
]);

/** A picture larger than the library takes: not sent, as the server would refuse it only once it had it all. */
export class PictureTooLarge extends Error {
  constructor(maxBytes: number) {
    super(`${pictureTooLarge(maxBytes)}.`);
  }
}

/** A picture to upload, not read from its ZIP file until its turn comes. */
export interface UploadPicture {
  /** What it is called in messages. */
  readonly title: string;
  /** Its name in the library it comes from; null to name it after its file. */
  readonly name: string | null;
  /** The names of the labels it came with. */
  readonly labels: readonly string[];
  /** Its file; {@link PictureTooLarge} when it is larger than the library takes. */
  open(): Promise<File>;
}

/** What the files chosen hold. */
export interface UploadFiles {
  readonly pictures: readonly UploadPicture[];
  /** How many of them are in ZIP files, and how many bytes those are unpacked: what whoever chose the files may not know. */
  readonly zipped: { readonly pictures: number; readonly bytes: number };
  /** How many files in the ZIP files are no pictures. */
  readonly others: number;
  /** The files that could not be read, in sentences. */
  readonly problems: readonly string[];
}

const isZip = (file: File) =>
  /\.zip$/i.test(file.name) || /^application\/(x-)?zip(-compressed)?$/.test(file.type);
const isJson = (file: File) => /\.json$/i.test(file.name) || file.type === 'application/json';

const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1);
const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);
const typeOf = (path: string) => TYPES.get(/\.([a-z]+)$/i.exec(path)?.[1].toLowerCase() ?? '');

/** Files archivers and systems put beside the user's own: passed over without a word. */
const isHidden = (path: string) =>
  path.split('/').some((part) => part.startsWith('.') || part === '__MACOSX') ||
  /(^|\/)(thumbs\.db|desktop\.ini)$/i.test(path);

/**
 * The ZIP files being uploaded, one of them in memory at a time: each may be hundreds of megabytes. One is read once to
 * see what it holds, and again when its pictures' turn comes.
 */
class OpenZips {
  private file: File | null = null;
  private entries: Promise<ZipEntry[]> | null = null;

  of(file: File): Promise<ZipEntry[]> {
    if (this.file !== file || !this.entries) {
      this.file = file;
      const entries = file.arrayBuffer().then((bytes) => zipEntries(new Uint8Array(bytes)));
      this.entries = entries;
      // One that could not be read is read anew the next time, as when its picture is tried again.
      entries.catch(() => {
        if (this.entries === entries) {
          this.close();
        }
      });
    }
    return this.entries;
  }

  close(): void {
    this.file = null;
    this.entries = null;
  }
}

/**
 * Reads what the files chosen hold: the pictures, those of ZIP files too, with the names and labels they came with. One
 * of more than {@code maxPicture} bytes, the most the library takes, is refused when its turn comes.
 */
export async function readUploadFiles(
  files: readonly File[],
  maxPicture: number,
): Promise<UploadFiles> {
  const zips = new OpenZips();
  const pictures: UploadPicture[] = [];
  const problems: string[] = [];
  const zipped = { pictures: 0, bytes: 0 };
  let others = 0;
  /** What the label files chosen beside loose pictures say: those of ZIP files unpacked before. */
  const loose = new Map<string, Described>();
  for (const file of files.filter((f) => !isZip(f) && isJson(f))) {
    const said =
      file.size > MAX_LABEL_FILE_BYTES ? null : readLabelFile(await file.text().catch(() => ''));
    if (!said) {
      problems.push(`${file.name} is no list of library labels.`);
    }
    said?.forEach((described, name) => loose.has(name) || loose.set(name, described));
  }
  for (const file of files) {
    if (isZip(file)) {
      try {
        const held = await readZip(file, zips, maxPicture);
        pictures.push(...held.pictures);
        zipped.pictures += held.pictures.length;
        zipped.bytes += held.bytes;
        others += held.others;
      } catch (e) {
        problems.push(
          e instanceof ZipTooLarge ? e.message : `${file.name} could not be read as a ZIP file.`,
        );
      }
    } else if (!isJson(file)) {
      const described = loose.get(file.name);
      pictures.push({
        title: described?.name ?? file.name,
        name: described?.name ?? null,
        labels: described?.labels ?? [],
        open: () =>
          file.size > maxPicture
            ? Promise.reject(new PictureTooLarge(maxPicture))
            : Promise.resolve(file),
      });
    }
  }
  zips.close();
  return { pictures, zipped, others, problems };
}

async function readZip(
  file: File,
  zips: OpenZips,
  maxPicture: number,
): Promise<{ pictures: UploadPicture[]; bytes: number; others: number }> {
  if (file.size > MAX_ZIP_BYTES) {
    throw new ZipTooLarge(`${file.name} is larger than ${fileSize(MAX_ZIP_BYTES)}.`);
  }
  // Each with its place: a ZIP file can hold two files of one name.
  const entries = (await zips.of(file))
    .map((entry, at) => ({ entry, at, name: entry.name }))
    .filter((e) => !e.name.endsWith('/') && !isHidden(e.name));
  if (entries.length > MAX_ZIP_FILES) {
    throw new ZipTooLarge(`${file.name} holds more than ${MAX_ZIP_FILES} files.`);
  }
  // In a ZIP file made again from an unpacked one, the pictures and their label file are in a folder.
  const labels = new Map<string, Map<string, Described>>();
  const labelFiles = entries.filter((e) => baseName(e.name) === LABEL_FILE);
  const room = { left: MAX_LABEL_FILE_BYTES };
  for (const { entry } of labelFiles) {
    if (room.left <= 0) {
      break;
    }
    const bytes = await entry.read(room).catch(() => new Uint8Array());
    const said = readLabelFile(new TextDecoder().decode(bytes));
    if (said) {
      labels.set(folderOf(entry.name), said);
    }
  }
  const found = entries.filter((e) => typeOf(e.name));
  // The sizes the ZIP file gives: a picture is not unpacked past its own. One too large for the library never is.
  const bytes = found
    .map((e) => e.entry.size)
    .filter((size) => size <= maxPicture)
    .reduce((sum, size) => sum + size, 0);
  if (bytes > MAX_ZIP_BYTES) {
    throw new ZipTooLarge(
      `The pictures in ${file.name} are larger than ${fileSize(MAX_ZIP_BYTES)} together.`,
    );
  }
  return {
    others: entries.length - labelFiles.length - found.length,
    bytes,
    pictures: found.map(({ entry, at, name }) =>
      zippedPicture(
        zips,
        file,
        at,
        name,
        entry.size,
        maxPicture,
        labels.get(folderOf(name))?.get(baseName(name)),
      ),
    ),
  };
}

/**
 * A picture in a ZIP file, by its place there. Made in a function of its own, given nothing that holds the ZIP file's
 * bytes: what `open` can reach stays in memory for as long as the picture waits for its turn.
 */
function zippedPicture(
  zips: OpenZips,
  file: File,
  at: number,
  path: string,
  size: number,
  maxPicture: number,
  described: Described | undefined,
): UploadPicture {
  return {
    title: described?.name ?? baseName(path),
    name: described?.name ?? null,
    labels: described?.labels ?? [],
    open: async () => {
      if (size > maxPicture) {
        throw new PictureTooLarge(maxPicture);
      }
      const bytes = await (await zips.of(file))[at].read({ left: size });
      return new File([bytes], baseName(path), { type: typeOf(path) });
    },
  };
}
