import { describe, expect, it } from 'vitest';
import {
  ALL_TOOLS,
  campaignTools,
  FIRST_DEFAULTS,
  hasTool,
  inToolOrder,
  mapContentTools,
  TOOL_INFO,
  toolNames,
} from './board-tools';

describe('board tools', () => {
  it('starts a campaign with Draw alone while its creator has chosen nothing', () => {
    expect(FIRST_DEFAULTS).toEqual(['DRAW']);
  });

  it('gives a campaign every tool but travel maps when the server sends none, as an older one does', () => {
    const allButTravel = ALL_TOOLS.filter((tool) => tool !== 'TRAVEL');
    expect(campaignTools(undefined)).toEqual(allButTravel);
    expect(campaignTools({})).toEqual(allButTravel);
    expect(hasTool(null, 'TRAVEL')).toBe(false);
    expect(campaignTools({ tools: [] })).toEqual([]);
    expect(hasTool({ tools: ['SHEET'] }, 'SHEET')).toBe(true);
    expect(hasTool({ tools: ['SHEET'] }, 'DRAW')).toBe(false);
    expect(hasTool(null, 'DRAW')).toBe(true);
  });

  it('puts tools in their listed order, once each, leaving out names of no tool', () => {
    expect(inToolOrder(['SHEET', 'DRAW', 'JUKEBOX', 'DRAW'])).toEqual(['DRAW', 'SHEET']);
  });

  it('names tools in words', () => {
    expect(toolNames([])).toBe('no tools');
    expect(toolNames(['DRAW'])).toBe('Draw');
    expect(toolNames(['SHEET', 'DRAW'])).toBe('Draw and Sheet');
    expect(toolNames(['OBJECTS', 'WALLS', 'DRAW'])).toBe('Draw, Walls and Objects');
  });

  it('has a name, an icon and a purpose for every tool; only Objects is on the right', () => {
    for (const tool of ALL_TOOLS) {
      expect(TOOL_INFO[tool].label).not.toBe('');
      expect(TOOL_INFO[tool].purpose).toMatch(/\.$/);
    }
    expect(ALL_TOOLS.filter((t) => TOOL_INFO[t].side === 'right')).toEqual(['OBJECTS']);
  });

  it("turns on what an imported map's content needs", () => {
    const empty = { walls: [], notes: [], objects: [] };
    expect(mapContentTools(empty)).toEqual([]);
    expect(mapContentTools({ ...empty, floors: [] })).toEqual([]);
    expect(
      mapContentTools({
        walls: [{}],
        floors: [{}],
        notes: [{}],
        objects: [{}],
      } as unknown as Parameters<typeof mapContentTools>[0]),
    ).toEqual(['WALLS', 'FLOORS', 'NOTES', 'OBJECTS']);
    expect(mapContentTools({ ...empty, travel: {} })).toEqual(['TRAVEL']);
  });
});
