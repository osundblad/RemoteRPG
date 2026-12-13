import { Campaign } from '../../core/board-state';
import { CharacterSheet, Token } from '../../core/models';

/** The made-up character the designer shows when the GM picks no PC or NPC of the campaign. */
export const SAMPLE_TOKEN: Token = {
  id: 'sample',
  type: 'PC',
  label: 'Sample character',
  description: null,
  x: 0,
  y: 0,
  color: '#5b7cfa',
  ownerParticipantId: null,
  imageId: null,
  visionRadius: 0,
  revealed: true,
  characterId: 'sample',
} as Token;

/**
 * A sheet with something in every part the campaign has: a value for each stat and skill (made-up ones when it has no
 * skills), its hit points full, the first pieces of its gear library on, its derived values shown as a dash, its
 * resources partly spent (a maximum of 3, or 12 for one worked out), and a description. So the designer draws the sheet as it will look, rather than empty boxes.
 */
export function sampleSheet(campaign: Campaign | null): CharacterSheet {
  const skills = (campaign?.skills ?? []).filter((s) => !s.group);
  const hitPoints = campaign?.hitPoints;
  const table = hitPoints?.tables[0];
  const library = campaign?.gear ?? [];
  return {
    characterId: SAMPLE_TOKEN.characterId!,
    tokenIds: [SAMPLE_TOKEN.id],
    stats: (campaign?.stats ?? [])
      .filter((s) => s.id)
      .map((s, i) => ({ statId: s.id!, value: 10 + ((i * 3) % 8) })),
    skills: (skills.length ? skills.map((s) => s.name) : ['Climb', 'Swim', 'Spot hidden']).map(
      (name, i) => ({ name, value: 30 + ((i * 13) % 50) }),
    ),
    total: hitPoints?.enabled && hitPoints.totalHpUsed ? { max: 12, current: 12 } : null,
    locations:
      hitPoints?.enabled && hitPoints.hitLocationsUsed && table
        ? table.locations
            .filter((l) => l.id)
            .map((l) => ({ locationId: l.id!, max: 4, current: 4 }))
        : [],
    tableId: table?.id ?? null,
    gear: [
      ...library.filter((g) => !g.weapon).slice(0, 3),
      ...library.filter((g) => g.weapon).slice(0, 2),
    ].map((g, i) => ({ ...g, id: g.id ?? `sample-gear-${i}`, active: true })),
    description: 'A made-up character, to show what the sheets of the campaign look like.',
    values: (campaign?.derivedValues ?? []).map((v) => ({
      name: v.name,
      section: v.section,
      value: '–',
    })),
    resources: (campaign?.resources ?? [])
      .filter((r) => r.id)
      .map((r) => {
        const max = r.max ?? (r.formula ? 12 : r.ownMax ? 3 : null);
        return { id: r.id!, name: r.name, current: max === null ? 7 : Math.ceil(max / 2), max };
      }),
    // every field with a value, its first choice or a word, so the designer shows where it goes
    fields: Object.fromEntries(
      (campaign?.fields ?? []).map((f) => [f.key, f.choices?.[0] ?? 'Text']),
    ),
  } as CharacterSheet;
}
