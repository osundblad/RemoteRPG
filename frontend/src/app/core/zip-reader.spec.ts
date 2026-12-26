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
    expect(bomb.size).toBe(1);

    await expect(bomb.read({ left: 999_999 })).rejects.toBeInstanceOf(ZipTooLarge);
    expect((await bomb.read({ left: 1_000_000 })).length).toBe(1_000_000);

    const [stored] = zipEntries(zip([{ path: 'x', data: new Uint8Array(10) }]));
    await expect(stored.read({ left: 9 })).rejects.toBeInstanceOf(ZipTooLarge);
    expect((await stored.read({ left: 10 })).length).toBe(10);
  });

  it('takes what it unpacks from the room files share, also of one that breaks at its end', async () => {
    const zeros = '0'.repeat(1_000_000);
    const bytes = await deflatedZip([
      { path: 'whole', text: zeros },
      { path: 'broken', text: zeros },
    ]);
    const view = new DataView(bytes.buffer, bytes.byteOffset);
    const first = view.getUint32(bytes.length - 6, true);
    const second = first + 46 + 'whole'.length;
    view.setUint32(second + 20, view.getUint32(second + 20, true) - 1, true);
    const [whole, broken] = zipEntries(bytes);
    const room = { left: 10_000_000 };

    await whole.read(room);
    expect(room.left).toBe(9_000_000);
    await expect(broken.read(room)).rejects.toThrow();
    expect(room.left).toBeLessThanOrEqual(8_000_000);
  });

  it('unpacks a file of many pieces whole', async () => {
    const content = Array.from({ length: 40_000 }, (_, i) => (i * 7919) % 100_003).join(' ');
    const [entry] = zipEntries(await deflatedZip([{ path: 'long', text: content }]));
    expect(text.decode(await entry.read())).toBe(content);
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
