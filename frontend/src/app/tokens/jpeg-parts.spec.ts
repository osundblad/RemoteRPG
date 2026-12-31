import { describe, expect, it } from 'vitest';
import { jpegOf, jpegPart } from '../../testing/jpeg';
import { jpegReading } from './jpeg-parts';

const SIZE = { width: 4032, height: 3024 };
const MARKS = Array.from({ length: 50 }, () => [0xff, 0xda, 0, 2]).flat();

describe('jpegReading', () => {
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
    ['nothing', []],
    ['one cut off before its size', [...jpegOf({ ...SIZE, passes: 1 }).subarray(0, 8)]],
    ['one of 0xff alone', [0xff, 0xd8, ...Array<number>(100).fill(0xff)]],
    ['one without a height', [...jpegOf({ width: 9, height: 0, passes: 1 })]],
  ])('gives nothing of %s', (_what, bytes) => {
    expect(jpegReading(Uint8Array.from(bytes))).toBeNull();
  });
});
