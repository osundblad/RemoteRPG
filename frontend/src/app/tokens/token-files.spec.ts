import { describe, expect, it, vi } from 'vitest';
import { deflatedZip } from '../../testing/zip';
import { zip } from '../objects/zip-writer';
import {
  FilesRead,
  MAX_PICTURES,
  namesOf,
  OpenPicture,
  readMessage,
  readPictures,
} from './token-files';

/** Takes every file whose content starts with "pic" for a picture. */
const open: OpenPicture = async (blob) => {
  if (!(await blob.text()).startsWith('pic')) {
    throw new Error('no picture');
  }
  return { width: 10, height: 20, thumbnail: blob.type };
};
const file = (name: string, content = 'pic') => new File([content], name);
const zipFile = (name: string, files: Record<string, string>) => {
  const bytes = zip(
    Object.entries(files).map(([path, text]) => ({ path, data: new TextEncoder().encode(text) })),
  );
  return new File([bytes.buffer as ArrayBuffer], name);
};
const read = (files: File[], room = MAX_PICTURES) => readPictures(files, room, open);

describe('readPictures', () => {
  it('takes files for pictures by what is in them, named without extension', async () => {
    const found = await read([file('Big.Orc.jpeg'), file('elf'), file('.png'), file('b.png', 'x')]);

    expect(found.pictures.map((p) => p.name)).toEqual(['Big.Orc', 'elf', 'token']);
    expect(found.pictures[0]).toMatchObject({ width: 10, height: 20 });
    expect(found.unread).toEqual(['b.png']);
  });

  it('reads the pictures of a zip without their folders, passing over what systems put there', async () => {
    const found = await read([
      zipFile('monsters.zip', {
        'caves/': '',
        'caves/orc.png': 'pic',
        'caves/readme.txt': 'text',
        '__MACOSX/caves/._orc.png': 'x',
        '.DS_Store': 'x',
        'caves/Thumbs.db': 'x',
        'drawn.svg': 'pic',
      }),
      file('elf.png'),
    ]);

    expect(found.pictures.map((p) => p.name)).toEqual(['orc', 'drawn', 'elf']);
    expect(found.pictures[1].thumbnail).toBe('image/svg+xml'); // known only by its type
    expect(found.unread).toEqual(['readme.txt']);
    expect(found.problems).toEqual([]);
  });

  it('stops at the most pictures there is room for, and says how many files were left out', async () => {
    const found = await read([file('a'), file('b'), file('c')], 1);

    expect(found.pictures.map((p) => p.name)).toEqual(['a']);
    expect(readMessage(found)).toBe('At most 200 pictures at a time: 2 files were left out.');
    expect(readMessage(await read([file('a'), file('b')], 1))).toContain('1 file was left out');
  });

  it('stops at broken files too, once they may have unpacked to more than the limit', async () => {
    const zeros = '0'.repeat(1_000_000);
    const bytes = await deflatedZip(['a', 'b', 'c'].map((path) => ({ path, text: zeros })));
    const view = new DataView(bytes.buffer, bytes.byteOffset);
    let entry = view.getUint32(bytes.length - 6, true);
    for (let i = 0; i < 3; i++) {
      view.setUint32(entry + 20, view.getUint32(entry + 20, true) - 1, true); // its end cut off
      entry += 47;
    }
    const broken = new File([bytes as Uint8Array<ArrayBuffer>], 'broken.zip');
    const found = await readPictures([broken], MAX_PICTURES, open, { maxUnpacked: 1_500_000 });

    expect(found.unread).toEqual(['a']);
    expect(found.problems).toEqual([
      'At most 500 MB is unpacked at a time: the rest of broken.zip was left out.',
    ]);
  });

  it('looks at no more than 2000 files of a zip', async () => {
    const many = Object.fromEntries(Array.from({ length: 2001 }, (_, i) => [`${i}.txt`, 'x']));
    const found = await read([zipFile('many.zip', many)]);
    expect(found.unread).toHaveLength(2000);
    expect(readMessage(found)).toContain(
      'At most 2000 files of ZIP files are looked at at a time: the rest of many.zip was left out.',
    );
  });

  it('counts the files of all zips added together, and still takes loose pictures', async () => {
    const some = (count: number) =>
      Object.fromEntries(Array.from({ length: count }, (_, i) => [`${i}.txt`, 'x']));
    const found = await read([
      zipFile('one.zip', some(1500)),
      zipFile('two.zip', some(501)),
      file('elf.png'),
    ]);
    expect(found.unread).toHaveLength(2000);
    expect(found.pictures).toHaveLength(1);
    expect(found.problems).toEqual([
      'At most 2000 files of ZIP files are looked at at a time: the rest of two.zip was left out.',
    ]);
  });

  it('shows names short, without what cannot be seen or turns them round', async () => {
    const found = await read([
      zipFile('z\u202ex.zip', {
        [`a\u202e\n\u200b\u3164${'b'.repeat(10_000)}.txt`]: 'x',
        'or\u202ec.png': 'pic',
      }),
    ]);
    expect(found.unread).toEqual([`a${'b'.repeat(76)}...`]);
    expect(found.pictures[0].name).toBe('orc');
    expect(found.onlyZip).toBe('zx.zip');
  });

  it('says so when a zip is none, and still reads the others', async () => {
    const found = await read([file('broken.zip', 'nope'), file('elf.png')]);

    expect(found.pictures).toHaveLength(1);
    expect(readMessage(found)).toBe('broken.zip could not be read as a ZIP file.');
  });

  it('leaves out the rest of a zip that unpacks to more than 500 MB, keeping what came before', async () => {
    const big = zipFile('big.zip', { 'a.png': 'pic', 'b.png': 'pic' });
    const found = await readPictures([big], MAX_PICTURES, open, { maxUnpacked: 5 }); // of the 6 bytes in it

    expect(found.pictures.map((p) => p.name)).toEqual(['a']);
    expect(readMessage(found)).toBe(
      'At most 500 MB is unpacked at a time: the rest of big.zip was left out.',
    );
  });

  it('counts the zips added together against the one limit', async () => {
    const zips = ['a', 'b'].map((name) => zipFile(`${name}.zip`, { [`${name}.png`]: 'pic' }));
    const found = await readPictures(zips, MAX_PICTURES, open, { maxUnpacked: 5 }); // of the 6 bytes in them

    expect(found.pictures.map((p) => p.name)).toEqual(['a']);
    expect(found.problems).toEqual([
      'At most 500 MB is unpacked at a time: the rest of b.zip was left out.',
    ]);
  });

  it('does not even load the zips still to come once nobody waits for the pictures', async () => {
    const [first, second] = ['a', 'b'].map((name) =>
      zipFile(`${name}.zip`, { [`${name}1.png`]: 'pic', [`${name}2.png`]: 'pic' }),
    );
    const loaded = vi.spyOn(second, 'arrayBuffer');
    let left = false;
    const opened = vi.fn(async () => {
      left = true; // the page is left while the first picture is opened
      return { width: 1, height: 1, thumbnail: 'data:p' };
    });
    await readPictures([first, second], MAX_PICTURES, opened, { stopped: () => left });

    expect(opened).toHaveBeenCalledOnce();
    expect(loaded).not.toHaveBeenCalled();
  });
});

describe('readMessage', () => {
  const result = (
    pictures: number,
    unread: string[],
    onlyZip: string | null = null,
  ): FilesRead => ({
    pictures: Array.from({ length: pictures }, () => ({
      name: 'p',
      blob: new Blob(),
      thumbnail: '',
      width: 1,
      height: 1,
    })),
    unread,
    problems: [],
    onlyZip,
  });
  const files = (count: number) => Array.from({ length: count }, (_, i) => `f${i + 1}.txt`);

  it('says nothing when every file was a picture', () => {
    expect(readMessage(result(3, []))).toBeNull();
  });

  it('names up to ten files that were left out, and "..." for more', () => {
    expect(readMessage(result(1, ['a.psd']))).toBe(
      'Added 1 picture. 1 file could not be read as a picture: a.psd',
    );
    const ten = files(10).join(', ');
    expect(readMessage(result(14, files(10)))).toBe(
      `Added 14 pictures. 10 files could not be read as pictures: ${ten}`,
    );
    expect(readMessage(result(14, files(11)))).toBe(
      `Added 14 pictures. 11 files could not be read as pictures: ${ten}, ...`,
    );
    expect(namesOf([])).toBe('');
  });

  it('says what to do about files of which none is a picture', () => {
    expect(readMessage(result(0, ['dragon.heic']))).toBe(
      'Could not read dragon.heic. Try saving it as PNG or JPEG.',
    );
    expect(readMessage(result(0, ['a.heic', 'b.psd']))).toBe(
      'Could not read a.heic and b.psd. Try saving them as PNG or JPEG.',
    );
    expect(readMessage(result(0, files(4)))).toBe(
      '4 files could not be read as pictures: f1.txt, f2.txt, f3.txt, f4.txt',
    );
    expect(readMessage(result(0, files(2), 'monsters.zip'))).toBe(
      'No pictures found in monsters.zip.',
    );
  });
});
