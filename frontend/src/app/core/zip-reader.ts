import { fileSize } from '../ui/file-size';
import { isYamlName } from './file-names';

/**
 * Reads ZIP archives in the browser: files stored or deflated, the methods archives use. What a small archive can make
 * of itself is limited here for all who read them: they make a {@link roomFor} what is read together, take the files
 * with {@link filesIn} and unpack each within the room.
 */

/** An archive's file unpacked to more than the reader takes. */
export class ZipTooLarge extends Error {}

/** How many bytes may still be unpacked; reading takes from it, also packed ones that come to nothing. */
export interface UnpackRoom {
  left: number;
}

/** How many packed bytes are unpacked at a time, and the most that one can become. */
const PIECE = 4096;
const MOST_FROM_A_BYTE = 1032;
/** How many times the room there is a file may be packed to: what unpacks at all is hardly larger packed. */
const MOST_PACKED = 2;

/** A file in a ZIP archive, not unpacked until it is read. */
export interface ZipEntry {
  /** Its path in the archive; a folder's ends in a slash. */
  readonly name: string;
  /** How many bytes the archive says it unpacks to, which need not be true. */
  readonly size: number;
  /**
   * Its bytes. Unpacking stops with {@link ZipTooLarge} once there is no {@code room} for more, counted as they come:
   * the sizes an archive gives need not be true. Files may share one room, as a broken one takes of it too.
   */
  read(room?: UnpackRoom): Promise<Uint8Array<ArrayBuffer>>;
}

/** The files of a ZIP archive, in its order; an error when it is not one. */
export function zipEntries(bytes: Uint8Array): ZipEntry[] {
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
  const entries: ZipEntry[] = [];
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
    entries.push({
      name,
      size: view.getUint32(entry + 24, true),
      read: async (room = { left: Infinity }) => {
        if (method !== 0 && method !== 8) {
          throw new Error(`${name}: an unknown compression`);
        }
        const start =
          local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
        const packed = bytes.subarray(start, start + size);
        if (method === 0) {
          take(room, packed.length, name);
          return packed.slice();
        }
        return inflate(name, packed, room);
      },
    });
    entry += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

/** The most files read of the archives read together; as many as the server takes. */
export const MOST_FILES = 2000;
/** The most bytes the files of the archives read together may unpack to. */
const MOST_UNPACKED = 510 * 1024 * 1024;
/** The same for their YAML files, which take longer to read than to unpack: 200 creatures' longest forms, and more. */
const MOST_TEXT = 20 * 1024 * 1024;

/** What the archives read together may still hold and unpack to, and could at first. */
export interface ZipRoom {
  /** How many files more are read. */
  readonly files: { left: number };
  readonly most: number;
  readonly mostText: number;
  readonly texts: UnpackRoom;
  readonly others: UnpackRoom;
  /** Whether several archives share it. */
  readonly shared: boolean;
}

/**
 * The room for these archives together: for pictures never less than the archives' own size, so that those the app
 * writes, whose files are not packed, can be read.
 */
export function roomFor(
  archives: readonly Uint8Array[],
  { most = MOST_UNPACKED, mostText = MOST_TEXT } = {},
): ZipRoom {
  const size = archives.reduce((sum, bytes) => sum + bytes.length, 0);
  const others = Math.max(most, size);
  return {
    files: { left: MOST_FILES },
    most: others,
    mostText,
    texts: { left: mostText },
    others: { left: others },
    shared: archives.length > 1,
  };
}

/** Whether a file is the user's own, not one archivers and systems put beside those: passed over without a word. */
const isOwn = (path: string) =>
  !path.split('/').some((part) => /^\.[^.]/.test(part)) &&
  !/(^|\/)(thumbs\.db|desktop\.ini)$/i.test(path);

/**
 * The files of an archive's {@code entries} that are {@code wanted} by their names (the user's own, when not said),
 * without folders and what macOS puts beside each file ({@code __MACOSX}), as many as there is {@code room} for;
 * {@code more} when it holds more of them.
 */
export function filesIn<T extends { readonly name: string }>(
  entries: readonly T[],
  room: ZipRoom,
  wanted: (name: string) => boolean = isOwn,
): { files: T[]; more: boolean } {
  const found = entries.filter(
    ({ name }) => !name.endsWith('/') && !/(^|\/)__MACOSX\//.test(name) && wanted(name),
  );
  const files = found.slice(0, room.files.left);
  room.files.left -= files.length;
  return { files, more: files.length < found.length };
}

/**
 * The files of a ZIP archive by name, unpacked, as they are (e.g. pictures): those {@code wanted} by their names,
 * as {@link filesIn} takes them. Refused with {@link ZipTooLarge}, whose
 * message says why, when they are too many or the {@code room}, which archives read together share, is too small.
 */
export async function readZipBytes(
  bytes: Uint8Array,
  wanted: (name: string) => boolean = () => true,
  room = roomFor([bytes]),
): Promise<Map<string, Uint8Array>> {
  const together = room.shared ? ', all ZIP files together' : '';
  const { files: entries, more } = filesIn(zipEntries(bytes), room, wanted);
  if (more) {
    room.files.left += entries.length; // none of them is read, so those of the next archive may be
    throw new ZipTooLarge(`more than ${MOST_FILES} files to read${together}`);
  }
  const files = new Map<string, Uint8Array>();
  for (const entry of entries) {
    const isText = isYamlName(entry.name);
    try {
      files.set(entry.name, await entry.read(isText ? room.texts : room.others));
    } catch (e) {
      if (e instanceof ZipTooLarge) {
        const what = isText
          ? `${fileSize(room.mostText)} of YAML`
          : `${fileSize(room.most)} of pictures`;
        throw new ZipTooLarge(`more than ${what} to unpack${together}`);
      }
      throw e;
    }
  }
  return files;
}

function take(room: UnpackRoom, bytes: number, name: string): void {
  room.left -= bytes;
  if (room.left < 0) {
    throw new ZipTooLarge(name);
  }
}

async function inflate(
  name: string,
  packed: Uint8Array,
  room: UnpackRoom,
): Promise<Uint8Array<ArrayBuffer>> {
  // Blocks that unpack to nothing take as long to read as others, and would never fill the room.
  if (packed.length > MOST_PACKED * room.left + PIECE) {
    room.left -= packed.length;
    throw new ZipTooLarge(name);
  }
  let read = 0;
  // Piece by piece, so that no more than a piece becomes is unpacked before it is counted.
  const reader = new ReadableStream<BufferSource>({
    pull(controller) {
      if (read >= packed.length) {
        controller.close();
        return;
      }
      controller.enqueue(packed.slice(read, read + PIECE));
      read += PIECE;
    },
  })
    .pipeThrough(new DecompressionStream('deflate-raw'))
    .getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    let next: ReadableStreamReadResult<Uint8Array>;
    try {
      next = await reader.read();
    } catch (e) {
      // What the last piece became was thrown away with the error, uncounted.
      room.left -= Math.max(PIECE * MOST_FROM_A_BYTE, read - length);
      throw e;
    }
    if (next.done) {
      break;
    }
    length += next.value.length;
    try {
      take(room, next.value.length, name);
    } catch (e) {
      await reader.cancel();
      throw e;
    }
    chunks.push(next.value);
  }
  room.left -= Math.max(0, packed.length - length);
  const all = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.length;
  }
  return all;
}
