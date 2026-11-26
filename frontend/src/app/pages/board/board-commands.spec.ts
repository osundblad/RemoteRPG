import { provideBoardStore } from '../../../testing/board-store';
import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MapExportOptions, MapObject, MapState, NewToken, Token } from '../../core/models';
import { NewObject } from '../../board/panels/object-panel';
import { NOTICE_FADE_MS, NOTICE_SHOWN_MS } from '../../board/notice-time';
import { BoardCommands, importableTokens, placedText, tokenUpdate } from './board-commands';
import { BoardSelection } from './board-selection';
import { BoardUndo } from './board-undo';
import { BoardView } from './board-view';

const base: Token = {
  id: 't',
  type: 'NPC',
  label: 'Orc',
  description: null,
  x: 0,
  y: 0,
  color: '#000000',
  ownerParticipantId: null,
  imageId: null,
  visionRadius: 6,
  revealed: true,
  characterId: 't',
  rotation: 0,
  acted: false,
  states: [],
  wounds: [],
};

describe('importableTokens', () => {
  const token = (id: string, label: string, characterId: string): Token => ({
    ...base,
    id,
    label,
    characterId,
  });
  const map = (id: string, tokens: Token[]) => ({ id, name: `Map ${id}`, tokens }) as MapState;

  it('offers the characters of other maps that are not on the active one', () => {
    const maps = [
      map('a', [token('a1', 'Aria the Bold', 'aria')]),
      map('b', [token('b1', 'Aria', 'aria'), token('b2', 'Hireling', 'hireling')]),
    ];
    expect(importableTokens(maps, 'a')).toEqual([
      { id: 'b2', label: 'Hireling', type: 'NPC', mapName: 'Map b' },
    ]);
  });

  it('offers a character found on several maps once', () => {
    const maps = [
      map('a', []),
      map('b', [token('b1', 'Rat', 'rat')]),
      map('c', [token('c1', 'Rat', 'rat'), token('c2', 'Rat', 'other rat')]),
    ];
    expect(importableTokens(maps, 'a').map((t) => t.id)).toEqual(['b1', 'c2']);
  });
});

describe('tokenUpdate', () => {
  const orc: Token = { ...base, id: 'orc', label: 'Orc', color: '#00ff00', imageId: 'orc.png' };
  const pip: Token = { ...base, id: 'pip', label: 'Pip', color: '#ff0000', imageId: null };

  it('keeps the other fields of the named token, not of another one (such as the one selected now)', () => {
    expect(tokenUpdate([pip, orc], 'orc', { label: 'Big orc' })).toEqual({
      tokenId: 'orc',
      label: 'Big orc',
      color: '#00ff00',
      imageId: 'orc.png',
    });
    expect(tokenUpdate([pip, orc], 'pip', { color: '#0000ff' })).toEqual({
      tokenId: 'pip',
      label: 'Pip',
      color: '#0000ff',
      imageId: null,
    });
  });

  it('clears a picture', () => {
    expect(tokenUpdate([orc], 'orc', { imageId: null })?.imageId).toBeNull();
  });

  it('sends nothing for a token that is gone', () => {
    expect(tokenUpdate([pip], 'orc', { label: 'Big orc' })).toBeNull();
  });
});

describe('placedText', () => {
  it('names one thing, and counts several of one kind or of more', () => {
    expect(placedText({ pc: 1, npc: 0, object: 0 }, 'Aria')).toBe('Aria is in the PC area.');
    expect(placedText({ pc: 0, npc: 0, object: 1 }, null)).toBe(
      'A new object is in the object area.',
    );
    expect(placedText({ pc: 0, npc: 3, object: 0 }, null)).toBe('3 new NPCs are in the NPC area.');
    expect(placedText({ pc: 0, npc: 3, object: 1 }, null)).toBe(
      '3 new NPCs and 1 new object are in their placement areas.',
    );
    expect(placedText({ pc: 1, npc: 2, object: 4 }, null)).toBe(
      '1 new PC, 2 new NPCs and 4 new objects are in their placement areas.',
    );
  });
});

describe('BoardCommands', () => {
  function setup() {
    // Two boards of 30 by 20 squares; Pip stands in the second square of the NPC area of the first.
    const size = { originX: 0, originY: 0, worldWidth: 30 * 70, worldHeight: 20 * 70 };
    const maps = signal([
      {
        id: 'm1',
        ...size,
        tokens: [{ ...base, id: 'pip', label: 'Pip', x: 105, y: 18 * 70 + 35 }],
        objects: [],
      },
      { id: 'm2', ...size, tokens: [], objects: [] },
    ] as unknown as MapState[]);
    const shownMap = signal('m1');
    let uploaded!: (imageId: string) => void;
    const store = {
      board: computed(() => ({ maps: maps(), settings: {} })),
      activeMap: computed(() => maps().find((m) => m.id === shownMap()) ?? null),
      activeMapId: computed(() => shownMap()),
      viewAsPlayers: signal(false),
      lastError: signal<string | null>(null),
      uploadImage: vi.fn(() => new Promise<string>((resolve) => (uploaded = resolve))),
      addToken: vi.fn(),
      addObject: vi.fn(),
      copyTokens: vi.fn(),
      setPlacementAreas: vi.fn(),
      importObjects: vi.fn(() => Promise.resolve(1)),
      removeToken: vi.fn(),
      updateToken: vi.fn(),
      updateObject: vi.fn(),
      eraseAlong: vi.fn(),
      eraseWallParts: vi.fn(),
    };
    // The view shows the middle of the board, away from the placement areas along its edges.
    const viewRect = signal({ x: 700, y: 350, width: 700, height: 700 });
    const view = {
      viewCenter: vi.fn(() => ({ x: 400, y: 300 })),
      viewRect: vi.fn(() => viewRect()),
      centerOn: vi.fn(),
    };
    const undo = {
      deleted: vi.fn(),
      moving: vi.fn(),
      moved: vi.fn(),
      eraseUndoId: vi.fn(() => 'u1'),
    };
    TestBed.configureTestingModule({
      providers: [
        BoardCommands,
        BoardSelection,
        ...provideBoardStore(store),
        { provide: BoardUndo, useValue: undo },
        { provide: BoardView, useValue: view },
      ],
    });
    const upload = async (imageId: string) => {
      uploaded(imageId);
      await new Promise((resolve) => setTimeout(resolve));
    };
    return {
      commands: TestBed.inject(BoardCommands),
      selection: TestBed.inject(BoardSelection),
      store,
      undo,
      view,
      viewRect,
      maps,
      shownMap,
      upload,
    };
  }

  const newNpc: NewToken = {
    type: 'NPC',
    label: 'Orc [1-2]',
    description: null,
    color: '#00ff00',
    ownerParticipantId: null,
    image: new File(['x'], 'orc.png'),
    imageId: null,
  };

  it('erases parts of drawings under the undo id of the sweep', () => {
    const { commands, store } = setup();

    commands.eraseAlong({ path: [0, 0, 10, 10], radius: 8 });

    expect(store.eraseAlong).toHaveBeenCalledWith([0, 0, 10, 10], 8, 'u1');
  });

  it('erases parts of walls under the undo id of the sweep', () => {
    const { commands, store } = setup();
    const parts = [{ id: 'w1', spans: [[0.2, 0.4] as const] }];

    commands.eraseWallParts(parts);

    expect(store.eraseWallParts).toHaveBeenCalledWith(parts, 'u1');
  });

  it('puts new tokens where the view was when asked, on that map, even when another one is shown by the time the picture is up', async () => {
    const { commands, store, shownMap, upload } = setup();

    const adding = commands.addToken(newNpc);
    shownMap.set('m2');
    await upload('img-orc');
    await adding;

    expect(store.addToken.mock.calls.map(([t, mapId]) => [t.label, t.imageId, mapId])).toEqual([
      ['Orc 1', 'img-orc', 'm1'],
      ['Orc 2', 'img-orc', 'm1'],
    ]);
    const [first, second] = store.addToken.mock.calls.map(([t]) => t);
    expect(first.x !== second.x || first.y !== second.y).toBe(true); // not on top of each other
  });

  it("puts new NPCs on free squares of the map's NPC area, and new PCs in its PC area", async () => {
    const { commands, store } = setup();

    await commands.addToken({ ...newNpc, image: null });
    await commands.addToken({ ...newNpc, type: 'PC', label: 'Aria', image: null });

    // The NPC area is the bottom two rows; Pip stands on its second square.
    expect(store.addToken.mock.calls.map(([t]) => [t.label, t.x, t.y])).toEqual([
      ['Orc 1', 35, 18 * 70 + 35],
      ['Orc 2', 175, 18 * 70 + 35],
      ['Aria', 35, 35],
    ]);
  });

  it('says where new tokens went when that is out of view, and shows them on request', async () => {
    const { commands, view, viewRect } = setup();

    await commands.addToken({ ...newNpc, image: null });

    expect(commands.placedNotice()).toEqual({
      text: '2 new NPCs are in the NPC area.',
      x: 35,
      y: 18 * 70 + 35,
    });
    commands.showPlaced();
    expect(view.centerOn).toHaveBeenCalledWith(35, 18 * 70 + 35);
    expect(commands.placedNotice()).toBeNull();

    // In view, there is nothing to say.
    viewRect.set({ x: 0, y: 0, width: 30 * 70, height: 20 * 70 });
    await commands.addToken({ ...newNpc, label: 'Rat', image: null });
    expect(commands.placedNotice()).toBeNull();
  });

  it('counts what is added out of view one after the other in the one notice, and starts over once it is gone', async () => {
    const { commands } = setup();

    await commands.addToken({ ...newNpc, type: 'PC', label: 'Aria', image: null });
    expect(commands.placedNotice()?.text).toBe('Aria is in the PC area.');
    await commands.addToken({ ...newNpc, type: 'PC', label: 'Bram', image: null });
    expect(commands.placedNotice()?.text).toBe('2 new PCs are in the PC area.');
    await commands.addToken({ ...newNpc, image: null });
    expect(commands.placedNotice()).toMatchObject({
      text: '2 new PCs and 2 new NPCs are in their placement areas.',
      x: 35, // Show goes to the latest: the first new NPC
      y: 18 * 70 + 35,
    });

    commands.dismissPlaced();
    await commands.addToken({ ...newNpc, label: 'Rat', image: null });
    expect(commands.placedNotice()?.text).toBe('Rat is in the NPC area.');
  });

  it('fades the notice away in the last second of its five, and gives it its full time again when more is added', async () => {
    vi.useFakeTimers();
    try {
      const { commands } = setup();
      await commands.addToken({ ...newNpc, type: 'PC', label: 'Aria', image: null });
      vi.advanceTimersByTime(NOTICE_SHOWN_MS - NOTICE_FADE_MS - 1);
      expect(commands.placedFading()).toBe(false);
      vi.advanceTimersByTime(1);
      expect(commands.placedFading()).toBe(true);

      // More added while it fades: shown in full, for its full time.
      await commands.addToken({ ...newNpc, type: 'PC', label: 'Bram', image: null });
      expect(commands.placedFading()).toBe(false);
      vi.advanceTimersByTime(NOTICE_SHOWN_MS - 1);
      expect(commands.placedNotice()?.text).toBe('2 new PCs are in the PC area.');
      expect(commands.placedFading()).toBe(true);
      vi.advanceTimersByTime(1);
      expect(commands.placedNotice()).toBeNull();
      expect(commands.placedFading()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("puts new objects side by side in the map's objects area", async () => {
    const { commands, store } = setup();

    await commands.addObject({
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
    expect(commands.placedNotice()?.text).toBe('2 new objects are in the object area.');
  });

  it('adds what a form made, and tells where it went when that is out of view', () => {
    const { commands, store } = setup();

    const added = commands.addMade([
      { kind: 'NPC', text: 'type: NPC\nname: Grak\n', fallbackName: 'orc' },
      { kind: 'OBJECT', text: 'type: Object\nname: Chest\n', fallbackName: 'chest' },
    ]);

    expect(added?.names).toEqual(['Grak', 'Chest']);
    expect(store.addToken).toHaveBeenCalledTimes(1);
    expect(store.addObject).toHaveBeenCalledTimes(1);
    expect(commands.placedNotice()?.text).toBe(
      '1 new NPC and 1 new object are in their placement areas.',
    );
  });

  it('sets an uploaded picture beneath the tokens or over them, keeping the other one', async () => {
    const { commands, store, maps, upload } = setup();
    const house = { id: 'inn', name: 'Inn', imageId: 'inside', overheadImageId: 'roof' };
    maps.update((all) =>
      all.map((m) => (m.id === 'm1' ? ({ ...m, objects: [house] } as unknown as MapState) : m)),
    );
    const file = new File(['x'], 'picture.png');

    const roof = commands.setObjectPicture({ objectId: 'inn', file, overhead: true });
    await upload('new roof');
    await roof;
    const inside = commands.setObjectPicture({ objectId: 'inn', file });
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

  it('copies PCs to the PC area and NPCs to the NPC area', () => {
    const { commands, store, maps } = setup();
    maps.update((all) => [
      all[0],
      {
        ...all[1],
        tokens: [
          { ...base, id: 'aria', type: 'PC', label: 'Aria' },
          { ...base, id: 'rat', type: 'NPC', label: 'Rat' },
        ],
      },
    ]);

    commands.importTokens(['rat', 'aria']);

    expect(store.copyTokens).toHaveBeenCalledWith(['rat', 'aria'], 400, 300, [
      { x: 35, y: 18 * 70 + 35 },
      { x: 35, y: 35 },
    ]);
  });

  it("stores a moved placement area, keeping the map's other areas as they are", () => {
    const { commands, store, maps } = setup();
    const own = { x: 0, y: 0, width: 140, height: 140 };
    maps.update(([first, second]) => [{ ...first, objectArea: own }, second]);

    commands.setPlacementArea('pc', { x: 70, y: 70, width: 280, height: 140 });
    commands.setPlacementArea('object', null);

    expect(store.setPlacementAreas.mock.calls).toEqual([
      [{ pcArea: { x: 70, y: 70, width: 280, height: 140 }, npcArea: null, objectArea: own }],
      [{ pcArea: null, npcArea: null, objectArea: null }],
    ]);
  });

  it("imports a zip's objects in rows from the corner of the objects area", async () => {
    const { commands, store } = setup();
    const file = new File(['x'], 'Forest.objects.zip');

    await commands.importObjects(file);

    expect(store.importObjects).toHaveBeenCalledWith(file, 15 * 70, 18 * 70, true);
  });

  it('imports a Universal VTT file, and says why when it cannot', async () => {
    const { commands, store } = setup();
    const importVtt = vi.fn();
    Object.assign(store, { importVtt });
    const file = new File(['{}'], 'cave.dd2vtt');
    const options = {
      obstacles: true,
      keepWalls: false,
      color: '#000000',
      lights: true,
      keepLights: false,
      keepFloors: true,
    };
    const done = { walls: 1, obstacles: 0, doors: 0, windows: 0, lights: 0, lightsLeftOut: 0 };

    importVtt.mockResolvedValueOnce(done);
    expect(await commands.importVtt('m1', file, options)).toEqual(done);
    expect(importVtt).toHaveBeenCalledWith('m1', file, options);

    // Without floors on the map there is nothing to remove, or to undo.
    importVtt.mockResolvedValueOnce(done);
    await commands.importVtt('m1', file, { ...options, keepFloors: false });
    expect(importVtt).toHaveBeenLastCalledWith('m1', file, { ...options, keepFloors: false });

    importVtt.mockRejectedValueOnce(new Error('The file holds no picture'));
    expect(await commands.importVtt('m1', file, options)).toBeNull();
    expect(store.lastError()).toBe('Could not upload the map: The file holds no picture');
  });

  describe('map files', () => {
    const options: MapExportOptions = {
      format: 'rrpg',
      npcs: true,
      pcs: false,
      hidden: true,
      roofs: false,
      drawings: false,
      pixelsPerSquare: 100,
      picture: 'image/png',
    };

    function withFiles() {
      const made = setup();
      const files = { exportMap: vi.fn(), exportVtt: vi.fn(), importMap: vi.fn() };
      Object.assign(made.store, files);
      const downloads: string[] = [];
      URL.createObjectURL = vi.fn(() => 'blob:file');
      URL.revokeObjectURL = vi.fn();
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
        this: HTMLAnchorElement,
      ) {
        downloads.push(this.download);
      });
      return { ...made, files, downloads };
    }

    afterEach(() => vi.restoreAllMocks());

    it('downloads a map as a file of our own', async () => {
      const { commands, maps, files, downloads } = withFiles();
      maps.update(([m1, m2]) => [{ ...m1, name: 'Cellar: 1/2' }, m2]);
      files.exportMap.mockResolvedValue(new Blob(['zip']));

      expect(await commands.exportMap('m1', options)).toBe(true);

      expect(files.exportMap).toHaveBeenCalledWith('m1', true, false);
      expect(downloads).toEqual(['Cellar_ 1_2.rrpgmap.zip']);
    });

    it('says why a map cannot be exported, as a picture that cannot be painted', async () => {
      const { commands, maps, store, files, downloads } = withFiles();
      maps.update(([m1, m2]) => [{ ...m1, name: 'Cellar' }, m2]);
      files.exportVtt.mockResolvedValue({ resolution: {} });
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);

      expect(await commands.exportMap('m1', { ...options, format: 'vtt' })).toBe(false);

      expect(files.exportVtt).toHaveBeenCalledWith('m1', true);
      expect(store.lastError()).toContain('Could not export the map: this browser cannot paint');
      expect(await commands.exportMap('gone', options)).toBe(false);
      expect(downloads).toEqual([]);
    });

    it('imports a map, and says why when it cannot', async () => {
      const { commands, store, files } = withFiles();
      const file = new File(['x'], 'Cellar.rrpgmap.zip');

      files.importMap.mockResolvedValueOnce(undefined);
      expect(await commands.importMap(file)).toBe(true);
      expect(files.importMap).toHaveBeenCalledWith(file);

      files.importMap.mockRejectedValueOnce(new Error('The file is not a map file'));
      expect(await commands.importMap(file)).toBe(false);
      expect(store.lastError()).toBe('Could not import the map: The file is not a map file');
    });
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
      const { commands, selection, store } = withObjects();
      commands.duplicateObjects([lamp, chest]);

      const calls = store['duplicateObject'].mock.calls;
      expect(calls.map(([id]) => id)).toEqual(['chest', 'lamp']);
      const copies = calls.map(([, copyId]) => copyId as string);
      expect(new Set(copies).size).toBe(2);
      expect([...selection.selectedObjectIds()]).toEqual(copies);
      expect(selection.selectedObjectId()).toBe(copies[1]);
    });

    it('restacks them together, unless they are there already', () => {
      const { commands, store } = withObjects();
      commands.restackObjects([chest, lamp], 'front');
      expect(store['reorderObjects']).toHaveBeenCalledWith(['lamp', 'chest', 'rug']);
      commands.restackObjects([rug, lamp], 'front');
      expect(store['reorderObjects']).toHaveBeenCalledTimes(1);
    });

    it('reveals or hides those not already so', () => {
      const { commands, store } = withObjects();
      const [seen, hidden] = [
        { ...chest, revealed: true },
        { ...rug, revealed: false },
      ];
      const sent = () => store.updateObject.mock.calls.map(([c]) => [c.objectId, c.revealed]);
      commands.revealObjects([seen, hidden], true);
      expect(sent()).toEqual([['rug', true]]);
      commands.revealObjects([seen, hidden], false);
      expect(sent()).toEqual([
        ['rug', true],
        ['chest', false],
      ]);
    });

    it('locks or unlocks those not already so', () => {
      const { commands, store } = withObjects();
      commands.lockObjects([chest, rug, lamp], true);
      expect(store.updateObject.mock.calls.map(([c]) => [c.objectId, c.locked])).toEqual([
        ['chest', true],
        ['lamp', true],
      ]);
    });

    it('lights or puts out those that shine and are not already so', () => {
      const { commands, store } = withObjects();
      const light = { range: 4, color: '#ffffff', intensity: 1, shadows: true, lit: false };
      commands.lightObjects(
        [chest, { ...rug, light }, { ...lamp, light: { ...light, lit: true } }],
        true,
      );
      expect(store.updateObject.mock.calls.map(([c]) => [c.objectId, c.light])).toEqual([
        ['rug', { ...light, lit: true }],
      ]);
    });

    it('sends each move of objects dragged together, and keeps where they ended as one step', () => {
      const { commands, store, undo } = withObjects();
      commands.moveObjects([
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
      const { commands, store, undo, shownMap } = withObjects();
      shownMap.set('m2');
      commands.moveObjects([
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
      const { commands, selection, store } = withObjects();
      selection.selectObjects(['chest', 'rug', 'lamp']);
      commands.removeObjects([lamp]);
      expect(store['removeObject']).toHaveBeenCalledWith('lamp', expect.any(String));
      expect([...selection.selectedObjectIds()]).toEqual(['chest', 'rug']);
      expect(selection.selectedObjectId()).toBe('rug');
    });
  });

  describe('a move the board says the map of', () => {
    function withMoves() {
      const made = setup();
      const moves = { moveToken: vi.fn(), moveNote: vi.fn() };
      Object.assign(made.store, moves);
      return { ...made, ...moves };
    }

    it('settles a token on the map it was dragged on, once another map is shown', () => {
      const { commands, moveToken, undo, shownMap } = withMoves();
      shownMap.set('m2');

      commands.moveToken({ tokenId: 'pip', x: 200, y: 300, rotation: 0, done: true, mapId: 'm1' });

      expect(moveToken).toHaveBeenCalledWith('pip', 200, 300, 0, true, 'm1');
      expect(undo.moving).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'pip', mapId: 'm1', x: 105 }),
      );
      expect(undo.moved).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'pip', mapId: 'm1', x: 200, y: 300 }),
      );
    });

    it('settles a note on the map it was dragged on', () => {
      const { commands, moveNote, shownMap } = withMoves();
      shownMap.set('m2');

      commands.moveNote({ noteId: 'clue', x: 10, y: 20, done: true, mapId: 'm1' });

      expect(moveNote).toHaveBeenCalledWith('clue', 10, 20, true, 'm1');
    });

    it('sends nothing for a map that is gone, and to the map shown when none is said', () => {
      const { commands, moveToken, moveNote, undo } = withMoves();

      commands.moveToken({ tokenId: 'pip', x: 1, y: 2, rotation: 0, done: true, mapId: 'gone' });
      commands.moveNote({ noteId: 'clue', x: 1, y: 2, done: true, mapId: 'gone' });
      commands.moveObjects([
        { objectId: 'chest', x: 1, y: 2, rotation: 0, done: true, mapId: 'gone' },
      ]);
      expect(moveToken).not.toHaveBeenCalled();
      expect(moveNote).not.toHaveBeenCalled();
      expect(undo.moving).not.toHaveBeenCalled();

      commands.moveToken({ tokenId: 'pip', x: 1, y: 2, rotation: 0, done: true });
      expect(moveToken).toHaveBeenCalledWith('pip', 1, 2, 0, true, 'm1');
    });
  });

  it('removes a token at once, offering to undo it, and lets go of it when it was selected', () => {
    const { commands, selection, store, undo } = setup();
    selection.selectToken('pip');

    commands.removeToken('pip');

    const undoId = store.removeToken.mock.calls[0][1];
    expect(store.removeToken).toHaveBeenCalledWith('pip', undoId);
    expect(undo.deleted).toHaveBeenCalledWith(undoId, 'Pip deleted');
    expect(selection.selectedId()).toBeNull();
  });

  it('changes the named token on its own map, keeping its other fields', () => {
    const { commands, store, shownMap } = setup();
    shownMap.set('m2');

    commands.setTokenColor('pip', '#123456');

    expect(store.updateToken).toHaveBeenCalledWith(
      { tokenId: 'pip', label: 'Pip', color: '#123456', imageId: null },
      'm1',
    );
  });
});
