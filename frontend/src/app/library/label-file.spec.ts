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
});
