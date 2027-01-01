import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { boardSession } from '../../../testing/board-session';
import { floor } from '../../../testing/pixi-board';
import { BoardStore } from '../board.store';
import { withFloors } from '../board-state';
import { FloorCommands } from './floor-commands';

describe('FloorCommands', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  async function setup() {
    const session = await boardSession();
    const store = TestBed.inject(BoardStore);
    const [planks, grass] = [
      floor({ id: 'f1', stackOrder: 1 }),
      floor({ id: 'f2', stackOrder: 2 }),
    ];
    store.board.update((board) => withFloors(board!, 'm1', () => [planks, grass]));
    const shown = () => session.shownMap().floors!.map((f) => f.id);
    return { ...session, floors: TestBed.inject(FloorCommands), planks, shown };
  }

  it('sends a new floor to the map shown, or the one it was drawn on, which shows it once the server has it', async () => {
    const { floors, sent, shown } = await setup();
    const { stackOrder: _stackOrder, ...added } = floor({ id: 'f3' });
    floors.addFloor(added);
    floors.addFloor(added, 'm2');
    expect(sent).toEqual([
      { destination: 'map/m1/floor/add', body: added },
      { destination: 'map/m2/floor/add', body: added },
    ]);
    expect(shown()).toEqual(['f1', 'f2']);
  });

  it('shows a change at once, and sends it without its place in the stack', async () => {
    const { floors, last, shownMap, planks } = await setup();
    floors.updateFloor({ ...planks, name: 'Deck' });
    expect(shownMap().floors![0]).toMatchObject({ id: 'f1', name: 'Deck', stackOrder: 1 });
    const { stackOrder: _stackOrder, ...values } = { ...planks, name: 'Deck' };
    expect(last()).toEqual({ destination: 'map/m1/floor/update', body: values });
    floors.updateFloor({ ...planks, name: 'Deck' }, 'm2');
    expect(last()).toEqual({ destination: 'map/m2/floor/update', body: values });
  });

  it('restacks and removes at once', async () => {
    const { floors, last, shown } = await setup();
    floors.reorderFloors(['f1', 'f2']);
    expect(shown()).toEqual(['f2', 'f1']);
    expect(last()).toEqual({
      destination: 'map/m1/floor/reorder',
      body: { floorIds: ['f1', 'f2'] },
    });

    floors.removeFloor('f2', 'u1');
    expect(shown()).toEqual(['f1']);
    expect(last()).toEqual({
      destination: 'map/m1/floor/remove',
      body: { floorId: 'f2', undoId: 'u1' },
    });
  });
});
