import { describe, expect, it } from 'vitest';
import { Campaign } from '../../core/board-state';
import { sampleSheet, SAMPLE_TOKEN } from './sample-sheet';

describe('sampleSheet', () => {
  it('has something in every part the campaign has', () => {
    const sheet = sampleSheet({
      stats: [{ id: 's1', name: 'Strength', abbreviation: 'STR' }],
      skills: [
        { id: 'g', name: 'Combat', group: true },
        { id: 'k', name: 'Sword', group: false },
      ],
      hitPoints: {
        enabled: true,
        totalHpUsed: true,
        hitLocationsUsed: true,
        locationsReduceTotal: false,
        tables: [
          {
            id: 't',
            name: 'Humanoid',
            rolls: [{ name: 'Melee', die: 20 }],
            totalBox: null,
            locations: [
              { id: 'l', number: 1, name: 'Head', rolls: [{ from: 1, to: 20 }], box: null },
            ],
          },
        ],
      },
      gear: [
        { id: 'a', name: 'Armor', armor: [], stats: [], skills: [] },
        { id: 'w', name: 'Sword', armor: [], stats: [], skills: [], weapon: true },
      ],
      derivedValues: [{ name: 'Bonus', section: 'stats', formula: '1' }],
      resources: [
        { id: 'b', name: 'Bennies', max: 3 },
        { id: 'mp', name: 'Magic points', max: null, formula: '$POW' },
        { id: 'sl', name: 'Spell slots', max: null, formula: null, ownMax: true },
        { id: 'a', name: 'Arrows', max: null, formula: null, ownMax: false },
        { id: null, name: 'Unsaved', max: 3 },
      ],
    } as unknown as Campaign);

    expect(sheet.tokenIds).toEqual([SAMPLE_TOKEN.id]);
    expect(sheet.stats).toEqual([{ statId: 's1', value: 10 }]);
    expect(sheet.skills.map((s) => s.name)).toEqual(['Sword']);
    expect(sheet.total).toEqual({ max: 12, current: 12 });
    expect(sheet.locations).toEqual([{ locationId: 'l', max: 4, current: 4 }]);
    expect(sheet.gear?.map((g) => [g.name, g.active])).toEqual([
      ['Armor', true],
      ['Sword', true],
    ]);
    expect(sheet.values).toEqual([{ name: 'Bonus', section: 'stats', value: '–' }]);
    expect(sheet.resources).toEqual([
      { id: 'b', name: 'Bennies', current: 2, max: 3 },
      { id: 'mp', name: 'Magic points', current: 6, max: 12 },
      { id: 'sl', name: 'Spell slots', current: 2, max: 3 },
      { id: 'a', name: 'Arrows', current: 7, max: null },
    ]);
  });

  it('makes skills up for a campaign without any, and has no hit points when it does not track them', () => {
    const sheet = sampleSheet(null);
    expect(sheet.skills.length).toBeGreaterThan(0);
    expect(sheet.total).toBeNull();
    expect(sheet.locations).toEqual([]);
  });
});
