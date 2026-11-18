import { afterEach, describe, expect, it } from 'vitest';
import { loadShownMap, saveShownMap } from './shown-map';

describe('shown map', () => {
  afterEach(() => localStorage.clear());

  it('remembers the map shown per campaign, for every tab of the browser', () => {
    saveShownMap('c1', 'm2');
    saveShownMap('c2', 'm7');
    saveShownMap('c1', 'm3');
    expect(loadShownMap('c1')).toBe('m3');
    expect(loadShownMap('c2')).toBe('m7');
  });

  it('knows no map for a campaign not shown yet, or when the stored value is unreadable', () => {
    expect(loadShownMap('c1')).toBeNull();
    localStorage.setItem('rrpg.shownMaps', 'not json');
    expect(loadShownMap('c1')).toBeNull();
    localStorage.setItem('rrpg.shownMaps', '["m1"]');
    expect(loadShownMap('0')).toBeNull();
  });
});
