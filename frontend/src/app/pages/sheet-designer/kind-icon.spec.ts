import { describe, expect, it } from 'vitest';
import { column, divider, part, row, spacer, text } from '../../core/sheet-layout';
import { nodeIcon, partIcon } from './kind-icon';

describe('kind icons', () => {
  it('shows a part by what it shows, else as a section', () => {
    expect(
      [
        'skills:Combat',
        'stat:STR',
        'VALUE:Move',
        'hp:total',
        'field:ras',
        'resource:Mana',
        'stats',
        'resources',
      ].map(partIcon),
    ).toEqual(['skills', 'stat', 'sigma', 'heart', 'tag', 'pips', 'section', 'section']);
  });

  it('shows a box by its direction, the sheet itself as a sheet, and the rest by their kind', () => {
    expect(nodeIcon(row([], { id: 'r' }), 'sheet')).toBe('row-box');
    expect(nodeIcon(column([], { id: 'c' }), 'sheet')).toBe('column-box');
    expect(nodeIcon(column([], { id: 'sheet' }), 'sheet')).toBe('sheet');
    expect(nodeIcon(part('stat:STR'))).toBe('stat');
    expect(nodeIcon(text('Hi'))).toBe('text');
    expect(nodeIcon(spacer())).toBe('spacer');
    expect(nodeIcon(divider())).toBe('divider');
  });
});
