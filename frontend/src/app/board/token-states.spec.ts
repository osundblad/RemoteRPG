import { describe, expect, it } from 'vitest';
import { CampaignState, Participant } from '../core/models';
import { token } from '../../testing/pixi-board';
import { controllerName, shownStates, turnsLeftText } from './token-states';

function state(id: string | null, name: string, icon: string): CampaignState {
  return { id, name, icon, hasDuration: true, mayAct: true };
}

const campaignStates = [
  state('s1', 'Bleeding', 'bleeding'),
  state('s2', 'Odd', 'no-such-icon'),
  state(null, 'Unsaved', 'bleeding'),
  state('s3', 'Prone', 'prone'),
];

describe('shownStates', () => {
  const orc = token({
    id: 'orc',
    states: [
      { stateId: 's2', turnsLeft: null },
      { stateId: 's1', turnsLeft: 2 },
      { stateId: 'gone', turnsLeft: 1 },
    ],
  });

  it('lists the token’s states in the campaign’s order, with their icons and turns left', () => {
    expect(shownStates(orc, campaignStates, true)).toEqual([
      { id: 's1', name: 'Bleeding', icon: 'state-bleeding', turnsLeft: 2 },
      { id: 's2', name: 'Odd', icon: 'state-stunned', turnsLeft: null },
    ]);
  });

  it('leaves out the turns left when the viewer is not told them', () => {
    expect(shownStates(orc, campaignStates, false).map((s) => s.turnsLeft)).toEqual([null, null]);
  });
});

describe('controllerName', () => {
  const alice = { id: 'p1', displayName: 'Alice' } as Participant;

  it('names the GM, the player in control, or a player who left', () => {
    expect(controllerName(token({ id: 'orc' }), [alice])).toBe('GM');
    expect(controllerName(token({ id: 'pc', ownerParticipantId: 'p1' }), [alice])).toBe('Alice');
    expect(controllerName(token({ id: 'pc', ownerParticipantId: 'p9' }), [alice])).toBe(
      'Player who left',
    );
  });
});

describe('turnsLeftText', () => {
  it('says turn or turns', () => {
    expect(turnsLeftText(1)).toBe('1 turn left');
    expect(turnsLeftText(3)).toBe('3 turns left');
  });
});
