import { describe, expect, it } from 'vitest';
import { jpegOf, jpegPart } from '../../testing/jpeg';
import { firstPicture } from './jpeg-parts';

const SIZE = { width: 4032, height: 3024 };
/** What there is to read. */
const jpegReading = (data: Uint8Array<ArrayBuffer>) => {
  const picture = firstPicture(data);
  return picture && { width: picture.width, height: picture.height, passes: picture.passes };
};
/** The file of the parts kept. */
const kept = (data: Uint8Array<ArrayBuffer>) =>
  firstPicture(data)!.parts.flatMap((part) => [...part]);
const text = (value: string) => [...value].map((c) => c.charCodeAt(0));
/** A camera's notes: how the picture is turned (6), among others, its numbers with the small end first or last. */
const notes = (little: boolean) => {
  const n = (value: number, size: number) => {
    const bytes = Array.from({ length: size }, (_, i) => (value >> (8 * i)) & 0xff);
    return little ? bytes : bytes.reverse();
  };
  const entry = (tag: number, value: number) => [
    ...n(tag, 2),
    ...n(3, 2),
    ...n(1, 4),
    ...n(value, 2),
    0,
    0,
  ];
  const start = [...text(little ? 'II' : 'MM'), ...n(42, 2), ...n(8, 4), ...n(2, 2)];
  return jpegPart(0xe1, [...text('Exif\0\0'), ...start, ...entry(0x11a, 720), ...entry(0x112, 6)]);
};
const MARKS = Array.from({ length: 50 }, () => [0xff, 0xda, 0, 2]).flat();

describe('firstPicture', () => {
  it.each([
    ['kept', jpegPart(0xdb, [0])],
    ['passed over', jpegPart(0xfe, [])],
  ])('reads no picture of very many parts, %s ones', (_what, part) => {
    const before = (count: number) => Array.from({ length: count }, () => part).flat();
    expect(jpegReading(jpegOf({ ...SIZE, passes: 1, before: before(1000) }))).not.toBeNull();
    expect(jpegReading(jpegOf({ ...SIZE, passes: 1, before: before(5000) }))).toBeNull();
  });

  it('gives the size and the passes of the picture', () => {
    expect(jpegReading(jpegOf({ ...SIZE, passes: 10 }))).toEqual({ ...SIZE, passes: 10 });
  });

  it.each([
    ['what follows the picture', { after: MARKS }],
    ['what is in a part of its notes', { before: jpegPart(0xe1, MARKS) }],
    ['tables', { before: jpegPart(0xc4, [0, 9, 9, 9, 9, 9, 9]) }],
  ])('passes over %s', (_what, more) => {
    expect(jpegReading(jpegOf({ ...SIZE, passes: 1, ...more }))).toEqual({ ...SIZE, passes: 1 });
  });

  it('finds a part with more of 0xff before it', () => {
    const before = [0xff, 0xff, 0xff, ...jpegPart(0xda, [])];
    expect(jpegReading(jpegOf({ ...SIZE, passes: 1, before }))?.passes).toBe(2);
  });

  it.each([0x02, 0x5f, 0xbf])('counts the passes after a mark that means nothing (%i)', (mark) => {
    const before = [...jpegPart(0xda, []), 0, 0xff, mark, 0xff, 0xd0, 0];
    expect(jpegReading(jpegOf({ ...SIZE, passes: 3, before }))?.passes).toBe(4);
  });

  it('takes the largest of several sizes', () => {
    const before = jpegPart(0xc0, [8, 0, 9, 0xff, 0xff, 1]);
    expect(jpegReading(jpegOf({ ...SIZE, passes: 1, before }))).toMatchObject({
      width: 0xffff,
      height: 3024,
    });
  });

  it.each([
    ['another file', [0x89, 0x50]],
    [
      'one in arithmetic coding',
      [...jpegOf({ ...SIZE, passes: 1, before: jpegPart(0xca, [8, 0, 9, 0, 9, 1]) })],
    ],
    ['nothing', []],
    ['one cut off before its size', [...jpegOf({ ...SIZE, passes: 1 }).subarray(0, 8)]],
    ['one of 0xff alone', [0xff, 0xd8, ...Array<number>(100).fill(0xff)]],
    ['one without a height', [...jpegOf({ width: 9, height: 0, passes: 1 })]],
  ])('gives nothing of %s', (_what, bytes) => {
    expect(jpegReading(Uint8Array.from(bytes))).toBeNull();
  });

  describe('keeps of the file', () => {
    const plain = jpegOf({ ...SIZE, passes: 2 });

    it('all of a picture with nothing more', () => {
      expect(kept(plain)).toEqual([...plain]);
    });

    it.each([
      ['its colors', jpegPart(0xee, [...text('Adobe'), 0, 100, 0, 0, 0, 0, 1])],
      ['its color profile', jpegPart(0xe2, [...text('ICC_PROFILE\0'), 1, 1, 9])],
      ['its shape', jpegPart(0xe0, [...text('JFIF\0'), 1, 1, 0, 0, 1, 0, 1, 0, 0])],
      ['its tables', jpegPart(0xc4, [0, 1, 2])],
    ])('%s', (_what, before) => {
      expect(kept(jpegOf({ ...SIZE, passes: 2, before }))).toEqual([
        ...jpegOf({ ...SIZE, passes: 2, before }),
      ]);
    });

    it.each([
      ['a second picture after it', { after: [...plain] }],
      ['where a second picture is', { before: jpegPart(0xe2, text('MPF\0II')) }],
      ['a second picture in a part', { before: jpegPart(0xe5, [...plain]) }],
      [
        'a small copy',
        { before: jpegPart(0xe0, [...text('JFIF\0'), 1, 1, 0, 0, 1, 0, 1, 1, 1, 9]) },
      ],
      ['what is written of it', { before: jpegPart(0xe1, text('http://ns.adobe.com/xap/1.0/\0')) }],
      ['a comment', { before: jpegPart(0xfe, text('hello')) }],
      ['notes too short to read', { before: jpegPart(0xe1, text('Exif\0\0II')) }],
      [
        'notes that point outside',
        { before: jpegPart(0xe1, text('Exif\0\0MM\0*\xff\xff\xff\xff')) },
      ],
    ])('nothing of %s', (_what, more) => {
      expect(kept(jpegOf({ ...SIZE, passes: 2, ...more }))).toEqual([...plain]);
    });

    it.each([true, false])(
      'only how it is turned of its notes (little end first: %s)',
      (little) => {
        const turned = kept(jpegOf({ ...SIZE, passes: 2, before: notes(little) }));
        expect(turned.slice(0, 2)).toEqual([0xff, 0xd8]);
        const part = turned.slice(2, turned.length - plain.length + 2);
        expect(part.slice(0, 4)).toEqual([0xff, 0xe1, 0, part.length - 2]);
        expect(part.slice(-8, -4)).toEqual([0, 6, 0, 0]);
        expect(turned.slice(2 + part.length)).toEqual([...plain.slice(2)]);
        expect(kept(Uint8Array.from(turned))).toEqual(turned);
      },
    );
  });
});
