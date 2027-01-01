import { describe, expect, it } from 'vitest';
import { travelMap, travelParty } from '../../testing/travel-map';
import type { Token } from '../core/models';
import {
  caughtUp,
  partyOf,
  peopleIn,
  withAdded,
  withJoined,
  withParties,
  withRemoved,
} from './parties';

const first = travelParty({ hex: 1 });
const scouts = travelParty({ id: 'scouts', name: 'Scouts', members: ['ari', 'bo'], behind: 60 });
const patrol = travelParty({ id: 'patrol', kind: 'NPC', name: 'Patrol' });

describe('who is in a party', () => {
  const travel = { ...travelMap(), parties: [first, scouts, patrol] };
  const pcs = ['ari', 'cia', null].map((characterId) => ({ characterId }) as Token);

  it('is the first for those in no other', () => {
    expect(partyOf(travel, { characterId: 'ari' })).toBe(scouts);
    expect(partyOf(travel, { characterId: 'cia' })).toBe(first);
    expect(partyOf(travel, { characterId: null })).toBe(first);
    expect(peopleIn(travel, scouts, pcs)).toEqual([pcs[0]]);
    expect(peopleIn(travel, first, pcs)).toEqual([pcs[1], pcs[2]]);
    expect(peopleIn(travel, patrol, pcs)).toEqual([]);
  });

  it('is known to the players by whose the PCs are', () => {
    const told = { ...scouts, members: [], players: ['alice'] };
    const theirs = { ...travel, parties: [{ ...first, players: [] }, told] };
    const pc = (ownerParticipantId: string) => ({ characterId: null, ownerParticipantId });
    expect(partyOf(theirs, pc('alice'))).toBe(told);
    expect(partyOf(theirs, pc('bob')).id).toBe(first.id);
  });

  it('is known to the players by the token of somebody kept on the travel map', () => {
    const told = { ...scouts, members: [], players: ['alice'], tokens: ['t-bo'] };
    const theirs = { ...travel, parties: [{ ...first, players: [], tokens: [] }, told] };
    const token = (id: string) => ({ id, characterId: null, ownerParticipantId: 'alice' }) as Token;
    const kept = [token('t-bo'), token('t-cia')];
    expect(partyOf(theirs, kept[0], kept)).toBe(told);
    expect(partyOf(theirs, kept[1], kept).id).toBe(first.id); // though Alice has another in the scouts
    expect(partyOf(theirs, token('elsewhere'), kept)).toBe(told);
    expect(peopleIn(theirs, told, kept, kept)).toEqual([kept[0]]);
  });

  it('is told of one party at a time', () => {
    const rear = travelParty({ id: 'rear', members: ['bo'] });
    const added = withAdded([first, scouts], rear);
    expect(added.map(({ members }) => members)).toEqual([[], ['ari'], ['bo']]);
    const joined = withJoined(added, ['ari'], 'rear');
    expect(joined.map(({ members }) => members)).toEqual([[], [], ['bo', 'ari']]);
    expect(withJoined(joined, ['bo'], 'm1').map(({ members }) => members)).toEqual([
      [],
      [],
      ['ari'],
    ]);
  });
});

describe('how far the parties are behind', () => {
  it('is nothing for the one furthest on', () => {
    const late = [{ ...first, behind: 100 }, scouts, patrol];
    expect(caughtUp(late).map(({ behind }) => behind)).toEqual([40, 0, 0]);
    expect(caughtUp([first, scouts])).toEqual([first, scouts]);
  });

  it('is as little for the first as for the one whose PCs joined it', () => {
    const late = [
      { ...first, behind: 60 },
      { ...scouts, behind: 0 },
    ];
    expect(withRemoved(late, 'scouts')).toEqual([first]);
    const alone = withRemoved([{ ...first, behind: 60 }, scouts, { ...patrol }], 'patrol');
    expect(alone.map(({ behind }) => behind)).toEqual([0, 0]);
  });
});

it('puts changed parties where they were, and new ones last', () => {
  const placed = { ...first, hex: 9 };
  expect(withParties([first, scouts], [patrol, placed])).toEqual([placed, scouts, patrol]);
});
