import { fileSize } from '../ui/file-size';
import { ZipEntry, zipEntries, ZipTooLarge } from '../core/zip-reader';
import { Described, LABEL_FILE, readLabelFile } from './label-file';

/** What the upload button takes: pictures, ZIP files of them, and the label file of one that was unpacked. */
export const UPLOAD_ACCEPT =
  'image/png,image/jpeg,image/gif,image/webp,.zip,application/zip,.json,application/json';

/** The largest ZIP file read: more than any the server makes (500 MB of pictures). */
const MAX_ZIP_BYTES = 510 * 1024 * 1024;
/** The largest picture the library takes (the server's limit). */
const MAX_PICTURE_BYTES = 20 * 1024 * 1024;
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
  constructor() {
    super(`Library images may be up to ${fileSize(MAX_PICTURE_BYTES)}.`);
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
      this.entries = file.arrayBuffer().then((bytes) => zipEntries(new Uint8Array(bytes)));
    }
    return this.entries;
  }

  close(): void {
    this.file = null;
    this.entries = null;
  }
}

/** Reads what the files chosen hold: the pictures, those of ZIP files too, with the names and labels they came with. */
export async function readUploadFiles(files: readonly File[]): Promise<UploadFiles> {
  const zips = new OpenZips();
  const pictures: UploadPicture[] = [];
  const problems: string[] = [];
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
        const held = await readZip(file, zips);
        pictures.push(...held.pictures);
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
          file.size > MAX_PICTURE_BYTES
            ? Promise.reject(new PictureTooLarge())
            : Promise.resolve(file),
      });
    }
  }
  zips.close();
  return { pictures, others, problems };
}

async function readZip(
  file: File,
  zips: OpenZips,
): Promise<{ pictures: UploadPicture[]; others: number }> {
  if (file.size > MAX_ZIP_BYTES) {
    throw new ZipTooLarge(`${file.name} is larger than ${fileSize(MAX_ZIP_BYTES)}.`);
  }
  const all = await zips.of(file);
  const entries = all.filter((e) => !e.name.endsWith('/') && !isHidden(e.name));
  if (entries.length > MAX_ZIP_FILES) {
    throw new ZipTooLarge(`${file.name} holds more than ${MAX_ZIP_FILES} files.`);
  }
  // In a ZIP file made again from an unpacked one, the pictures and their label file are in a folder.
  const labels = new Map<string, Map<string, Described>>();
  const labelFiles = entries.filter((e) => baseName(e.name) === LABEL_FILE);
  const room = { left: MAX_LABEL_FILE_BYTES };
  for (const entry of labelFiles) {
    const bytes = await entry.read(room).catch(() => new Uint8Array());
    const said = readLabelFile(new TextDecoder().decode(bytes));
    if (said) {
      labels.set(folderOf(entry.name), said);
    }
  }
  const found = entries.filter((e) => typeOf(e.name));
  const places = new Map(all.map((e, at) => [e, at]));
  return {
    others: entries.length - labelFiles.length - found.length,
    pictures: found.map((picture) => {
      const path = picture.name;
      // By its place: a ZIP file can hold two files of one name.
      const at = places.get(picture)!;
      const described = labels.get(folderOf(path))?.get(baseName(path));
      return {
        title: described?.name ?? baseName(path),
        name: described?.name ?? null,
        labels: described?.labels ?? [],
        open: async () => {
          const bytes = await (
            await zips.of(file)
          )[at]
            .read({ left: MAX_PICTURE_BYTES })
            .catch((e: unknown) => {
              throw e instanceof ZipTooLarge ? new PictureTooLarge() : e;
            });
          return new File([bytes], baseName(path), { type: typeOf(path) });
        },
      };
    }),
  };
}
