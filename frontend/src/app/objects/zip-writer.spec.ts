import { describe, expect, it } from 'vitest';
import { unzip } from '../../testing/zip';
import { crc32, zip } from './zip-writer';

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
