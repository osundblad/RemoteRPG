import { describe, expect, it } from 'vitest';
import { centerKeys, centerTitle } from './center-hint';

describe('the centre hint of a row', () => {
  it('names a click, the double-click and the key that centre the map on it', () => {
    expect(centerTitle('Goblin 2', 'c')).toBe(
      'Select Goblin 2; double-click or press C to centre the map on it',
    );
    expect(centerKeys('c')).toBe('C');
  });

  it('leaves the key out when it is unset', () => {
    expect(centerTitle('Chest', '')).toBe('Select Chest; double-click to centre the map on it');
    expect(centerKeys('')).toBeNull();
  });
});
