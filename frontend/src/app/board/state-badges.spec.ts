import { describe, expect, it } from 'vitest';
import { CampaignState, Token } from '../core/models';
import { stateBadges, stateBadgesSignature, statesById } from './state-badges';

const state = (id: string, icon: string): CampaignState => ({
  id,
  name: id,
  icon,
  hasDuration: true,
  mayAct: true,
});

const stunned = state('stunned', 'stun');
const prone = state('prone', 'down');
const byId = statesById([stunned, prone]);

const token = (states: Token['states']): Token => ({ id: 't1', states }) as Token;

describe('statesById', () => {
  it("finds the campaign's states by their id", () => {
    expect(byId.get('prone')).toBe(prone);
    expect(byId.get('stunned')).toBe(stunned);
    expect(byId.get('gone')).toBeUndefined();
  });
});

describe('stateBadges', () => {
  const orc = token([
    { stateId: 'prone', turnsLeft: 2 },
    { stateId: 'stunned', turnsLeft: null },
  ]);

  it('shows the states in the order the token got them, with the turns they have left', () => {
    expect(stateBadges(orc, byId, true, true)).toEqual([
      { state: prone, turnsLeft: 2 },
      { state: stunned, turnsLeft: null },
    ]);
  });

  it('leaves out how many turns are left when the viewer is not told', () => {
    expect(stateBadges(orc, byId, true, false).map((b) => b.turnsLeft)).toEqual([null, null]);
  });

  it('shows none on a map that does not show states', () => {
    expect(stateBadges(orc, byId, false, true)).toEqual([]);
  });

  it('leaves out a state the campaign no longer has', () => {
    const badges = stateBadges(token([{ stateId: 'gone', turnsLeft: 1 }]), byId, true, true);
    expect(badges).toEqual([]);
  });
});

describe('stateBadgesSignature', () => {
  it('changes with the icons and the turns left, so the badges are made again only then', () => {
    const now = stateBadgesSignature([{ state: prone, turnsLeft: 2 }]);
    expect(stateBadgesSignature([{ state: prone, turnsLeft: 2 }])).toBe(now);
    expect(stateBadgesSignature([{ state: prone, turnsLeft: 1 }])).not.toBe(now);
    expect(stateBadgesSignature([{ state: stunned, turnsLeft: 2 }])).not.toBe(now);
    expect(stateBadgesSignature([])).toBe('');
  });
});
