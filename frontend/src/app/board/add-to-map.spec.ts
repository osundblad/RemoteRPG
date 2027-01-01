import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { addingTables, hitPointsWith, projectBodies } from '../../testing/hit-location-bodies';
import { CreatureLibrary } from '../core/creature-library';
import { mapObject, token } from '../../testing/pixi-board';
import { travelMap } from '../../testing/travel-map';
import { hexAt, hexCenter } from '../core/hexes';
import { MapState } from '../core/models';
import { SettingsService } from '../core/settings.service';
import {
  AddedToMap,
  addedText,
  addProblemText,
  AddToMap,
  MadeText,
  nameFromForm,
} from './add-to-map';

/** A board of 30 by 20 squares: PCs go top left, NPCs bottom left, objects bottom right. */
const town = {
  id: 'm1',
  name: 'Town',
  originX: 0,
  originY: 0,
  worldWidth: 30 * 70,
  worldHeight: 20 * 70,
  tokens: [token({ id: 'orc', x: 35, y: 18 * 70 + 35 })],
  objects: [mapObject({ id: 'chest', x: 15 * 70 + 35, y: 18 * 70 + 35 })],
} as unknown as MapState;

function made(kind: MadeText['kind'], text: string): MadeText {
  return { kind, text, fallbackName: 'from form' };
}

describe('AddToMap', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('adds nothing to a travel map, and says why', () => {
    const { adder, store } = setup({ ...town, travel: travelMap() });

    const added = adder.addBringing([made('NPC', 'name: Orc')]) as AddedToMap;

    expect(addedText(added)).toBe('Nothing was added to Town.');
    expect(addProblemText(added.problems[0])).toContain('Travel maps hold no PCs');
    expect(store.addToken).not.toHaveBeenCalled();
  });

  function setup(map: MapState | null = town) {
    const store = { activeMap: signal(map), addToken: vi.fn(), addObject: vi.fn() };
    TestBed.configureTestingModule({ providers: provideBoardStore(store) });
    return { adder: TestBed.inject(AddToMap), store };
  }

  it('puts PCs and NPCs in hexes of their own on a hex map', () => {
    const shape = 'HEX_POINTY';
    const { adder, store } = setup({ ...town, tokens: [], gridShape: shape } as MapState);
    adder.add(['a', 'b', 'c', 'd'].map((name) => made('NPC', `type: NPC\nname: ${name}\n`)));

    const spots = store.addToken.mock.calls.map(([t]) => ({ x: t.x, y: t.y }));
    const hexes = spots.map((s) => hexAt(shape, s.x, s.y));
    expect(hexes.map((h) => hexCenter(shape, h))).toEqual(spots);
    expect(new Set(hexes.map((h) => `${h.q},${h.r}`)).size).toBe(4);
  });

  it('adds each PC and NPC with its sheet, on free squares of their areas', () => {
    const { adder, store } = setup();
    const color = TestBed.inject(SettingsService).tokenPaletteColors()[0];

    const added = adder.add([
      made('NPC', 'type: NPC\nname: Grak\ndescription: Mean\nstats:\n  STR: 13\n'),
      made('PC', 'type: PC\nname: Pip\n'),
      made('NPC', 'type: NPC\n'),
    ])!;

    expect(
      store.addToken.mock.calls.map(([t, mapId]) => [t.type, t.label, t.x, t.y, mapId]),
    ).toEqual([
      ['PC', 'Pip', 35, 35, 'm1'],
      ['NPC', 'Grak', 70 + 35, 18 * 70 + 35, 'm1'], // the first square is taken
      ['NPC', 'from form', 2 * 70 + 35, 18 * 70 + 35, 'm1'],
    ]);
    expect(store.addToken.mock.calls[1][0]).toMatchObject({
      description: 'Mean',
      color,
      ownerParticipantId: null,
      imageId: null,
      sheet: { stats: { STR: 13 } },
    });
    expect(added.names).toEqual(['Pip', 'Grak', 'from form']);
    expect(added.counts).toEqual({ PC: 1, NPC: 2, OBJECT: 0 });
    expect(added.problems).toEqual([]);
    expect(added.placed.map((p) => [p.kind, p.names, p.spots[0]])).toEqual([
      ['token', ['Pip'], { x: 35, y: 35, beside: false }],
      ['token', ['Grak', 'from form'], { x: 70 + 35, y: 18 * 70 + 35, beside: false }],
      ['object', [], undefined],
    ]);
  });

  it("gives an NPC the size and color of its form's look, on whole free squares, naming a picture it cannot have", () => {
    const { adder, store } = setup();
    const color = TestBed.inject(SettingsService).tokenPaletteColors()[0];

    const added = adder.add([
      made('NPC', 'type: NPC\nname: Ogre\nsize: 2\ncolor: "#112233"\npicture: Ogre.png\n'),
      made('NPC', 'type: NPC\nname: Rat\n'),
    ])!;

    expect(store.addToken.mock.calls.map(([t]) => [t.label, t.size, t.color, t.x, t.y])).toEqual([
      ['Ogre', 2, '#112233', 2 * 70, 19 * 70], // the orc stands on the first square
      ['Rat', null, color, 3 * 70 + 35, 18 * 70 + 35], // beside the ogre, not under it
    ]);
    expect(added.problems).toEqual([{ index: 0, added: true, details: ['picture Ogre.png'] }]);
  });

  it('adds objects side by side, in their own color or that of new objects', () => {
    const { adder, store } = setup();
    const color = TestBed.inject(SettingsService).objectPaletteColors()[0];

    adder.add([
      made('OBJECT', 'type: Object\nname: Table\nwidth: 2\ndescription: Set\ncolor: "#112233"\n'),
      made('OBJECT', 'type: Object\nround: true\n'),
    ]);

    expect(store.addObject.mock.calls).toEqual([
      [
        {
          name: 'Table',
          imageId: null,
          x: 17 * 70,
          y: 18 * 70 + 35,
          width: 2,
          height: 1,
          round: false,
          color: '#112233',
          description: 'Set',
        },
        'm1',
        undefined,
      ],
      [
        expect.objectContaining({
          name: 'from form',
          x: 18 * 70 + 35,
          round: true,
          color,
          description: null,
        }),
        'm1',
        undefined,
      ],
    ]);
  });

  it('makes what it adds one step to undo when asked to, each command sending its request id', () => {
    const { adder, store } = setup();
    const record = vi.fn(() => (of: 'token' | 'object') => `r-${of}`);

    adder.add(
      [made('NPC', 'type: NPC\nname: Grak\n'), made('OBJECT', 'type: Object\nname: Chest\n')],
      record,
    );

    expect(record).toHaveBeenCalledExactlyOnceWith('m1');
    expect(store.addToken).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'm1', 'r-token');
    expect(store.addObject).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'm1', 'r-object');
  });

  it('starts no step to undo when nothing could be read', () => {
    const { adder, store } = setup();
    const record = vi.fn(() => () => 'r');

    adder.add([made('NPC', 'type: NPC\nname: "Grak\n')], record);

    expect(record).not.toHaveBeenCalled();
    expect(store.addToken).not.toHaveBeenCalled();
  });

  it('adds one per number of a range in the name of an NPC or object, and cuts long names', () => {
    const { adder, store } = setup();

    adder.add([
      made('NPC', 'type: NPC\nname: Orc [1-2]\n'),
      made('PC', 'type: PC\nname: Pip [1-2]\n'),
      made('OBJECT', 'type: Object\nname: Chair [1-3]\n'),
      made('OBJECT', `type: Object\nname: ${'x'.repeat(60)}\n`),
    ]);

    expect(store.addToken.mock.calls.map(([t]) => t.label)).toEqual([
      'Pip [1-2]',
      'Orc 1',
      'Orc 2',
    ]);
    expect(store.addObject.mock.calls.map(([o]) => o.name)).toEqual([
      'Chair 1',
      'Chair 2',
      'Chair 3',
      'x'.repeat(50),
    ]);
  });

  describe('names', () => {
    const withNames = (...labels: string[]) =>
      ({
        ...town,
        tokens: labels.map((label, i) => token({ id: `t${i}`, label })),
        objects: [mapObject({ id: 'o', name: 'Chest 2' })],
      }) as unknown as MapState;
    const orc = made('NPC', 'type: NPC\nname: Orc\n');
    const chest = made('OBJECT', 'type: Object\nname: Chest\n');
    const labels = (store: { addToken: { mock: { calls: { label: string }[][] } } }) =>
      store.addToken.mock.calls.map(([t]) => t.label);

    it('are numbered on from those of the map, NPCs and objects apart', () => {
      const { adder, store } = setup(withNames('Orc 4', 'Chest 9'));
      const added = adder.add([orc, chest, orc])!;

      expect(labels(store)).toEqual(['Orc 5', 'Orc 6']);
      expect(store.addObject.mock.calls.map(([o]) => o.name)).toEqual(['Chest 3']);
      expect(added.names).toEqual(['Orc 5', 'Orc 6', 'Chest 3']);
      expect(added.placed.map((p) => p.names)).toEqual([[], ['Orc 5', 'Orc 6'], ['Chest 3']]);
    });

    it('of PCs and of ranges stay as given', () => {
      const { adder, store } = setup(withNames('Pip', 'Orc 1', 'Wolf'));
      adder.add([
        made('PC', 'type: PC\nname: Pip\n'),
        made('NPC', 'type: NPC\nname: Orc [1-2]\n'),
        made('NPC', 'type: NPC\nname: Wolf [!1-2]\n'),
      ]);
      expect(labels(store)).toEqual(['Pip', 'Orc 1', 'Orc 2', 'Wolf', 'Wolf']);
    });

    it('go on from what was added just before, though the map does not show it yet', () => {
      vi.useFakeTimers();
      try {
        const { adder, store } = setup(withNames());
        adder.add([orc, orc]);
        adder.add([orc, chest]);
        expect(labels(store)).toEqual(['Orc 1', 'Orc 2', 'Orc 3']);
        adder.add([chest]);
        expect(store.addObject.mock.calls.map(([o]) => o.name)).toEqual(['Chest 3', 'Chest 4']);

        vi.advanceTimersByTime(10_000); // by now the map shows what was added, or it was refused
        adder.add([orc]);
        expect(labels(store).at(-1)).toBe('Orc');
      } finally {
        vi.useRealTimers();
      }
    });

    it('are not sent with how they were given', () => {
      const { adder, store } = setup(withNames());
      adder.add([orc, chest]);
      expect(store.addToken.mock.calls[0][0]).not.toHaveProperty('asGiven');
      expect(store.addObject.mock.calls[0][0]).not.toHaveProperty('asGiven');
    });
  });

  it('adds what it can, and tells what it left out', () => {
    const { adder, store } = setup();

    const added = adder.add([
      made('NPC', 'type: NPC\nname: "Grak\n'),
      made('NPC', 'type: NPC\nname: Urg\nmood: bad\n'),
      made('OBJECT', 'type: Object\nname: [\n'),
      made('OBJECT', 'type: Object\nname: Chest\nwidth: 99\n'),
    ])!;

    expect(store.addToken).toHaveBeenCalledTimes(1);
    expect(store.addObject).toHaveBeenCalledTimes(1);
    expect(added.names).toEqual(['Urg', 'Chest']);
    expect(added.problems.map((p) => [p.index, p.added])).toEqual([
      [0, false],
      [1, true],
      [2, false],
      [3, true],
    ]);
    expect(added.problems[1].details).toEqual(['mood']);
    expect(added.problems[3].details).toEqual(['width 99']);
  });

  it('adds nothing while no map is loaded', () => {
    const { adder, store } = setup(null);

    expect(adder.add([made('NPC', 'type: NPC\nname: Grak\n')])).toBeNull();
    expect(store.addToken).not.toHaveBeenCalled();
  });

  describe('bringing hit location tables', () => {
    const kentaur = 'type: NPC\nname: Kentaur\nhp:\n  table: Kentaurer\n';

    function bringing(map: MapState | null = town) {
      const board = signal({ hitPoints: hitPointsWith('Humanoid'), tablesProjectIds: ['dod'] });
      const store = {
        me: signal({ sessionId: 's1' }),
        activeMap: signal(map),
        board,
        isGm: signal(true),
        addToken: vi.fn(),
        addObject: vi.fn(),
        addHitLocationTables: addingTables(board),
      };
      TestBed.configureTestingModule({
        providers: [
          ...provideBoardStore(store),
          {
            provide: CreatureLibrary,
            useValue: {
              projectsLoaded: signal(true),
              bodies: signal(projectBodies('Drakar & Demoner', 'Kentaurer')),
            },
          },
        ],
      });
      return { adder: TestBed.inject(AddToMap), store };
    }

    it('copies those the NPCs and PCs name first, and says so; objects name none', async () => {
      const { adder, store } = bringing();
      const added = (await adder.addBringing([
        made('NPC', kentaur),
        made('PC', 'type: PC\nname: Pip\nhp:\n  table: Humanoid\n'),
        made('OBJECT', 'type: Object\nname: Chest\n'),
      ]))!;
      expect(store.addHitLocationTables).toHaveBeenCalledWith([
        expect.objectContaining({ name: 'Kentaurer' }),
      ]);
      expect(store.addHitLocationTables.mock.invocationCallOrder[0]).toBeLessThan(
        store.addToken.mock.invocationCallOrder[0],
      );
      expect(added.tables).toEqual([
        'with the hit location table Kentaurer (from Drakar & Demoner)',
      ]);
      expect(addedText(added)).toBe(
        'Added 1 PC, 1 NPC and 1 object to Town, with the hit location table Kentaurer (from Drakar & Demoner).',
      );
    });

    it('adds nothing when the campaign was left while they were copied', async () => {
      const { adder, store } = bringing();
      const adding = adder.addBringing([made('NPC', kentaur)]);
      store.me.set({ sessionId: 's2' });
      expect(await adding).toBeNull();
      expect(store.addToken).not.toHaveBeenCalled();
    });

    it('adds at once, as before, when none is named or the campaign has those named', () => {
      const { adder, store } = bringing();
      const adding = adder.addBringing([
        made('NPC', 'type: NPC\nname: Grak\n'),
        made('NPC', 'type: NPC\nname: Urg\nhp:\n  table: humanoid\n'),
      ]);
      expect(adding).not.toBeInstanceOf(Promise);
      const added = adding as AddedToMap;
      expect(store.addHitLocationTables).not.toHaveBeenCalled();
      expect(added.tables).toBeUndefined();
      expect(addedText(added)).toBe('Added 2 NPCs to Town.');
    });

    it('copies nothing while no map is loaded', async () => {
      const { adder, store } = bringing(null);
      expect(await adder.addBringing([made('NPC', kentaur)])).toBeNull();
      expect(store.addHitLocationTables).not.toHaveBeenCalled();
    });
  });
});

describe('addedText', () => {
  const text = (names: string[], PC = 0, NPC = 0, OBJECT = 0) =>
    addedText({ mapName: 'Town', names, counts: { PC, NPC, OBJECT }, placed: [], problems: [] });

  it('names one thing, and counts several by kind', () => {
    expect(text(['Grak'], 0, 1)).toBe('Added Grak to Town.');
    expect(text(['a', 'b'], 0, 2)).toBe('Added 2 NPCs to Town.');
    expect(text(['a', 'b', 'c', 'd'], 1, 1, 2)).toBe('Added 1 PC, 1 NPC and 2 objects to Town.');
    expect(text([])).toBe('Nothing was added to Town.');
  });
});

describe('nameFromForm', () => {
  it('is the form without its ending, with spaces for underscores', () => {
    expect(nameFromForm('forest_orc.yaml')).toBe('forest orc');
    expect(nameFromForm('orc')).toBe('orc');
  });
});

describe('addProblemText', () => {
  it('tells what was left out, or why nothing was added', () => {
    expect(addProblemText({ index: 0, added: true, details: ['mood', 'age'] })).toBe(
      'Left out mood, age.',
    );
    expect(addProblemText({ index: 0, added: false, details: ['Bad line.'] })).toBe(
      'Not added. Bad line.',
    );
  });
});
