import { describe, expect, it } from 'vitest';
import { BUILT_IN_LIMITS } from '../../core/limits';
import { refusalOf } from './limit-refusals';
import { LimitKey } from './limit-texts';

describe('refusalOf', () => {
  it.each<[LimitKey, number, string]>([
    ['tokensPerMap', 200, 'This map has 200 tokens, the most it can have'],
    ['mapsPerCampaign', 1, 'This campaign has 1 map, the most it can have'],
    ['tokensPerPlayer', 5, 'You have 5 tokens on this map, the most you can have'],
    ['labelsInLibrary', 9, 'The library has 9 labels, the most it can have. Delete one first'],
    [
      'projectsPerUser',
      100,
      'You have 100 table projects, the most you can have. Delete one first',
    ],
    [
      'formsPerProject',
      1000,
      'This project has 1000 forms and hit location tables, the most it can have',
    ],
    [
      'projectBytes',
      20,
      "This project's tables and forms can be at most 20 MB together, and this would make them 21.3 MB. Delete some, or put some in another project",
    ],
    [
      'campaignTableBytes',
      20,
      "The tables of a campaign's projects can be at most 20 MB together, and these are 21.3 MB. Remove a project, or use smaller ones",
    ],
    ['tokenNameLength', 30, 'Token label can be at most 30 characters'],
    ['partyNameLength', 30, "The party's name can be at most 30 characters"],
    ['travelMapHexes', 40, 'A travel map can be at most 40 hexes across and down'],
    ['creatureFormLength', 1000, 'The form of Troll can be at most 1000 characters'],
    ['playerPictureBytes', 5, 'A picture can be at most 5 MB'],
    [
      'lightsTimesDarkness',
      1000,
      'This map has 32 lights and 31 areas of darkness. Remove some of either to add more',
    ],
  ])('says for %s at %i what people are told', (key, most, said) => {
    expect(refusalOf(key, most)).toBe(said);
  });

  it('has a whole sentence for every limit', () => {
    for (const key of Object.keys(BUILT_IN_LIMITS) as LimitKey[]) {
      expect(refusalOf(key, 100), key).toMatch(/^[A-Z][^{}]*\b(100|10)\b[^{}]*$/);
      expect(refusalOf(key, 100), key).not.toMatch(/null|undefined/);
    }
  });
});
