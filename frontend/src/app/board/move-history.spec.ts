import { describe, expect, it } from 'vitest';
import { MoveHistory, Placement } from './move-history';

const at = (x: number, y: number, extra: Partial<Placement> = {}): Placement => ({
  kind: 'token',
  id: 'orc',
  mapId: 'm1',
  x,
  y,
  rotation: 0,
  ...extra,
});

describe('MoveHistory', () => {
  it('goes back to where a drag began, however many moves it sent', () => {
    const history = new MoveHistory();
    history.moving(at(0, 0));
    history.moving(at(10, 0));
    history.moving(at(20, 0));
    history.moved(at(30, 0));

    expect(history.undo('m1')).toEqual(at(0, 0));
    expect(history.undo('m1')).toBeNull();
  });

  it('undoes the newest move first, a turn as well as a move', () => {
    const history = new MoveHistory();
    history.moving(at(0, 0));
    history.moved(at(70, 0));
    history.moving(at(5, 5, { kind: 'object', id: 'chest' }));
    history.moved(at(5, 5, { kind: 'object', id: 'chest', rotation: 90 }));

    expect(history.undo('m1')).toEqual(at(5, 5, { kind: 'object', id: 'chest' }));
    expect(history.undo('m1')).toEqual(at(0, 0));
  });

  it('keeps nothing for a drag that ends where it began', () => {
    const history = new MoveHistory();
    history.moving(at(0, 0));
    history.moved(at(0, 0));
    expect(history.undo('m1')).toBeNull();
  });

  it('undoes only the moves made on the map asked for, keeping the others', () => {
    const history = new MoveHistory();
    history.moving(at(0, 0));
    history.moved(at(70, 0));
    history.moving(at(1, 1, { mapId: 'm2' }));
    history.moved(at(2, 2, { mapId: 'm2' }));

    expect(history.undo('m1')).toEqual(at(0, 0));
    expect(history.undo('m1')).toBeNull();
    expect(history.undo('m2')).toEqual(at(1, 1, { mapId: 'm2' }));
  });

  it('keeps the last 20 moves', () => {
    const history = new MoveHistory();
    for (let i = 0; i < 25; i++) {
      history.moving(at(i, 0));
      history.moved(at(i + 100, 0));
    }
    const undone: number[] = [];
    for (let p = history.undo('m1'); p; p = history.undo('m1')) {
      undone.push(p.x);
    }
    expect(undone).toHaveLength(20);
    expect(undone[0]).toBe(24);
    expect(undone.at(-1)).toBe(5);
  });
});
