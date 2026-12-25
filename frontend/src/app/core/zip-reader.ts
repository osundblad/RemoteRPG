/** Reads ZIP archives in the browser: files stored or deflated, the methods archives use. */

/** An archive's file unpacked to more than the reader takes. */
export class ZipTooLarge extends Error {}

/** A file in a ZIP archive, not unpacked until it is read. */
export interface ZipEntry {
  /** Its path in the archive; a folder's ends in a slash. */
  readonly name: string;
  /**
   * Its bytes. Unpacking stops with {@link ZipTooLarge} once there are more than {@code maxBytes}, counted as they
   * come: the sizes an archive gives need not be true.
   */
  read(maxBytes?: number): Promise<Uint8Array<ArrayBuffer>>;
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
      read: async (maxBytes = Infinity) => {
        const start =
          local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
        const packed = bytes.slice(start, start + size);
        if (method === 0) {
          if (packed.length > maxBytes) {
            throw new ZipTooLarge(name);
          }
          return packed;
        }
        if (method !== 8) {
          throw new Error(`${name}: an unknown compression`);
        }
        return inflate(name, packed, maxBytes);
      },
    });
    entry += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

/** The entries of a ZIP archive by name, all unpacked, as they are (e.g. pictures). */
export async function readZipBytes(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  const files = new Map<string, Uint8Array>();
  for (const entry of zipEntries(bytes)) {
    files.set(entry.name, await entry.read());
  }
  return files;
}

async function inflate(
  name: string,
  packed: Uint8Array<ArrayBuffer>,
  maxBytes: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const reader = new ReadableStream<BufferSource>({
    start(controller) {
      controller.enqueue(packed);
      controller.close();
    },
  })
    .pipeThrough(new DecompressionStream('deflate-raw'))
    .getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    length += value.length;
    if (length > maxBytes) {
      await reader.cancel();
      throw new ZipTooLarge(name);
    }
    chunks.push(value);
  }
  const all = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.length;
  }
  return all;
}
