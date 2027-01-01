import { describe, expect, it } from 'vitest';
import { travelMap, travelParty } from '../../testing/travel-map';
import type { MapState, Token, TravelParty } from '../core/models';
import { goingAlong } from './going-along';

const who = (label: string, type: 'PC' | 'NPC', fields: Partial<Token> = {}): Token =>
  ({
    ...{ id: `t-${label}`, label, type, characterId: label, ownerParticipantId: null },
    ...fields,
  }) as Token;
const down = { wounds: [{ name: 'Total HP', down: true, currentHp: 0, maxHp: 8 }] };
const hurt = { wounds: [{ name: 'Total HP', down: false, currentHp: 2, maxHp: 8 }] };

const first = travelParty({ hex: 4 });
const patrol = travelParty({
  ...{ id: 'patrol', kind: 'NPC', name: 'Orc patrol', hex: 4 },
  members: ['Orc 2', 'Orc 10', 'Orc 1'],
});

function along({
  kept = [] as Token[],
  there = [] as Token[],
  parties = [first, patrol] as TravelParty[],
  party = first,
  hex = 4 as number | null,
  totalHp = true,
  to = {} as Partial<MapState>,
} = {}) {
  const ari = who('Ari', 'PC', { ownerParticipantId: 'p1' });
  const from = { id: 'land', tokens: kept, travel: { ...travelMap(), parties } };
  const mill = { id: 'mill', tokens: there, ...to } as MapState;
  const other = { id: 'town', tokens: [ari, who('Stranger', 'NPC')] };
  const maps = [from, mill, other] as unknown as MapState[];
  return goingAlong(maps, maps[0], mill, { party, hex }, totalHp).map((one) => [
    one.party.id,
    one.people.map(({ label }) => label),
    one.of,
  ]);
}

const orcs = [who('Orc 10', 'NPC'), who('Orc 2', 'NPC'), who('Orc 1', 'NPC', down)];

describe('who can come along to a map', () => {
  it('is the party, its NPCs last, and those of a patrol in the same hex', () => {
    const kept = [who('Tor', 'NPC'), who('Bo', 'PC'), ...orcs];
    expect(along({ kept })).toEqual([
      [first.id, ['Ari', 'Bo', 'Tor'], 3],
      ['patrol', ['Orc 2', 'Orc 10'], 3],
    ]);
  });

  it('is nobody who is there already, and no party of which nobody is left', () => {
    const there = [who('Ari', 'PC', { id: 'other' }), who('Orc 2', 'NPC', { id: 'another' })];
    expect(along({ kept: orcs, there })).toEqual([['patrol', ['Orc 10'], 3]]);
  });

  it('is no patrol elsewhere, or on no hex', () => {
    expect(along({ kept: orcs, hex: 5 })).toEqual([[first.id, ['Ari'], 1]]);
    const lost = { ...patrol, hex: null };
    expect(along({ kept: orcs, hex: null, parties: [first, lost] })).toHaveLength(1);
  });

  it('is a PC at 0 hit points, but no NPC, while the campaign keeps Total HP', () => {
    const kept = [who('Bo', 'PC', down), who('Tor', 'NPC', down), who('Una', 'NPC', hurt)];
    expect(along({ kept })).toEqual([[first.id, ['Ari', 'Bo', 'Una'], 4]]);
    expect(along({ kept, totalHp: false })[0][1]).toEqual(['Ari', 'Bo', 'Tor', 'Una']);
  });

  it('is nobody on another travel map', () => {
    expect(along({ to: { travel: travelMap() } })).toEqual([]);
  });
});
