import { describe, expect, it } from 'vitest';
import { Placement, UndoHistory, UndoStep } from './undo-history';

const at = (x: number, y: number, extra: Partial<Placement> = {}): Placement => ({
  kind: 'token',
  id: 'orc',
  mapId: 'm1',
  x,
  y,
  rotation: 0,
  ...extra,
});

const moveBackTo = (...placements: Placement[]): UndoStep => ({
  kind: 'move',
  mapId: placements[0].mapId,
  placements,
});

describe('UndoHistory', () => {
  it('goes back to where a drag began, however many moves it sent', () => {
    const history = new UndoHistory();
    history.moving(at(0, 0));
    history.moving(at(10, 0));
    history.moving(at(20, 0));
    history.moved(at(30, 0));

    expect(history.undo('m1')).toEqual(moveBackTo(at(0, 0)));
    expect(history.undo('m1')).toBeNull();
  });

  it('makes one step of objects dragged together, leaving out those that did not move', () => {
    const history = new UndoHistory();
    const crate = (x: number) => at(x, 0, { kind: 'object', id: 'crate' });
    const barrel = (x: number) => at(x, 50, { kind: 'object', id: 'barrel' });
    const chest = (x: number) => at(x, 90, { kind: 'object', id: 'chest' });
    history.moving(crate(0));
    history.moving(barrel(10));
    history.moving(chest(20));
    history.moved([crate(30), barrel(40), chest(20)]);

    expect(history.undo('m1')).toEqual(moveBackTo(crate(0), barrel(10)));
    expect(history.undo('m1')).toBeNull();
  });

  it('keeps nothing for a drag that ends where it began', () => {
    const history = new UndoHistory();
    history.moving(at(0, 0));
    history.moved(at(0, 0));
    expect(history.undo('m1')).toBeNull();
  });

  it('undoes the newest step first, whatever kind it is', () => {
    const history = new UndoHistory();
    history.moving(at(0, 0));
    history.moved(at(70, 0));
    const drawn: UndoStep = { kind: 'erase-strokes', mapId: 'm1', ids: ['s1'] };
    history.push(drawn);
    const deleted: UndoStep = { kind: 'restore', mapId: 'm1', undoId: 'u1', label: 'Orc deleted' };
    history.push(deleted);

    expect(history.undo('m1')).toBe(deleted);
    expect(history.undo('m1')).toBe(drawn);
    expect(history.undo('m1')).toEqual(moveBackTo(at(0, 0)));
  });

  it('keeps one step for deletions under the same undo id, as the server puts them back together', () => {
    const history = new UndoHistory();
    history.push({ kind: 'restore', mapId: 'm1', undoId: 'sweep', label: 'Erased' });
    history.push({ kind: 'restore', mapId: 'm1', undoId: 'sweep', label: 'Erased' });
    history.push({ kind: 'restore', mapId: 'm1', undoId: 'other', label: 'Erased' });

    expect(history.undo('m1')).toMatchObject({ undoId: 'other' });
    expect(history.undo('m1')).toMatchObject({ undoId: 'sweep' });
    expect(history.undo('m1')).toBeNull();
  });

  it('undoes only the steps done on the map asked for, keeping the others', () => {
    const history = new UndoHistory();
    history.push({ kind: 'remove-walls', mapId: 'm1', ids: ['w1'] });
    history.push({ kind: 'remove-walls', mapId: 'm2', ids: ['w2'] });

    expect(history.undo('m1')).toMatchObject({ ids: ['w1'] });
    expect(history.undo('m1')).toBeNull();
    expect(history.undo('m2')).toMatchObject({ ids: ['w2'] });
  });

  it('gives up a step undone out of turn, once', () => {
    const history = new UndoHistory();
    const deleted: UndoStep = { kind: 'restore', mapId: 'm1', undoId: 'u1', label: 'Orc deleted' };
    history.push(deleted);
    history.push({ kind: 'erase-strokes', mapId: 'm1', ids: ['s1'] });

    expect(history.take(deleted)).toBe(true);
    expect(history.take(deleted)).toBe(false);
    expect(history.undo('m1')).toMatchObject({ kind: 'erase-strokes' });
    expect(history.undo('m1')).toBeNull();
  });

  it('keeps the last 30 steps', () => {
    const history = new UndoHistory();
    for (let i = 0; i < 35; i++) {
      history.push({ kind: 'erase-strokes', mapId: 'm1', ids: [`s${i}`] });
    }
    const undone: string[] = [];
    for (let step = history.undo('m1'); step; step = history.undo('m1')) {
      undone.push((step as { ids: string[] }).ids[0]);
    }
    expect(undone).toHaveLength(30);
    expect(undone[0]).toBe('s34');
    expect(undone.at(-1)).toBe('s5');
  });
});
