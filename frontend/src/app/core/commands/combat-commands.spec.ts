import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boardSession } from '../../../testing/board-session';
import { CombatCommands } from './combat-commands';

describe('CombatCommands', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('runs the fight of the map shown', async () => {
    const { sent } = await boardSession();
    const combat = TestBed.inject(CombatCommands);

    combat.start([{ tokenIds: ['orc'] }, { tokenIds: [], label: 'Lair', value: 20 }]);
    combat.roll(['e1']);
    combat.rollTheRest();
    combat.setValue('e1', 12);
    combat.begin();
    combat.next('e1');
    combat.previous();
    combat.newRound();
    combat.end();

    expect(sent).toEqual([
      {
        destination: 'map/m1/combat/start',
        body: { entries: [{ tokenIds: ['orc'] }, { tokenIds: [], label: 'Lair', value: 20 }] },
      },
      { destination: 'map/m1/combat/roll', body: { entryIds: ['e1'] } },
      { destination: 'map/m1/combat/roll', body: { rest: true } },
      { destination: 'map/m1/combat/value', body: { entryId: 'e1', value: 12 } },
      { destination: 'map/m1/combat/begin', body: {} },
      { destination: 'map/m1/combat/next', body: { entryId: 'e1' } },
      { destination: 'map/m1/combat/previous', body: {} },
      { destination: 'map/m1/combat/new-round', body: {} },
      { destination: 'map/m1/combat/end', body: {} },
    ]);
  });

  it('changes the order: moves, holds, acts now, joins, leaves, groups and splits', async () => {
    const { sent } = await boardSession();
    const combat = TestBed.inject(CombatCommands);

    combat.move('e2', 'e1');
    combat.move('e2', null);
    combat.hold('e1');
    combat.actNow('e1', true);
    combat.add([{ tokenIds: ['rat'] }]);
    combat.remove('e3');
    combat.group(['e1', 'e2']);
    combat.split('e1', ['orc']);

    expect(sent).toEqual([
      { destination: 'map/m1/combat/move', body: { entryId: 'e2', before: 'e1' } },
      { destination: 'map/m1/combat/move', body: { entryId: 'e2', before: null } },
      { destination: 'map/m1/combat/hold', body: { entryId: 'e1' } },
      { destination: 'map/m1/combat/act-now', body: { entryId: 'e1', after: true } },
      { destination: 'map/m1/combat/add', body: { entries: [{ tokenIds: ['rat'] }] } },
      { destination: 'map/m1/combat/remove', body: { entryId: 'e3' } },
      { destination: 'map/m1/combat/group', body: { entryIds: ['e1', 'e2'] } },
      { destination: 'map/m1/combat/split', body: { entryId: 'e1', tokenIds: ['orc'] } },
    ]);
  });

  it('waits, chooses a card and keeps one', async () => {
    const { sent } = await boardSession();
    const combat = TestBed.inject(CombatCommands);

    combat.swap('e1', 'e3');
    combat.chooseCard('e2', 53);
    combat.keepCard('e1', true);

    expect(sent).toEqual([
      { destination: 'map/m1/combat/swap', body: { entryId: 'e1', with: 'e3' } },
      { destination: 'map/m1/combat/card', body: { entryId: 'e2', card: 53 } },
      { destination: 'map/m1/combat/keep-card', body: { entryId: 'e1', keep: true } },
    ]);
  });
});
