import { describe, expect, it, vi } from 'vitest';
import { zip } from '../objects/zip-writer';
import { readUploadFiles as readWithin } from './upload-files';

/** What the files hold, for a library that takes pictures of up to 20 MB. */
const readUploadFiles = (files: File[]) => readWithin(files, 20 * 1024 * 1024);

const labelFile = (pictures: object[]) =>
  JSON.stringify({ format: 'remoterpg-library-1', pictures });
const zipFile = (name: string, files: Record<string, string>) =>
  new File(
    [
      zip(
        Object.entries(files).map(([path, text]) => ({
          path,
          data: new TextEncoder().encode(text),
        })),
      ).buffer as ArrayBuffer,
    ],
    name,
  );

/** The ZIP file with the sizes its directory gives its files changed, as in one made to mislead. */
async function saying(file: File, sizes: readonly number[]): Promise<File> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer);
  let entry = view.getUint32(bytes.length - 6, true);
  for (const size of sizes) {
    view.setUint32(entry + 24, size, true);
    entry +=
      46 +
      view.getUint16(entry + 28, true) +
      view.getUint16(entry + 30, true) +
      view.getUint16(entry + 32, true);
  }
  return new File([bytes], file.name);
}

/** Node's garbage collector, run at once: the tests run in Node, whose own types they leave out. */
function collectGarbage(): void {
  const { process } = globalThis as unknown as {
    process: { getBuiltinModule(name: string): Record<string, (text: string) => () => void> };
  };
  process.getBuiltinModule('node:v8')['setFlagsFromString']('--expose-gc');
  process.getBuiltinModule('node:vm')['runInNewContext']('gc')();
}

describe('readUploadFiles', () => {
  it('takes pictures chosen as they are', async () => {
    const lion = new File(['x'], 'lion.png', { type: 'image/png' });

    const read = await readUploadFiles([lion]);

    expect(read).toMatchObject({ others: 0, problems: [] });
    expect(read.pictures).toHaveLength(1);
    expect(read.pictures[0]).toMatchObject({ title: 'lion.png', name: null, labels: [] });
    expect(await read.pictures[0].open()).toBe(lion);
  });

  it('takes the pictures of ZIP files, with the names and labels they came with', async () => {
    const read = await readUploadFiles([
      zipFile('one.zip', {
        'library-labels.json': labelFile([
          { file: 'king_s guard.png', name: "King's guard", labels: ['human'] },
        ]),
        'king_s guard.png': 'guard',
        'cow.webp': 'cow',
        'readme.txt': 'hello',
      }),
      zipFile('two.zip', { 'king_s guard.png': 'another' }),
    ]);

    expect(read.pictures.map((p) => [p.title, p.name, p.labels])).toEqual([
      ["King's guard", "King's guard", ['human']],
      ['cow.webp', null, []],
      ['king_s guard.png', null, []],
    ]);
    expect(read.others).toBe(1);
    // Read when their turn comes, from the right ZIP file whatever the order.
    const texts = [];
    for (const picture of [read.pictures[2], read.pictures[0], read.pictures[1]]) {
      const file = await picture.open();
      texts.push([file.name, file.type, await file.text()]);
    }
    expect(texts).toEqual([
      ['king_s guard.png', 'image/png', 'another'],
      ['king_s guard.png', 'image/png', 'guard'],
      ['cow.webp', 'image/webp', 'cow'],
    ]);
  });

  it('finds the labels in the folder a ZIP file made again has, and passes over what systems add', async () => {
    const read = await readUploadFiles([
      zipFile('again.zip', {
        'library/library-labels.json': labelFile([{ file: 'a.png', name: 'A', labels: ['x'] }]),
        'library/a.png': 'a',
        '__MACOSX/library/._a.png': 'junk',
        'library/.DS_Store': 'junk',
        'other/a.png': 'b',
      }),
    ]);

    expect(read.pictures.map((p) => [p.title, p.labels])).toEqual([
      ['A', ['x']],
      ['a.png', []],
    ]);
    expect(read.others).toBe(0);
  });

  it('reads the label file chosen beside the pictures of an unpacked ZIP file', async () => {
    const read = await readUploadFiles([
      new File(['x'], 'a.png'),
      new File(
        [labelFile([{ file: 'a.png', name: 'Ape', labels: ['animal'] }])],
        'library-labels.json',
      ),
    ]);

    expect(read.pictures).toHaveLength(1);
    expect(read.pictures[0]).toMatchObject({ name: 'Ape', labels: ['animal'] });
  });

  it('takes two pictures of one name for two, and a name like a word of JavaScript for no picture', async () => {
    const text = (data: string) => new TextEncoder().encode(data);
    const twice = zip([
      { path: 'a.png', data: text('first') },
      { path: 'a.png', data: text('second') },
      { path: 'x.constructor', data: text('no picture') },
    ]);

    const read = await readUploadFiles([new File([twice.buffer as ArrayBuffer], 'twice.zip')]);

    const files = await Promise.all(read.pictures.map((p) => p.open()));
    expect(await Promise.all(files.map((f) => f.text()))).toEqual(['first', 'second']);
    expect(read.others).toBe(1);
  });

  it('reads no more label files of a ZIP file than fit in one', async () => {
    const said = (name: string) => labelFile([{ file: 'a.png', name, labels: [] }]);
    const read = await readUploadFiles([
      zipFile('many.zip', {
        '1/library-labels.json': said('One'),
        '1/a.png': 'a',
        '2/library-labels.json': said('Two').padEnd(5 * 1024 * 1024),
        '2/a.png': 'b',
      }),
    ]);

    expect(read.pictures.map((p) => p.name)).toEqual(['One', null]);
  });

  it('says which files it could not read, and takes the others', async () => {
    const read = await readUploadFiles([
      new File(['no zip'], 'broken.zip'),
      new File(['{}'], 'notes.json'),
      new File(['x'], 'a.png'),
    ]);

    expect(read.pictures.map((p) => p.title)).toEqual(['a.png']);
    expect(read.problems).toEqual([
      'notes.json is no list of library labels.',
      'broken.zip could not be read as a ZIP file.',
    ]);
  });

  it('opens no picture larger than the library takes, loose or in a ZIP file', async () => {
    const most = 20 * 1024 * 1024;
    const sized = (size: number) => 'x'.repeat(size);
    const read = await readUploadFiles([
      new File([sized(most)], 'fits.png'),
      new File([sized(most + 1)], 'loose.png'),
      zipFile('pictures.zip', { 'fits.png': sized(most), 'zipped.png': sized(most + 1) }),
    ]);

    const opened = await Promise.allSettled(read.pictures.map((p) => p.open()));

    expect(opened.map((o) => (o.status === 'fulfilled' ? o.value.size : o.reason.message))).toEqual(
      [most, 'Library images may be up to 20 MB.', most, 'Library images may be up to 20 MB.'],
    );
  });

  it('refuses a ZIP file whose pictures are too large together, and says how much the others hold', async () => {
    const mb = 1024 * 1024;
    const pictures = Object.fromEntries(Array.from({ length: 26 }, (_, i) => [`${i}.png`, 'x']));
    const bomb = await saying(zipFile('bomb.zip', pictures), Array(26).fill(20 * mb));
    const fits = await saying(zipFile('fits.zip', pictures), Array(25).fill(20 * mb));
    // One the library does not take is never unpacked, and counts for nothing.
    const large = await saying(zipFile('large.zip', { 'a.png': 'x', 'b.png': 'y' }), [600 * mb]);

    const read = await readUploadFiles([bomb, fits, large, new File(['x'], 'loose.png')]);

    expect(read.problems).toEqual(['The pictures in bomb.zip are larger than 510 MB together.']);
    expect(read.pictures).toHaveLength(26 + 2 + 1);
    expect(read.zipped).toEqual({ pictures: 28, bytes: 500 * mb + 2 });
    await expect(read.pictures[26].open()).rejects.toThrow('Library images may be up to 20 MB.');
    expect(await (await read.pictures[27].open()).text()).toBe('y');
  });

  it('unpacks no picture past the size its ZIP file gives', async () => {
    const lying = await saying(zipFile('lying.zip', { 'a.png': 'large', 'b.png': 'b' }), [4]);

    const read = await readUploadFiles([lying]);

    await expect(read.pictures[0].open()).rejects.toThrow();
    expect(await (await read.pictures[1].open()).text()).toBe('b');
  });

  it('leaves the label files unread once those before took all the room', async () => {
    const said = (name: string) => labelFile([{ file: 'a.png', name, labels: [] }]);
    const names = Array.from({ length: 5 }, (_, i) => `${i}/library-labels.json`);
    const files = Object.fromEntries(names.map((name) => [name, said('A')]));
    // Exactly the room: nothing is left, but nothing was too large either.
    files[names[0]] = said('A').padEnd(5 * 1024 * 1024);
    const file = zipFile('a.zip', { ...files, '0/a.png': 'a' });
    const decoded = vi.spyOn(JSON, 'parse');

    const read = await readUploadFiles([file]);

    expect(read.pictures[0].name).toBe('A');
    expect(decoded).toHaveBeenCalledTimes(1);
    decoded.mockRestore();
  });

  it('reads a ZIP file anew after a reading that failed', async () => {
    const file = zipFile('a.zip', { 'a.png': 'a' });
    const read = await readUploadFiles([file]);
    vi.spyOn(file, 'arrayBuffer').mockRejectedValueOnce(new Error('no memory'));

    await expect(read.pictures[0].open()).rejects.toThrow('no memory');
    expect(await (await read.pictures[0].open()).text()).toBe('a');
  });

  it('keeps one ZIP file in memory at a time while its pictures wait', async () => {
    const buffers: WeakRef<ArrayBuffer>[] = [];
    const tracked = (name: string) => {
      const file = zipFile(name, { 'a.png': name, 'library-labels.json': labelFile([]) });
      const read = file.arrayBuffer.bind(file);
      file.arrayBuffer = async () => {
        const bytes = await read();
        buffers.push(new WeakRef(bytes));
        return bytes;
      };
      return file;
    };
    const alive = async () => {
      // What was read in this turn is kept until it ends.
      await new Promise((done) => setTimeout(done));
      collectGarbage();
      return buffers.filter((b) => b.deref()).length;
    };

    const read = await readUploadFiles(['1.zip', '2.zip', '3.zip', '4.zip'].map(tracked));
    expect(buffers).toHaveLength(4);
    expect(await alive()).toBe(0);

    for (const picture of read.pictures) {
      await picture.open();
    }
    expect(buffers).toHaveLength(8);
    expect(await alive()).toBeLessThanOrEqual(1);
    expect(read.pictures).toHaveLength(4);
  });

  it('refuses a ZIP file that is too large, or holds too many files, unread', async () => {
    const large = new File(['x'], 'large.zip');
    Object.defineProperty(large, 'size', { value: 600 * 1024 * 1024 });
    const reading = vi.spyOn(large, 'arrayBuffer');
    const many = zipFile(
      'many.zip',
      Object.fromEntries(Array.from({ length: 2001 }, (_, i) => [`${i}.png`, 'x'])),
    );

    const read = await readUploadFiles([large, many]);

    expect(reading).not.toHaveBeenCalled();
    expect(read.pictures).toEqual([]);
    expect(read.problems[0]).toMatch(/^large\.zip is larger than 510/);
    expect(read.problems[1]).toBe('many.zip holds more than 2000 files.');
  });
});
