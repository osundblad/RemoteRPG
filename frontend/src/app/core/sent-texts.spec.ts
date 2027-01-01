import { describe, expect, it } from 'vitest';
import { changedByOthers, ownTexts, SentTexts } from './sent-texts';

describe('SentTexts', () => {
  const NOTE = { unnamed: () => 'Note' };
  const missing = (texts: SentTexts<typeof NOTE>, thing?: object) => texts.takeMissing(() => thing);
  /** Sends the texts one after the other, over what the thing said before. */
  const sent = (before: object, ...edits: object[]) => {
    const texts = new SentTexts<typeof NOTE>();
    edits.forEach((edit) => texts.add('k', edit, ownTexts(edit, before), NOTE));
    return texts;
  };

  it('keeps each field until the server has it as it was sent last', () => {
    const texts = sent({ gmText: null }, { title: 'A', gmText: 'x' }, { gmText: 'xy' });
    texts.heard('other', { title: 'A', gmText: 'xy' });
    texts.heard('k', { title: 'A', gmText: 'x' });
    expect(missing(texts, { title: 'B', gmText: 'x' })).toEqual([
      {
        key: 'k',
        of: NOTE,
        edit: { gmText: 'xy' },
        ours: { gmText: ['', 'x', 'xy'] },
        gone: false,
      },
    ]);
    expect(missing(texts, {})).toEqual([]);
  });

  it('gives all that was sent of a thing that is gone, and nothing once let go of', () => {
    expect(missing(sent({}, { gmText: 'one' }))).toMatchObject([
      { edit: { gmText: 'one' }, gone: true },
    ]);
    const texts = sent({}, { gmText: 'one' });
    texts.add('l', { gmText: 'one' }, {}, NOTE);
    texts.delete('k');
    expect(missing(texts).map((m) => m.key)).toEqual(['l']);
    texts.add('k', { gmText: 'one' }, {}, NOTE);
    texts.clear();
    expect(missing(texts)).toEqual([]);
  });

  it.each([
    [{ title: ' The  tomb ' }, { title: 'The tomb' }, true],
    [{ name: 'Inn' + String.fromCodePoint(0x200b) }, { name: 'Inn' }, true],
    [{ title: '' }, { title: 'Note' }, true],
    [{ title: '' }, { title: 'The traitor' }, false],
    [{ title: 'Tomb' }, { title: 'Note' }, false],
    [{ gmText: 'a ' }, { gmText: 'a' }, false],
    [{ gmText: '' }, {}, true],
  ])(
    'compares names as the server tidies them, and texts as they are: %j, %j',
    (edit, saved, same) => {
      expect(missing(sent({}, edit), saved)).toHaveLength(same ? 0 : 1);
    },
  );

  it.each([
    ['none', false],
    ['one', false],
    ['typed', false],
    ['theirs', true],
  ])('tells a text of somebody else from ours: %s', (gmText, changed) => {
    const ours = { gmText: ['none', 'one'] };
    expect(changedByOthers({ gmText: 'typed' }, ours, { gmText }, NOTE)).toBe(changed);
  });

  it('takes a name for somebody else’s where there was none', () => {
    expect(changedByOthers({ name: 'X' }, { name: [''] }, { name: 'Inn' }, NOTE)).toBe(true);
    expect(changedByOthers({ name: 'X' }, { name: [''] }, { name: 'Note' }, NOTE)).toBe(false);
  });

  it('keeps what a field said first', () => {
    const first = ownTexts({ title: 'x' }, { title: 'Tomb' });
    expect(ownTexts({ title: 'xy', gmText: 'z' }, { title: 'Crypt' }, first)).toEqual({
      title: ['Tomb'],
      gmText: [''],
    });
    expect(ownTexts({ title: 'x' }, undefined)).toEqual({});
  });
});
