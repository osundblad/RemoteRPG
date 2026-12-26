import { fileSize } from '../ui/file-size';
import { isYamlName } from './file-names';

/** Reads ZIP archives in the browser: files stored or deflated, the methods archives use. */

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

/** The most files an archive read whole may hold. */
const MOST_FILES = 2000;
/** The most bytes the files of an archive read whole may unpack to together. */
const MOST_UNPACKED = 510 * 1024 * 1024;
/** The same for its YAML files, which take longer to read than to unpack: 200 creatures' longest forms, and more. */
const MOST_TEXT = 20 * 1024 * 1024;

interface ReadWhole {
  /** The files to unpack, by name; the others are passed over. */
  readonly only?: (name: string) => boolean;
  /** The most bytes of the files that are not YAML; never less than the archive is, for files that are not packed. */
  readonly most?: number;
  /** The most bytes of the YAML files. */
  readonly mostText?: number;
}

/**
 * The entries of a ZIP archive by name, unpacked, as they are (e.g. pictures). One that holds or unpacks to too much
 * is refused with {@link ZipTooLarge}, whose message says what of it is too large.
 */
export async function readZipBytes(
  bytes: Uint8Array,
  { only = () => true, most = MOST_UNPACKED, mostText = MOST_TEXT }: ReadWhole = {},
): Promise<Map<string, Uint8Array>> {
  const entries = zipEntries(bytes);
  if (entries.length > MOST_FILES) {
    throw new ZipTooLarge(`it holds more than ${MOST_FILES} files`);
  }
  const mostOthers = Math.max(most, bytes.length);
  const texts: UnpackRoom = { left: mostText };
  const others: UnpackRoom = { left: mostOthers };
  const files = new Map<string, Uint8Array>();
  for (const entry of entries.filter((e) => only(e.name))) {
    const isText = isYamlName(entry.name);
    try {
      files.set(entry.name, await entry.read(isText ? texts : others));
    } catch (e) {
      if (e instanceof ZipTooLarge) {
        throw new ZipTooLarge(
          isText
            ? `the YAML files in it are larger than ${fileSize(mostText)} together`
            : `the files in it are larger than ${fileSize(mostOthers)} together`,
        );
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
