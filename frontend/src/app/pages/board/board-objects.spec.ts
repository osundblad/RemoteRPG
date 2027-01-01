import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { MapObject, MapState } from '../../core/models';
import { NewObject } from '../../board/panels/object-panel';
import { setupBoardCommands as setup } from '../../../testing/board-commands';
import { NoticeService } from '../../ui/notices';

describe('BoardObjects', () => {
  it("puts new objects side by side in the map's objects area", async () => {
    const { objects, store } = setup();

    await objects.addObject({
      name: 'Chair [1-2]',
      image: null,
      imageId: null,
      width: 1,
      height: 1,
      round: false,
      color: '#808080',
      description: 'Creaks',
    } as unknown as NewObject);

    // The objects area is the right half of the bottom two rows.
    expect(store.addObject.mock.calls[0][0].description).toBe('Creaks');
    expect(store.addObject.mock.calls.map(([o]) => [o.name, o.x, o.y])).toEqual([
      ['Chair 1', 15 * 70 + 35, 18 * 70 + 35],
      ['Chair 2', 16 * 70 + 35, 18 * 70 + 35],
    ]);
    expect(
      TestBed.inject(NoticeService)
        .notices()
        .map((n) => n.text),
    ).toEqual(['2 new objects are in the object area.']);
  });

  it('sets an uploaded picture beneath the tokens or over them, keeping the other one', async () => {
    const { objects, store, maps, upload } = setup();
    const house = { id: 'inn', name: 'Inn', imageId: 'inside', overheadImageId: 'roof' };
    maps.update((all) =>
      all.map((m) => (m.id === 'm1' ? ({ ...m, objects: [house] } as unknown as MapState) : m)),
    );
    const file = new File(['x'], 'picture.png');

    const roof = objects.setObjectPicture({ objectId: 'inn', file, overhead: true });
    await upload('new roof');
    await roof;
    const inside = objects.setObjectPicture({ objectId: 'inn', file });
    await upload('new inside');
    await inside;

    expect(store.uploadImage).toHaveBeenCalledWith(file, 'OBJECT');
    expect(
      store.updateObject.mock.calls.map(([c]) => [c.objectId, c.imageId, c.overheadImageId]),
    ).toEqual([
      ['inn', 'inside', 'new roof'],
      ['inn', 'new inside', 'roof'],
    ]);
  });

  it('gives an object its picture though another map is shown once that is uploaded', async () => {
    const { objects, store, maps, shownMap, upload } = setup();
    const inn = { id: 'inn', name: 'Inn', imageId: null, overheadImageId: null };
    maps.update(([m1, m2]) => [{ ...m1, objects: [inn] } as unknown as MapState, m2]);
    const done = objects.setObjectPicture({ objectId: 'inn', file: new File(['x'], 'inn.png') });
    shownMap.set('m2');
    await upload('img');
    await done;
    expect(store.updateObject).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ objectId: 'inn', imageId: 'img' }),
      'm1',
    );
  });

  it('leaves a picture chosen or taken away while another was uploaded', async () => {
    const { objects, store, maps, upload } = setup();
    const inn = { id: 'inn', name: 'Inn', imageId: 'old', overheadImageId: 'roof' };
    maps.update(([m1, m2]) => [{ ...m1, objects: [inn] } as unknown as MapState, m2]);
    const file = new File(['x'], 'inn.png');
    const change = (to: object) =>
      maps.update(([m1, m2]) => [
        { ...m1, objects: [{ ...inn, ...to }] } as unknown as MapState,
        m2,
      ]);

    const inside = objects.setObjectPicture({ objectId: 'inn', file });
    await vi.waitFor(() => expect(store.uploadImage).toHaveBeenCalled());
    objects.setObjectImage({ objectId: 'inn', imageId: 'old' }); // the one it has, chosen again
    await upload('late');
    await inside;
    expect(store.updateObject).toHaveBeenCalledOnce(); // the change alone

    // Another change of the object, or of its other picture, is no choice of this one.
    const roof = objects.setObjectPicture({ objectId: 'inn', file, overhead: true });
    change({ name: 'Old inn' });
    objects.setObjectImage({ objectId: 'inn', imageId: 'chosen' });
    await upload('new roof');
    await roof;
    expect(store.updateObject).toHaveBeenLastCalledWith(
      expect.objectContaining({ overheadImageId: 'new roof' }),
      'm1',
    );
  });

  it('sends no object as a board that is not loaded has it, and says to choose the picture again', async () => {
    const { objects, store, maps, upload } = setup();
    const inn = { id: 'inn', name: 'Inn', imageId: null, overheadImageId: null, revealed: true };
    maps.update(([m1, m2]) => [{ ...m1, objects: [inn] } as unknown as MapState, m2]);
    const done = objects.setObjectPicture({ objectId: 'inn', file: new File(['x'], 'inn.png') });
    store.boardIsCurrent.set(false);
    await upload('img');
    await done;
    expect(store.updateObject).not.toHaveBeenCalled();
    expect(store.latestError()?.text).toContain('Choose the picture again');
  });

  it('puts the original of a picture made smaller where that still is, when asked', async () => {
    const { objects, store, maps, shownMap, upload, lighten } = setup();
    const all = [
      { id: 'inn', name: 'Inn', imageId: 'small', overheadImageId: 'roof' },
      { id: 'barn', name: 'Barn', imageId: null, overheadImageId: 'small' },
      { id: 'well', name: 'Well', imageId: 'stone', overheadImageId: null },
    ];
    maps.update(([m1, m2]) => [{ ...m1, objects: all } as unknown as MapState, m2]);
    const small = new File(['x'], 'inn.jpg');
    lighten.mockResolvedValueOnce(small);
    const done = objects.setObjectPicture({ objectId: 'inn', file: new File(['xxx'], 'inn.png') });
    await upload('small');
    await done;
    expect(store.uploadImage).toHaveBeenCalledWith(small, 'OBJECT');
    store.updateObject.mockClear();

    shownMap.set('m2'); // another map may be shown by then
    const notices = TestBed.inject(NoticeService);
    notices.act(notices.notices()[0].id);
    await upload('original');
    expect(
      store.updateObject.mock.calls.map(([c, map]) => [
        map,
        c.objectId,
        c.imageId,
        c.overheadImageId,
      ]),
    ).toEqual([
      ['m1', 'inn', 'original', 'roof'],
      ['m1', 'barn', null, 'original'],
    ]);
  });

  it("imports a zip's objects in rows from the corner of the objects area", async () => {
    const { objects, store, undo } = setup();
    const file = new File(['x'], 'Forest.objects.zip');

    await objects.importObjects(file);

    expect(store.importObjects).toHaveBeenCalledWith(file, 15 * 70, 18 * 70, true, 'm1');
    // Ctrl+Z takes them away again.
    expect(undo.added).toHaveBeenCalledWith([{ of: 'object', id: 'o1', x: 1085, y: 1295 }], 'm1');
  });

  describe('several objects', () => {
    const object = (id: string, fields: Partial<MapObject> = {}) =>
      ({ id, name: id, x: 0, y: 0, rotation: 0, locked: false, ...fields }) as MapObject;
    const chest = object('chest');
    const rug = object('rug', { locked: true });
    const lamp = object('lamp');

    function withObjects() {
      const made = setup();
      made.maps.update(([m1, m2]) => [{ ...m1, objects: [chest, rug, lamp] }, m2]);
      Object.assign(made.store, {
        duplicateObject: vi.fn(),
        reorderObjects: vi.fn(),
        removeObject: vi.fn(),
        moveObject: vi.fn(),
      });
      return made as typeof made & { store: Record<string, ReturnType<typeof vi.fn>> };
    }

    it('copies them bottom first with ids of its own, and selects the copies', () => {
      const { objects, selection, store } = withObjects();
      objects.duplicateObjects([lamp, chest]);

      const calls = store['duplicateObject'].mock.calls;
      expect(calls.map(([id]) => id)).toEqual(['chest', 'lamp']);
      const copies = calls.map(([, copyId]) => copyId as string);
      expect(new Set(copies).size).toBe(2);
      expect([...selection.selectedObjectIds()]).toEqual(copies);
      expect(selection.selectedObjectId()).toBe(copies[1]);
    });

    it('are copied bottom first and pasted arranged as they were, centered on a point by whole squares', () => {
      const { objects, selection, store, undo, maps } = withObjects();
      const left = { ...chest, x: 105, y: 105 };
      const right = { ...lamp, x: 245, y: 105 };
      maps.update(([m1, m2]) => [{ ...m1, objects: [left, rug, right] }, m2]);
      objects.copyObjects([right, left]);
      // The originals' middle (175, 105) to (500, 400): 325 and 295, as whole squares 350 and 280.
      expect(objects.pasteObjects({ x: 500, y: 400 })).toBe(true);

      const calls = store['duplicateObject'].mock.calls;
      expect(calls.map(([id, , place]) => [id, place])).toEqual([
        ['chest', { x: 105 + 350, y: 105 + 280 }],
        ['lamp', { x: 245 + 350, y: 105 + 280 }],
      ]);
      const copies = calls.map(([, copyId]) => copyId as string);
      expect([...selection.selectedObjectIds()]).toEqual(copies);
      expect(undo.rememberAdded).toHaveBeenCalledExactlyOnceWith('remove-objects', copies);
    });

    it('turn Objects on when pasted in a campaign that has it off', () => {
      const { objects, store, tools } = withObjects();
      objects.copyObjects([chest]);
      objects.pasteObjects({ x: 0, y: 0 });
      expect(store['setTools']).not.toHaveBeenCalled(); // every tool from a server that sends none
      tools.set(['DRAW']);
      objects.pasteObjects({ x: 0, y: 0 });
      expect(store['setTools']).toHaveBeenCalledExactlyOnceWith({ OBJECTS: true });
    });

    it('are pasted on another map from the one they were copied on', () => {
      const { objects, store, shownMap } = withObjects();
      objects.copyObjects([chest]);
      shownMap.set('m2');
      objects.pasteObjects({ x: 0, y: 0 });
      expect(store['duplicateObject']).toHaveBeenCalledExactlyOnceWith(
        'chest',
        expect.any(String),
        {
          x: 0,
          y: 0,
          fromMapId: 'm1',
        },
      );
    });

    it('copy and paste nothing without objects, or for a player', () => {
      const { objects, store } = withObjects();
      expect(objects.pasteObjects({ x: 0, y: 0 })).toBe(false);
      expect(objects.copyObjects([])).toBe(false);
      (store as unknown as { seesAsGm: { set(v: boolean): void } }).seesAsGm.set(false);
      expect(objects.copyObjects([chest])).toBe(false);
      expect(store['duplicateObject']).not.toHaveBeenCalled();
    });

    it('restacks them together, unless they are there already', () => {
      const { objects, store } = withObjects();
      objects.restackObjects([chest, lamp], 'front');
      expect(store['reorderObjects']).toHaveBeenCalledWith(['lamp', 'chest', 'rug']);
      objects.restackObjects([rug, lamp], 'front');
      expect(store['reorderObjects']).toHaveBeenCalledTimes(1);
    });

    it('reveals or hides those not already so', () => {
      const { objects, store } = withObjects();
      const [seen, hidden] = [
        { ...chest, revealed: true },
        { ...rug, revealed: false },
      ];
      const sent = () => store.updateObject.mock.calls.map(([c]) => [c.objectId, c.revealed]);
      objects.revealObjects([seen, hidden], true);
      expect(sent()).toEqual([['rug', true]]);
      objects.revealObjects([seen, hidden], false);
      expect(sent()).toEqual([
        ['rug', true],
        ['chest', false],
      ]);
    });

    it('locks or unlocks those not already so', () => {
      const { objects, store } = withObjects();
      objects.lockObjects([chest, rug, lamp], true);
      expect(store.updateObject.mock.calls.map(([c]) => [c.objectId, c.locked])).toEqual([
        ['chest', true],
        ['lamp', true],
      ]);
    });

    it('lights or puts out those that shine and are not already so', () => {
      const { objects, store } = withObjects();
      const light = { range: 4, color: '#ffffff', intensity: 1, shadows: true, lit: false };
      objects.lightObjects(
        [chest, { ...rug, light }, { ...lamp, light: { ...light, lit: true } }],
        true,
      );
      expect(store.updateObject.mock.calls.map(([c]) => [c.objectId, c.light])).toEqual([
        ['rug', { ...light, lit: true }],
      ]);
    });

    it('sends each move of objects dragged together, and keeps where they ended as one step', () => {
      const { objects, store, undo } = withObjects();
      objects.moveObjects([
        { objectId: 'chest', x: 70, y: 0, rotation: 0, done: true },
        { objectId: 'lamp', x: 140, y: 0, rotation: 0, done: true },
      ]);
      expect(store['moveObject'].mock.calls).toEqual([
        ['chest', 70, 0, 0, true, 'm1'],
        ['lamp', 140, 0, 0, true, 'm1'],
      ]);
      expect(undo.moving).toHaveBeenCalledTimes(2);
      expect(undo.moved).toHaveBeenCalledTimes(1);
      expect(undo.moved.mock.calls[0][0]).toHaveLength(2);
    });

    it('settles objects dragged together on the map they were on, once another map is shown', () => {
      const { objects, store, undo, shownMap } = withObjects();
      shownMap.set('m2');
      objects.moveObjects([
        { objectId: 'chest', x: 70, y: 0, rotation: 0, done: true, mapId: 'm1' },
        { objectId: 'lamp', x: 140, y: 0, rotation: 0, done: true, mapId: 'm1' },
      ]);
      expect(store['moveObject'].mock.calls.map((call) => call[5])).toEqual(['m1', 'm1']);
      expect(undo.moving.mock.calls.map(([before]) => before.mapId)).toEqual(['m1', 'm1']);
      expect(undo.moved.mock.calls[0][0].map((to: { mapId: string }) => to.mapId)).toEqual([
        'm1',
        'm1',
      ]);
    });

    it('lets go of the deleted ones, keeping the others selected', () => {
      const { objects, selection, store, undo } = withObjects();
      selection.selectObjects(['chest', 'rug', 'lamp']);
      objects.removeObjects([lamp]);
      const undoId = store['removeObject'].mock.calls[0][1];
      expect(store['removeObject']).toHaveBeenCalledWith('lamp', undoId);
      expect(undo.deleted).toHaveBeenCalledWith(undoId, 'lamp deleted', expect.any(Function));
      expect([...selection.selectedObjectIds()]).toEqual(['chest', 'rug']);
      expect(selection.selectedObjectId()).toBe('rug');

      undo.deleted.mock.calls[0][2]('again'); // redone
      expect(store['removeObject']).toHaveBeenLastCalledWith('lamp', 'again');
    });
  });
});
