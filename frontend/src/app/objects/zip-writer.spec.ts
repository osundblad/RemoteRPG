import { describe, expect, it } from 'vitest';
import { crc32, zip } from './zip-writer';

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

describe('zip', () => {
  it('computes the standard CRC-32', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it('stores each file under its UTF-8 name, readable through the central directory', () => {
    const archive = zip([
      { path: 'objects.json', data: new TextEncoder().encode('{"a":1}') },
      { path: 'images/Ek träd.png', data: new Uint8Array([0x89, 0x50, 0x4e, 0x47]) },
    ]);

    const files = unzip(archive);

    expect([...files.keys()]).toEqual(['objects.json', 'images/Ek träd.png']);
    expect(new TextDecoder().decode(files.get('objects.json'))).toBe('{"a":1}');
    expect([...files.get('images/Ek träd.png')!]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });

  it('makes an empty archive of just its end record', () => {
    expect(zip([])).toHaveLength(22);
  });
});
