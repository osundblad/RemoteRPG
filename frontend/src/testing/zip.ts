import { expect } from 'vitest';
import { crc32 } from '../app/objects/zip-writer';

// A helper for the specs, outside any spec file: a spec that imports another spec's file can leave that file without
// its tests (they register in the importing file instead), so the shared helper lives here.

/** The files of a stored (uncompressed) archive, read back through its central directory. */
export function unzip(bytes: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const files = new Map<string, Uint8Array>();
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(at, true)).toBe(0x02014b50);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const offset = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    expect(view.getUint32(offset, true)).toBe(0x04034b50);
    const localName = view.getUint16(offset + 26, true);
    const data = bytes.subarray(offset + 30 + localName, offset + 30 + localName + size);
    expect(crc32(data)).toBe(view.getUint32(at + 16, true));
    files.set(name, data);
    at += 46 + nameLength;
  }
  return files;
}

/**
 * A ZIP archive of text files, deflated as the archivers of macOS and Windows write them (the app's own writer only
 * stores), with UTF-8 names: for the specs of reading uploaded archives.
 */
export async function deflatedZip(
  files: readonly { path: string; text: string }[],
): Promise<Uint8Array> {
  const utf8 = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const name = utf8.encode(file.path);
    const data = utf8.encode(file.text);
    const packed = new Uint8Array(
      await new Response(
        new ReadableStream<BufferSource>({
          start(controller) {
            controller.enqueue(data);
            controller.close();
          },
        }).pipeThrough(new CompressionStream('deflate-raw')),
      ).arrayBuffer(),
    );
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint16(8, 8, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, packed.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    entry.setUint16(6, 20, true);
    entry.setUint16(8, 0x0800, true);
    entry.setUint16(10, 8, true);
    entry.setUint32(16, crc, true);
    entry.setUint32(20, packed.length, true);
    entry.setUint32(24, data.length, true);
    entry.setUint16(28, name.length, true);
    entry.setUint32(42, offset, true);
    parts.push(new Uint8Array(local.buffer), name, packed);
    central.push(new Uint8Array(entry.buffer), name);
    offset += 30 + name.length + packed.length;
  }
  const size = central.reduce((n, p) => n + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const bytes = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of all) {
    bytes.set(p, at);
    at += p.length;
  }
  return bytes;
}

/** A weapon file's lines (one weapon each) as files of their own in a folder, e.g. "kastvapen/kastspjut.yaml". */
export function oneFileEach(folder: string, yaml: string): { path: string; text: string }[] {
  return yaml
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => ({
      path: `${folder}/${line
        .slice(0, line.indexOf(':'))
        .toLowerCase()
        .replace(/[^a-zåäö]+/g, '-')}.yaml`,
      text: line + '\n',
    }));
}
