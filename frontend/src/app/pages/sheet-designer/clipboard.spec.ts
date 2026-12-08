import { describe, expect, it } from 'vitest';
import { SheetLayout } from '../../core/models';
import { column, idsOf, part, row, text } from '../../core/sheet-layout';
import { copiedNodes, freshCopies, partsMovedBy } from './clipboard';

function layout(): SheetLayout {
  return column(
    [
      text('Title', 'label', { id: 'title' }),
      row([part('stats', { id: 'stats' }), part('skills', { id: 'skills' })], { id: 'r' }),
      part('weapons', { id: 'weapons' }),
    ],
    { id: 'sheet' },
  );
}

describe('copiedNodes', () => {
  it('copies the chosen components in reading order, whatever order they were chosen in', () => {
    const copied = copiedNodes(layout(), new Set(['weapons', 'title']));
    expect(copied.map((n) => n.id)).toEqual(['title', 'weapons']);
  });

  it('takes a component inside a chosen box with the box, not on its own', () => {
    const copied = copiedNodes(layout(), new Set(['stats', 'r']));
    expect(copied.map((n) => n.id)).toEqual(['r']);
  });

  it('never copies the sheet itself', () => {
    expect(copiedNodes(layout(), new Set(['sheet']))).toEqual([]);
  });

  it('copies, so a later change to the layout leaves the copy as it was', () => {
    const source = layout();
    const [copy] = copiedNodes(source, new Set(['title']));
    (source.children[0] as { text: string }).text = 'Changed';
    expect(copy).toMatchObject({ kind: 'text', text: 'Title' });
  });
});

describe('freshCopies', () => {
  it('gives every copy, and all inside a box, an id the layout and the other copies do not have', () => {
    const source = layout();
    const copies = freshCopies(source, copiedNodes(source, new Set(['r', 'title'])));
    const ids = copies.flatMap((c) => [...idsOf(c)]);
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(4);
    expect(ids.some((id) => idsOf(source).has(id))).toBe(false);
    expect(copies[0]).toMatchObject({ kind: 'text', text: 'Title' });
    expect(copies[1]).toMatchObject({ kind: 'box', orientation: 'row' });
  });
});

describe('partsMovedBy', () => {
  it('names the parts the layout has already, which a paste moves into the copy', () => {
    const source = layout();
    const copied = copiedNodes(source, new Set(['r', 'title']));
    expect(partsMovedBy(source, copied)).toEqual(['stats', 'skills']);
  });

  it('names none for a part another layout has but this one does not', () => {
    const panel = column([text('Only text', 'label', { id: 't' })], { id: 'p' });
    expect(partsMovedBy(panel, [part('weapons')])).toEqual([]);
  });
});
