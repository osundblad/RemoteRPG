import { describe, expect, it } from 'vitest';
import { LibraryLabel } from '../core/models';
import { matchLabels } from './label-match';

const label = (name: string, count = 0): LibraryLabel => ({ id: name, name, count });
const names = (labels: LibraryLabel[]) => labels.map((l) => l.name);

describe('matchLabels', () => {
  const LABELS = [
    label('stone', 5),
    label('Statue', 1),
    label('lion', 9),
    label('bastion', 2),
    label('animal', 0),
  ];

  it('lists every label A to Z, ignoring case, when there are few', () => {
    expect(matchLabels(LABELS, '')).toEqual({
      shown: [LABELS[4], LABELS[3], LABELS[2], LABELS[1], LABELS[0]],
      more: 0,
    });
  });

  it('keeps the labels whose names contain the search, ignoring case, leaving some out', () => {
    expect(names(matchLabels(LABELS, ' ST ').shown)).toEqual(['bastion', 'Statue', 'stone']);
    expect(names(matchLabels(LABELS, 'st', new Set(['stone'])).shown)).toEqual([
      'bastion',
      'Statue',
    ]);
  });

  it('shows the most used when nothing is typed and there are more than the limit', () => {
    expect(matchLabels(LABELS, '', new Set(), 3)).toEqual({
      shown: [LABELS[3], LABELS[2], LABELS[0]],
      more: 2,
    });
  });

  it('shows those that start with the search before the more used that only contain it', () => {
    // bastion (2) is used more than Statue (1), but Statue starts with "st".
    const found = matchLabels(LABELS, 'st', new Set(), 2);
    expect(names(found.shown)).toEqual(['Statue', 'stone']);
    expect(found.more).toBe(1);
  });

  it('breaks ties A to Z', () => {
    const tied = [label('c'), label('a'), label('b')];
    expect(names(matchLabels(tied, '', new Set(), 2).shown)).toEqual(['a', 'b']);
  });
});
