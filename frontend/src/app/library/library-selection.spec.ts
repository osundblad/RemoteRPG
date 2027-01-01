import { describe, expect, it } from 'vitest';
import { LibraryImage } from '../core/models';
import {
  clickOnCheckBox,
  clickOnPicture,
  dayText,
  daysLeft,
  keepShown,
  labelsOf,
  LibrarySelection,
  NOTHING_SELECTED,
  picturesText,
  selectPicture,
  sizeText,
  typeName,
} from './library-selection';

const SHOWN = ['a', 'b', 'c', 'd', 'e'];

function selected(ids: string[], anchor: string | null = ids.at(-1) ?? null): LibrarySelection {
  return { ids: new Set(ids), anchor };
}

function image(id: string, labels: [string, string][]): LibraryImage {
  return {
    id,
    name: id,
    contentType: 'image/png',
    width: 4,
    height: 3,
    labels: labels.map(([labelId, name]) => ({ id: labelId, name })),
    createdAt: '2026-12-21T10:00:00Z',
    trashedAt: null,
  };
}

describe('library selection', () => {
  it('reads a click on a picture by the keys held: Shift a run, Ctrl or Cmd adds, else just it', () => {
    expect(clickOnPicture(new MouseEvent('click'))).toBe('only');
    expect(clickOnPicture(new MouseEvent('click', { metaKey: true }))).toBe('toggle');
    expect(clickOnPicture(new MouseEvent('click', { ctrlKey: true }))).toBe('toggle');
    expect(clickOnPicture(new MouseEvent('click', { shiftKey: true, metaKey: true }))).toBe('run');
    expect(clickOnCheckBox(new MouseEvent('click'))).toBe('toggle');
    expect(clickOnCheckBox(new MouseEvent('click', { shiftKey: true }))).toBe('run');
  });

  it('selects just the picture clicked, which becomes the one runs start from', () => {
    expect(selectPicture(selected(['a', 'b']), SHOWN, 'c', 'only')).toEqual(selected(['c']));
  });

  it('adds a picture or takes it away with Ctrl or Cmd', () => {
    const added = selectPicture(selected(['a']), SHOWN, 'c', 'toggle');
    expect(added).toEqual(selected(['a', 'c']));
    expect(selectPicture(added, SHOWN, 'a', 'toggle')).toEqual(selected(['c'], 'a'));
  });

  it('adds the run from the one clicked last, either way, keeping where it runs from', () => {
    expect(selectPicture(selected(['b']), SHOWN, 'd', 'run')).toEqual(
      selected(['b', 'c', 'd'], 'b'),
    );
    expect(selectPicture(selected(['e', 'd']), SHOWN, 'b', 'run')).toEqual(
      selected(['e', 'd', 'b', 'c'], 'd'),
    );
  });

  it('runs from nowhere as a plain add, when the one clicked last is not shown', () => {
    expect(selectPicture(NOTHING_SELECTED, SHOWN, 'c', 'run')).toEqual(selected(['c']));
    expect(selectPicture(selected(['x'], 'x'), SHOWN, 'c', 'run')).toEqual(selected(['x', 'c']));
  });

  it('keeps the pictures still shown after another search, counting those let go', () => {
    expect(keepShown(selected(['a', 'x', 'y'], 'x'), SHOWN)).toEqual({
      selection: selected(['a'], null),
      dropped: 2,
    });
    expect(keepShown(selected(['a', 'b'], 'b'), SHOWN).dropped).toBe(0);
  });

  it('tells the labels on all the selected pictures from those on some, each A to Z', () => {
    const spread = labelsOf([
      image('a', [
        ['l1', 'lion'],
        ['l2', 'Stone'],
      ]),
      image('b', [
        ['l2', 'Stone'],
        ['l3', 'bronze'],
      ]),
      image('c', [
        ['l2', 'Stone'],
        ['l1', 'lion'],
      ]),
    ]);

    expect(spread.common).toEqual([{ id: 'l2', name: 'Stone' }]);
    expect(spread.partial).toEqual([
      { id: 'l3', name: 'bronze', count: 1 },
      { id: 'l1', name: 'lion', count: 2 },
    ]);
    expect(labelsOf([])).toEqual({ common: [], partial: [] });
  });

  it('words counts, types, sizes and days as people read them', () => {
    expect(picturesText(1)).toBe('1 picture');
    expect(picturesText(5)).toBe('5 pictures');
    expect(typeName('image/png')).toBe('PNG');
    expect(typeName('image/jpeg')).toBe('JPEG');
    expect(typeName('image/webp')).toBe('WebP');
    expect(sizeText({ width: 400, height: 300 })).toBe('400 × 300');
    expect(sizeText({ width: null, height: null })).toBe('—');
    expect(dayText(new Date(2026, 11, 5, 23, 0).toISOString())).toBe('2026-12-05');
  });

  it('counts the whole days a picture has left in the trash, never below none', () => {
    const trashed = Date.parse('2026-12-21T10:00:00Z');
    expect(daysLeft('2026-12-21T10:00:00Z', trashed, 7)).toBe(7);
    expect(daysLeft('2026-12-21T10:00:00Z', trashed + 1, 7)).toBe(7);
    expect(daysLeft('2026-12-21T10:00:00Z', trashed + 6.5 * 86_400_000, 7)).toBe(1);
    expect(daysLeft('2026-12-21T10:00:00Z', trashed + 8 * 86_400_000, 7)).toBe(0);
    expect(daysLeft('2026-12-21T10:00:00Z', trashed + 8 * 86_400_000, 30)).toBe(22);
  });
});
