import { describe, expect, it } from 'vitest';
import { BUILT_IN_LIMITS } from '../core/limits';
import { offeredLabels } from './offered-labels';
import { UploadPicture } from './upload-files';

/** Room for three labels in the library. */
const LIMITS = { ...BUILT_IN_LIMITS, labelsInLibrary: 3 };

const picture = (...labels: string[]): UploadPicture => ({
  title: 'x',
  name: null,
  labels,
  open: () => Promise.reject(new Error('not opened')),
});
const has = (count: number, ...names: string[]) =>
  Array.from({ length: count }, (_, i) => ({
    id: `${i}`,
    name: names[i] ?? `label ${i}`,
    count: 1,
  }));

describe('offeredLabels', () => {
  it('counts the pictures of each label, and tells the new from those here, by any case', () => {
    const { offered } = offeredLabels(
      [picture('goblin', 'Cave'), picture('GOBLIN', 'goblin'), picture()],
      has(1, 'Goblin'),
      LIMITS,
    );

    expect(offered).toEqual([
      { name: 'Cave', pictures: 1, isNew: true },
      { name: 'Goblin', pictures: 2, isNew: false },
    ]);
  });

  it('leaves out labels that are too long', () => {
    const long = 'x'.repeat(51);

    const labels = offeredLabels([picture(long, 'x'.repeat(50))], [], LIMITS);

    expect(labels.tooLong).toEqual([long]);
    expect(labels.offered.map((l) => l.name)).toEqual(['x'.repeat(50)]);
  });

  it('sorts out very many in a moment', () => {
    const long = Array.from({ length: 100_000 }, (_, i) => `${i} ${'x'.repeat(60)}`);

    expect(offeredLabels([picture(...long)], [], LIMITS).tooLong).toHaveLength(long.length);
  });

  it('keeps the most used of the new ones when there is not room for all', () => {
    const labels = offeredLabels(
      [picture('rare', 'common', 'label 0'), picture('common')],
      has(2),
      LIMITS,
    );

    expect(labels.room).toBe(1);
    expect(labels.noRoom).toEqual(['rare']);
    expect(labels.offered.map((l) => l.name)).toEqual(['common', 'label 0']);
    expect(offeredLabels([picture('common')], has(3), LIMITS).noRoom).toEqual(['common']);
  });
});
