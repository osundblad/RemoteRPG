import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boardSession } from '../../../testing/board-session';
import { mapObject } from '../../../testing/pixi-board';
import { AddObjectCommand, MapObject } from '../models';
import { objectCommand, ObjectCommands } from './object-commands';

const crate = mapObject({ id: 'o1', name: 'Crate', description: 'Old.', rotation: 30 });

describe('objectCommand', () => {
  it('keeps every field of the object but the ones changed', () => {
    expect(objectCommand(crate, { revealed: false })).toEqual({
      objectId: 'o1',
      name: 'Crate',
      imageId: crate.imageId,
      width: crate.width,
      height: crate.height,
      playersCanMove: crate.playersCanMove,
      locked: crate.locked,
      revealed: false,
      blocksVision: crate.blocksVision,
      round: crate.round,
      color: crate.color,
      description: 'Old.',
      visionLimit: crate.visionLimit,
      opacity: crate.opacity,
      overheadImageId: crate.overheadImageId,
      light: null,
    });
  });

  it('sends an object without a name or description with empty ones', () => {
    const command = objectCommand(
      { ...crate, name: null, description: null } as unknown as MapObject,
      {},
    );
    expect([command.name, command.description]).toEqual(['', '']);
  });
});

describe('ObjectCommands', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('adds an object to the map shown or the one given, and duplicates or pastes one', async () => {
    const { sent } = await boardSession();
    const objects = TestBed.inject(ObjectCommands);
    const add = { name: 'Chair' } as AddObjectCommand;

    objects.addObject(add);
    objects.addObject(add, 'm2');
    objects.duplicateObject('chest');
    objects.duplicateObject('chest', 'copy');
    objects.duplicateObject('chest', 'pasted', { x: 350, y: 420, fromMapId: 'm2' });

    expect(sent).toEqual([
      { destination: 'map/m1/object/add', body: add },
      { destination: 'map/m2/object/add', body: add },
      { destination: 'map/m1/object/duplicate', body: { objectId: 'chest' } },
      { destination: 'map/m1/object/duplicate', body: { objectId: 'chest', copyId: 'copy' } },
      {
        destination: 'map/m1/object/duplicate',
        body: { objectId: 'chest', copyId: 'pasted', x: 350, y: 420, fromMapId: 'm2' },
      },
    ]);
  });

  it('shows a change to an object at once, before the server confirms it', async () => {
    const { last, shownMap } = await boardSession();
    const chest = shownMap().objects[0];
    const command = objectCommand(chest, { name: 'Coffer', revealed: false });

    TestBed.inject(ObjectCommands).updateObject(command);

    expect(shownMap().objects[0]).toMatchObject({ id: 'chest', name: 'Coffer', revealed: false });
    expect(last()).toEqual({ destination: 'map/m1/object/update', body: command });
    TestBed.inject(ObjectCommands).updateObject(command, 'm2');
    expect(last()).toEqual({ destination: 'map/m2/object/update', body: command });
  });

  it('puts only where an object ends up into the board', async () => {
    const { sent, shownMap } = await boardSession();
    const objects = TestBed.inject(ObjectCommands);

    objects.moveObject('chest', 280, 70, 0, false);
    expect(shownMap().objects[0]).toMatchObject({ x: 210 });
    objects.moveObject('chest', 350, 140, 45, true);

    expect(shownMap().objects[0]).toMatchObject({ x: 350, y: 140, rotation: 45 });
    expect(sent.map((c) => (c.body as { done: boolean }).done)).toEqual([false, true]);
  });

  it('settles a drag on the map it was made on, after another map is shown', async () => {
    const { sent, store } = await boardSession();
    const objects = TestBed.inject(ObjectCommands);
    store.selectMap('m2');

    objects.moveObject('chest', 350, 140, 45, true, 'm1');

    const chest = store.board()!.maps.find((m) => m.id === 'm1')!.objects[0];
    expect(chest).toMatchObject({ x: 350, y: 140, rotation: 45 });
    expect(sent.map((c) => c.destination)).toEqual(['map/m1/object/move']);
  });

  it('restacks and removes objects at once', async () => {
    const { store, sent, shownMap } = await boardSession();
    const objects = TestBed.inject(ObjectCommands);
    store.board.update((board) => ({
      ...board!,
      maps: board!.maps.map((m) =>
        m.id === 'm1' ? { ...m, objects: [...m.objects, { ...m.objects[0], id: 'crate' }] } : m,
      ),
    }));

    objects.reorderObjects(['crate', 'chest']);
    const order = shownMap().objects.map((o) => [o.id, o.stackOrder]);
    objects.removeObject('crate', 'u1');

    expect(order).toEqual(
      expect.arrayContaining([
        ['crate', 2],
        ['chest', 1],
      ]),
    );
    expect(shownMap().objects.map((o) => o.id)).toEqual(['chest']);
    expect(sent).toEqual([
      { destination: 'map/m1/object/reorder', body: { objectIds: ['crate', 'chest'] } },
      { destination: 'map/m1/object/remove', body: { objectId: 'crate', undoId: 'u1' } },
    ]);
  });

  it('imports the objects of a file onto the map shown, giving those it added, with their places', async () => {
    const objects = [
      { id: 'o1', x: 70, y: 140 },
      { id: 'o2', x: 140, y: 140 },
    ];
    const importObjects = vi.fn(() => of({ added: 2, objects }));
    await boardSession({ api: { importObjects } });
    const file = new File(['zip'], 'objects.zip');

    const added = await TestBed.inject(ObjectCommands).importObjects(file, 70, 140, true);

    expect(added).toEqual(objects);
    expect(importObjects).toHaveBeenCalledWith('s1', 'm1', file, 70, 140, true);
  });

  it('imports the objects onto the map given, whichever is shown', async () => {
    const importObjects = vi.fn(() => of({ added: 0, objects: [] }));
    await boardSession({ api: { importObjects } });
    const file = new File(['zip'], 'objects.zip');

    await TestBed.inject(ObjectCommands).importObjects(file, 0, 0, true, 'm2');

    expect(importObjects).toHaveBeenCalledWith('s1', 'm2', file, 0, 0, true);
  });
});
