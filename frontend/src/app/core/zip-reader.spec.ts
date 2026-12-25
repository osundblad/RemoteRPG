import { describe, expect, it } from 'vitest';
import { deflatedZip } from '../../testing/zip';
import { zip } from '../objects/zip-writer';
import { readZipBytes, zipEntries, ZipTooLarge } from './zip-reader';

const utf8 = new TextEncoder();
const text = new TextDecoder();

describe('zipEntries', () => {
  it('lists the files in order and unpacks each when it is read, stored or deflated', async () => {
    const stored = zipEntries(zip([{ path: 'a/orc.png', data: utf8.encode('orc') }]));
    const deflated = zipEntries(
      await deflatedZip([
        { path: 'b.txt', text: 'b'.repeat(5000) },
        { path: 'c.txt', text: 'c' },
      ]),
    );

    expect(stored.map((e) => e.name)).toEqual(['a/orc.png']);
    expect(text.decode(await stored[0].read())).toBe('orc');
    expect(deflated.map((e) => e.name)).toEqual(['b.txt', 'c.txt']);
    expect((await deflated[0].read()).length).toBe(5000);
  });

  it('stops at the most bytes it may unpack, whatever size the archive gives', async () => {
    const lying = await deflatedZip([{ path: 'bomb.png', text: '0'.repeat(1_000_000) }]);
    // The size after unpacking, in the central directory: says 1 byte.
    const view = new DataView(lying.buffer, lying.byteOffset);
    const directory = view.getUint32(lying.length - 6, true);
    view.setUint32(directory + 24, 1, true);
    const [bomb] = zipEntries(lying);

    await expect(bomb.read(999_999)).rejects.toBeInstanceOf(ZipTooLarge);
    expect((await bomb.read(1_000_000)).length).toBe(1_000_000);

    const [stored] = zipEntries(zip([{ path: 'x', data: new Uint8Array(10) }]));
    await expect(stored.read(9)).rejects.toBeInstanceOf(ZipTooLarge);
    expect((await stored.read(10)).length).toBe(10);
  });

  it('fails only for the file whose compression it does not know', async () => {
    const bytes = zip([
      { path: 'odd', data: utf8.encode('odd') },
      { path: 'fine', data: utf8.encode('fine') },
    ]);
    const view = new DataView(bytes.buffer);
    view.setUint16(view.getUint32(bytes.length - 6, true) + 10, 12, true); // bzip2
    const [odd, fine] = zipEntries(bytes);

    await expect(odd.read()).rejects.toThrow('odd: an unknown compression');
    expect(text.decode(await fine.read())).toBe('fine');
    await expect(readZipBytes(bytes)).rejects.toThrow('an unknown compression');
  });

  it('refuses what is not an archive', () => {
    expect(() => zipEntries(utf8.encode('not a zip'))).toThrow('Not a ZIP archive');
  });
});
