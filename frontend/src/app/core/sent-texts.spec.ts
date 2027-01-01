import { describe, expect, it } from 'vitest';
import { hasTexts, SentTexts } from './sent-texts';

describe('SentTexts', () => {
  const missing = (texts: SentTexts<string>, thing?: object) => texts.takeMissing(() => thing);

  it('keeps each field until the server has it as it was sent last', () => {
    const texts = new SentTexts<string>();
    texts.add('k', { title: 'A', gmText: 'x' }, { title: '', gmText: null }, 'n1');
    texts.add('k', { gmText: 'xy' }, { title: 'A', gmText: 'x' }, 'n1');
    texts.heard('other', { title: 'A', gmText: 'xy' });
    texts.heard('k', { title: 'A', gmText: 'x' });
    expect(missing(texts, { title: 'B', gmText: 'x' })).toEqual([
      { key: 'k', of: 'n1', edit: { gmText: 'xy' }, changed: false, gone: false },
    ]);
    expect(missing(texts, {})).toEqual([]);
  });

  it('tells a text of somebody else from the one before and those sent from here', () => {
    const changed = (saved: string) => {
      const texts = new SentTexts<string>();
      texts.add('k', { gmText: 'one' }, { gmText: 'none' }, 'n1');
      texts.add('k', { gmText: 'two' }, { gmText: 'one' }, 'n1');
      return missing(texts, { gmText: saved }).map((m) => m.changed);
    };
    expect(changed('none')).toEqual([false]);
    expect(changed('one')).toEqual([false]);
    expect(changed('theirs')).toEqual([true]);
    expect(changed('two')).toEqual([]);
  });

  it('gives all that was sent of a thing that is gone, and nothing once let go of', () => {
    const texts = new SentTexts<string>();
    texts.add('k', { gmText: 'one' }, {}, 'n1');
    expect(missing(texts)).toEqual([
      { key: 'k', of: 'n1', edit: { gmText: 'one' }, changed: false, gone: true },
    ]);
    texts.add('k', { gmText: 'one' }, {}, 'n1');
    texts.add('l', { gmText: 'one' }, {}, 'n2');
    texts.delete('k');
    expect(missing(texts).map((m) => m.key)).toEqual(['l']);
    texts.add('k', { gmText: 'one' }, {}, 'n1');
    texts.clear();
    expect(missing(texts)).toEqual([]);
  });

  it.each([
    [{ title: ' The  tomb ' }, { title: 'The tomb' }, true],
    [{ name: 'Inn' + String.fromCodePoint(0x200b) }, { name: 'Inn' }, true],
    [{ title: '' }, { title: 'Note' }, true],
    [{ title: 'Tomb' }, { title: 'Note' }, false],
    [{ gmText: 'a ' }, { gmText: 'a' }, false],
    [{ gmText: '' }, {}, true],
  ])(
    'compares names as the server tidies them, and texts as they are: %j, %j',
    (sent, saved, same) => {
      expect(hasTexts(saved, sent)).toBe(same);
    },
  );
});
