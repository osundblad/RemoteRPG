import { describe, expect, it } from 'vitest';
import { readLabelFile } from './label-file';

const file = (pictures: unknown, format = 'remoterpg-library-1') =>
  JSON.stringify({ format, pictures });

describe('readLabelFile', () => {
  it("tells each picture's name and labels, by its file", () => {
    const said = readLabelFile(
      file([
        { file: 'king_s guard.png', name: "King's guard", labels: ['human', 'guard'] },
        { file: 'cow.webp', name: 'Cow', labels: [] },
      ]),
    )!;

    expect([...said]).toEqual([
      ['king_s guard.png', { name: "King's guard", labels: ['human', 'guard'] }],
      ['cow.webp', { name: 'Cow', labels: [] }],
    ]);
  });

  it('is null for anything else', () => {
    for (const text of ['', '{', 'null', '[]', '{}', file([], 'another-2'), file({ a: 1 })]) {
      expect(readLabelFile(text), text).toBeNull();
    }
  });

  it('passes over what is not as the server writes it', () => {
    const said = readLabelFile(
      file([null, 3, { name: 'No file' }, { file: 'a.png', name: 7, labels: 'lion' }]),
    )!;

    expect([...said]).toEqual([['a.png', { name: null, labels: [] }]]);
  });

  it('takes labels once, without spaces round them or characters that cannot be seen', () => {
    const hidden = String.fromCodePoint(0x202e, 0x200b, 0);
    const said = readLabelFile(
      file([{ file: 'a.png', name: ` Li${hidden}on `, labels: [' cat', `c${hidden}at`, ' ', 5] }]),
    )!;

    expect(said.get('a.png')).toEqual({ name: 'Lion', labels: ['cat'] });
  });

  it('has no label that shows nothing', () => {
    const blank = String.fromCodePoint(0x2800);
    const said = readLabelFile(
      file([{ file: 'a.png', name: blank, labels: [blank, ` ${blank}`] }]),
    )!;

    expect(said.get('a.png')).toEqual({ name: null, labels: [] });
  });

  it('leaves out the blanks at the ends of a label, as the server does', () => {
    const blank = String.fromCodePoint(0x2800);
    const said = readLabelFile(file([{ file: 'a.png', labels: [`${blank} cave ${blank}`] }]))!;

    expect(said.get('a.png')!.labels).toEqual(['cave']);
  });

  it('reads labels with many blanks inside as fast as others', () => {
    const labels = Array.from({ length: 500 }, (_, i) => `a${' '.repeat(990)}${i}`);
    const pictures = Array.from({ length: 20 }, (_, i) => ({ file: `${i}.png`, labels }));
    const text = file(pictures);

    const start = performance.now();
    expect(readLabelFile(text)!.size).toBe(20);
    expect(performance.now() - start).toBeLessThan(1500);
  });

  it('reads only the start of what is far too long, and only so many labels', () => {
    const many = Array.from({ length: 200_000 }, (_, i) => `label ${i}`);
    const said = readLabelFile(
      file([
        { file: 'a.png', name: 'n'.repeat(2_000_000), labels: many },
        { file: 'b.png', name: 'B', labels: ['l'.repeat(2_000_000)] },
        ...Array.from({ length: 100 }, (_, i) => ({
          file: `${i}.png`,
          labels: many.slice(0, 500),
        })),
      ]),
    )!;

    expect(said.get('a.png')!.name).toBe('n'.repeat(100));
    expect(said.get('a.png')!.labels).toHaveLength(500);
    expect(said.get('b.png')!.labels).toEqual(['l'.repeat(100)]);
    expect([...said.values()].reduce((sum, d) => sum + d.labels.length, 0)).toBe(25_000);
  });
});
