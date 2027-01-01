import { WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MapState, Token } from '../../core/models';
import { BoardPlacing } from './board-placing';
import { ELEVATION_SEND_MS, importableTokens, tokenUpdate } from './board-tokens';
import { base, newNpc, setupBoardCommands as setup } from '../../../testing/board-commands';
import { TravelCommands } from '../../core/commands/travel-commands';
import { travelMap, travelParty } from '../../../testing/travel-map';
import { NoticeService } from '../../ui/notices';
import { hexAt, hexCenter } from '../../core/hexes';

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

describe('those only kept in a party of a travel map', () => {
  const orc: Token = { ...base, id: 'kept', label: 'Orc', characterId: 'orc' };
  const patrol = travelParty({ id: 'p', kind: 'NPC', name: 'Orc patrol', members: ['orc', 'rat'] });
  const travel = { ...travelMap(), parties: [travelParty(), patrol] };
  const march = { id: 'march', name: 'The March', tokens: [orc], travel } as unknown as MapState;

  it('are offered to other maps last, under their party', () => {
    const rat = { ...base, id: 'rat', label: 'Rat', characterId: 'rat' };
    const maps = [
      { ...march, tokens: [{ ...rat, id: 'kept-rat' }, orc] },
      { id: 'a', name: 'A', tokens: [] },
      { id: 'mill', name: 'Old mill', tokens: [rat] },
    ] as unknown as MapState[];
    expect(importableTokens(maps, 'a').map(({ id, mapName }) => [id, mapName])).toEqual([
      ['rat', 'Old mill'],
      ['kept', 'Orc patrol, The March'],
    ]);
  });

  it('are named as what is left when a token goes, or that the sheet goes too', () => {
    const { tokens, undo, maps } = setup();
    const told = () => undo.deleted.mock.lastCall![1];
    const pip = maps()[0].tokens[0];
    maps.update((all) => [
      { ...all[0], name: 'Old mill', tokens: [{ ...pip, characterId: 'orc' }] },
      { ...march, tokens: [orc, { ...orc, id: 'alone', label: 'Ogre', characterId: 'ogre' }] },
    ]);
    tokens.removeToken('pip');
    expect(told()).toBe('Pip taken off Old mill. Still in Orc patrol');
    tokens.removeToken('kept');
    expect(told()).toBe('Orc taken out of Orc patrol. Still on Old mill');
    tokens.removeToken('alone');
    expect(told()).toBe('Ogre deleted, with its sheet');
  });

  it('are added there, numbered on, as one step and with no place', async () => {
    const { tokens, undo, maps, store } = setup();
    const addToParty = vi.spyOn(TestBed.inject(TravelCommands), 'addToParty').mockReturnValue();
    maps.update((all) => [{ ...all[0], travel, tokens: [{ ...orc, label: 'Orc 4' }] }, all[1]]);
    const added = await tokens.addToken({
      ...{ ...newNpc, label: 'Orc', image: null },
      ...{ count: 2, partyId: 'p' },
    });
    expect(added).toEqual(['Orc 5', 'Orc 6']);
    expect(undo.adding).toHaveBeenCalledWith('m1', true);
    expect(store.addToken).not.toHaveBeenCalled();
    expect(addToParty.mock.calls).toEqual(
      added.map((label) => [
        ...['m1', 'p'],
        expect.objectContaining({ type: 'NPC', label, x: 0, y: 0 }),
        'r-token',
      ]),
    );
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

describe('BoardTokens', () => {
  it('puts the original on the tokens just added, on Use the original, and on no other with the picture', async () => {
    const { tokens, store, maps, upload, shrink } = setup();
    shrink.mockResolvedValueOnce(new File(['x'], 'orc.webp'));
    const useOriginal = async () => {
      const notices = TestBed.inject(NoticeService);
      notices.act(notices.notices().find((n) => n.action?.label === 'Use the original')!.id);
      await upload('original');
    };
    const token = (id: string, label: string, imageId: string): Token => ({
      ...base,
      id,
      label,
      imageId,
    });
    const put = (...all: Token[]) =>
      maps.update((list) => list.map((m) => (m.id === 'm1' ? { ...m, tokens: all } : m)));
    put(token('old', 'Orc 1', 'small'));

    const adding = tokens.addToken({ ...newNpc, label: 'Orc [1-2]' });
    await upload('small');
    await adding;
    put(
      token('old', 'Orc 1', 'small'),
      token('new1', 'Orc 1', 'small'),
      token('new2', 'Orc 2', 'another since'),
      token('other', 'Wolf', 'small'),
    );
    await useOriginal();

    expect(store.updateToken).toHaveBeenCalledOnce();
    expect(store.updateToken.mock.calls[0][0]).toMatchObject({
      tokenId: 'new1',
      imageId: 'original',
    });
  });

  it.each([
    ['still has the smaller picture', 'small', 1],
    ['has got another since', 'another', 0],
  ])('puts the original on a token that %s', async (_when, imageId, times) => {
    const { tokens, store, maps, upload, shrink } = setup();
    shrink.mockResolvedValueOnce(new File(['x'], 'orc.webp'));
    const useOriginal = async () => {
      const notices = TestBed.inject(NoticeService);
      notices.act(notices.notices().find((n) => n.action?.label === 'Use the original')!.id);
      await upload('original');
    };
    const show = (shown: string | null) =>
      maps.update((list) =>
        list.map((m) =>
          m.id === 'm1' ? { ...m, tokens: [{ ...base, id: 't1', imageId: shown }] } : m,
        ),
      );
    show(null);
    const setting = tokens.setTokenPicture('t1', new File(['x'], 'orc.png'));
    await upload('small');
    await setting;
    expect(store.updateToken).toHaveBeenCalledOnce();
    store.updateToken.mockClear();

    show(imageId);
    await useOriginal();
    expect(store.updateToken).toHaveBeenCalledTimes(times);
  });

  it('leaves the picture taken from a token while another was uploaded', async () => {
    const { tokens, store, upload } = setup();
    const setting = tokens.setTokenPicture('pip', new File(['x'], 'spoiler.png'));
    await vi.waitFor(() => expect(store.uploadImage).toHaveBeenCalled());
    tokens.clearTokenPicture('pip');
    await upload('spoiler');
    await setting;
    expect(store.updateToken.mock.calls.map(([t]) => t.imageId)).toEqual([null]);
  });

  it('sends no token as a board that is being loaded has it', async () => {
    const { tokens, store, upload } = setup();
    const setting = tokens.setTokenPicture('pip', new File(['x'], 'pip.png'));
    store.boardIsCurrent.set(false);
    await upload('img');
    await setting;
    expect(store.updateToken).not.toHaveBeenCalled();
    expect(store.latestError()?.text).toContain('hoose the picture again');
  });

  it('puts new tokens where the view was when asked, on that map, even when another one is shown by the time the picture is up', async () => {
    const { tokens, store, shownMap, upload } = setup();

    const adding = tokens.addToken(newNpc);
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
    const { tokens, store, undo } = setup();

    await tokens.addToken({ ...newNpc, image: null });
    await tokens.addToken({ ...newNpc, type: 'PC', label: 'Aria', image: null });

    // Each add is one step to undo, on the map they went onto, which each command's request id joins.
    expect(undo.adding.mock.calls).toEqual([
      ['m1', false],
      ['m1', false],
    ]);
    expect(store.addToken.mock.calls.map(([, , requestId]) => requestId)).toEqual([
      'r-token',
      'r-token',
      'r-token',
    ]);
    // The NPC area is the bottom two rows; Pip stands on its second square.
    expect(store.addToken.mock.calls.map(([t]) => [t.label, t.x, t.y])).toEqual([
      ['Orc 1', 35, 18 * 70 + 35],
      ['Orc 2', 175, 18 * 70 + 35],
      ['Aria', 35, 35],
    ]);
  });

  it('copies PCs to the PC area and NPCs to the NPC area', () => {
    const { tokens, store, maps } = setup();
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

    tokens.importTokens(['rat', 'aria']);

    expect(store.copyTokens).toHaveBeenCalledWith(
      ['rat', 'aria'],
      400,
      300,
      [
        { x: 35, y: 18 * 70 + 35 },
        { x: 35, y: 35 },
      ],
      'r-token',
    );
  });

  it('numbers NPCs on from those of the map and those added lately, keeping a lone one as named', async () => {
    const { tokens, store, maps, shownMap } = setup();
    const add = (label: string, count?: number) =>
      tokens.addToken({ ...newNpc, label, image: null, count });
    const added = () => store.addToken.mock.calls.map(([t]) => t.label);

    await add('Orc');
    await add('Orc'); // the first is not on the map yet: it counts all the same
    await add('Orc', 3);
    expect(added()).toEqual(['Orc', 'Orc 2', 'Orc 3', 'Orc 4', 'Orc 5']);

    store.addToken.mockClear();
    maps.update(([first, ...rest]) => [
      { ...first, tokens: [...first.tokens, { ...base, id: 'w', label: 'Wolf 4' }] },
      ...rest,
    ]);
    await add('Wolf', 2);
    await add('Rat [2-3]', 5); // a range sets how many
    await add('Bat', 0);
    await add('Orc 9'); // a number of its own stays
    await add('Goblin 3', 3); // and the others are numbered on after it
    await add('Wolf 2', 2); // after the highest of that name
    expect(added()).toEqual([
      'Wolf 5',
      'Wolf 6',
      'Rat 2',
      'Rat 3',
      'Bat',
      'Orc 9',
      'Goblin 3',
      'Goblin 4',
      'Goblin 5',
      'Wolf 2',
      'Wolf 7',
    ]);

    store.addToken.mockClear();
    shownMap.set('m2'); // another map numbers its own
    await add('Orc', 2);
    expect(added()).toEqual(['Orc 1', 'Orc 2']);
  });

  it('adds the NPCs a form rolled, each with its sheet, named as rolled unless a name is given', async () => {
    const { tokens, store } = setup();
    const sheet = (total: number) => ({ stats: {}, skills: {}, hp: { total, locations: {} } });
    const rolled = [
      { name: 'Orch', sheet: sheet(9), description: 'Grim' },
      { name: 'Orch', sheet: sheet(14), description: null },
      { name: null, sheet: sheet(11), description: 'Lost' },
    ];
    const added = () =>
      store.addToken.mock.calls.map(([t]) => [t.label, t.sheet?.hp.total, t.description]);

    // Without a name, each is named as it rolled (numbered as Add to Map numbers them), with its description.
    await tokens.addToken({ ...newNpc, label: ' ', description: null, image: null, rolled });
    expect(added()).toEqual([
      ['Orch 1', 9, 'Grim'],
      ['Orch 2', 14, null],
      ['NPC', 11, 'Lost'],
    ]);

    // A name and a description given go to them all; the count is how many rolled.
    store.addToken.mockClear();
    await tokens.addToken({
      ...newNpc,
      label: 'Guard',
      description: 'On watch',
      image: null,
      count: 1,
      rolled: rolled.slice(0, 2),
    });
    expect(added()).toEqual([
      ['Guard 1', 9, 'On watch'],
      ['Guard 2', 14, 'On watch'],
    ]);

    // A PC takes none of it.
    store.addToken.mockClear();
    await tokens.addToken({ ...newNpc, type: 'PC', label: 'Aria', image: null, rolled });
    expect(added()).toEqual([['Aria', undefined, newNpc.description]]);
  });

  it('adds at most 50 NPCs at once, and forgets those added lately after a while', async () => {
    vi.useFakeTimers();
    try {
      const { tokens, store } = setup();
      await tokens.addToken({ ...newNpc, label: 'Rat', image: null, count: 80 });
      expect(store.addToken).toHaveBeenCalledTimes(50);
      expect(store.addToken.mock.lastCall![0].label).toBe('Rat 50');

      store.addToken.mockClear();
      vi.advanceTimersByTime(10_001); // by now the server has told of those on the map
      await tokens.addToken({ ...newNpc, label: 'Rat', image: null });
      expect(store.addToken.mock.lastCall![0].label).toBe('Rat');
    } finally {
      vi.useRealTimers();
    }
  });

  it('puts a big new NPC on whole free squares of its area, sending its size', async () => {
    const { tokens, store } = setup();

    await tokens.addToken({ ...newNpc, label: 'Ogre', image: null, size: 2 });

    // Pip stands on the NPC area's second square: the first two squares free across are the third and fourth.
    expect(store.addToken.mock.calls.map(([t]) => [t.label, t.size, t.x, t.y])).toEqual([
      ['Ogre', 2, 210, 19 * 70],
    ]);
  });

  it('on a hex map puts new NPCs and copies in the middles of free hexes of their area', async () => {
    const { tokens, store, maps } = setup();
    maps.update((all) => all.map((m) => ({ ...m, gridShape: 'HEX_POINTY' as const })));

    await tokens.addToken({ ...newNpc, label: 'Orc [1-2]', image: null });

    const placed = store.addToken.mock.calls.map(([t]) => ({ x: t.x, y: t.y }));
    expect(placed).toHaveLength(2);
    for (const spot of placed) {
      expect(spot).toEqual(hexCenter('HEX_POINTY', hexAt('HEX_POINTY', spot.x, spot.y)));
    }
    expect(placed[0]).not.toEqual(placed[1]);

    maps.update((all) => [
      all[0],
      { ...all[1], tokens: [{ ...base, id: 'rat', type: 'NPC', label: 'Rat' }] },
    ]);
    tokens.importTokens(['rat']);
    const [copied] = store.copyTokens.mock.calls[0][3];
    expect(copied).toEqual(hexCenter('HEX_POINTY', hexAt('HEX_POINTY', copied.x, copied.y)));
  });

  it('copies those taken along, with one notice of how many in place of where they went', () => {
    const { tokens, store, maps, undo } = setup();
    const announce = vi.spyOn(TestBed.inject(BoardPlacing), 'announceArrivals');
    maps.update((all) => [{ ...all[0], name: 'Old mill' }, ...all.slice(1)]);
    tokens.importTokens(['rat'], true);
    expect(store.copyTokens).toHaveBeenCalledOnce();
    expect(announce).not.toHaveBeenCalled();
    const [mapId, fresh, told] = undo.adding.mock.lastCall as unknown as [
      string,
      boolean,
      (n: number) => string,
    ];
    expect([mapId, fresh, told(7)]).toEqual(['m1', false, '7 added to Old mill']);
  });

  it('copies a big token onto whole free squares, and the next beside it', () => {
    const { tokens, store, maps } = setup();
    maps.update((all) => [
      all[0],
      {
        ...all[1],
        tokens: [
          { ...base, id: 'ogre', type: 'NPC', label: 'Ogre', size: 2 },
          { ...base, id: 'rat', type: 'NPC', label: 'Rat', size: 0.5 },
        ],
      },
    ]);

    tokens.importTokens(['ogre', 'rat']);

    expect(store.copyTokens).toHaveBeenCalledWith(
      ['ogre', 'rat'],
      400,
      300,
      [
        { x: 210, y: 19 * 70 },
        { x: 35, y: 18 * 70 + 35 },
      ],
      'r-token',
    );
  });

  it('sends a new size with the rest of the token as it is', () => {
    const { tokens, store } = setup();

    tokens.setTokenSize('pip', 3);

    expect(store.updateToken).toHaveBeenCalledWith(
      { tokenId: 'pip', label: 'Pip', color: expect.any(String), imageId: null, size: 3 },
      'm1',
    );
  });

  it('removes a token at once, offering to undo it, and lets go of it when it was selected', () => {
    const { tokens, selection, store, undo } = setup();
    selection.selectToken('pip');

    tokens.removeToken('pip');

    const undoId = store.removeToken.mock.calls[0][1];
    expect(store.removeToken).toHaveBeenCalledWith('pip', undoId);
    expect(undo.deleted).toHaveBeenCalledWith(
      undoId,
      'Pip deleted, with its sheet',
      expect.any(Function),
    );
    undo.deleted.mock.calls[0][2]('again'); // redone
    expect(store.removeToken).toHaveBeenLastCalledWith('pip', 'again');
    expect(selection.selectedId()).toBeNull();
  });

  it('changes the named token on its own map, keeping its other fields', () => {
    const { tokens, store, shownMap } = setup();
    shownMap.set('m2');

    tokens.setTokenColor('pip', '#123456');

    expect(store.updateToken).toHaveBeenCalledWith(
      { tokenId: 'pip', label: 'Pip', color: '#123456', imageId: null },
      'm1',
    );
  });
});

describe('BoardTokens: above the ground', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const pip = (maps: () => MapState[]) => maps()[0].tokens.find((t) => t.id === 'pip')!;
  /** Gives the first map room above and below the ground, as the server's echo does. */
  const room = (maps: WritableSignal<MapState[]>, highestAbove: number, deepestBelow = 0) =>
    maps.update((all) => all.map((m, i) => (i === 0 ? { ...m, highestAbove, deepestBelow } : m)));
  /** Puts Pip at a height, as the server's echo does. */
  const at = (maps: WritableSignal<MapState[]>, elevation: number) =>
    maps.update((all) =>
      all.map((m) => ({
        ...m,
        tokens: m.tokens.map((t) => (t.id === 'pip' ? { ...t, elevation } : t)),
      })),
    );

  it('shows each key press at once, and sends the height once the presses stop, as one step to undo', () => {
    const { tokens, store, undo, maps } = setup();
    room(maps, 10);

    tokens.stepElevation(pip(maps), 1);
    tokens.stepElevation(pip(maps), 5);
    vi.advanceTimersByTime(ELEVATION_SEND_MS - 1);
    tokens.stepElevation(pip(maps), 1);
    expect(pip(maps).elevation).toBe(7);
    expect(store.setTokenElevation).not.toHaveBeenCalled();

    vi.advanceTimersByTime(ELEVATION_SEND_MS);
    expect(store.setTokenElevation).toHaveBeenCalledExactlyOnceWith('pip', 7, 'm1');
    expect(undo.elevationChanged).toHaveBeenCalledExactlyOnceWith('m1', 'pip', 0);
  });

  it('builds on the height waiting to go even when the board shows another meanwhile', () => {
    const { tokens, store, maps } = setup();
    room(maps, 10);

    tokens.stepElevation(pip(maps), 5);
    // An echo of some other change to Pip puts it back on the ground here.
    at(maps, 0);
    tokens.stepElevation(pip(maps), 1);
    vi.advanceTimersByTime(ELEVATION_SEND_MS);

    expect(store.setTokenElevation).toHaveBeenCalledExactlyOnceWith('pip', 6, 'm1');
  });

  it('sends nothing when it ends where it began, or once the PC/NPC is gone', () => {
    const { tokens, store, undo, maps } = setup();
    room(maps, 10);

    tokens.stepElevation(pip(maps), 1);
    tokens.stepElevation(pip(maps), -1);
    vi.advanceTimersByTime(ELEVATION_SEND_MS);
    tokens.setElevation('pip', 3);
    maps.update((all) => all.map((m) => ({ ...m, tokens: [] })));
    vi.advanceTimersByTime(ELEVATION_SEND_MS);
    tokens.setElevation('pip', 4); // gone: nothing to show

    expect(store.setTokenElevation).not.toHaveBeenCalled();
    expect(undo.elevationChanged).not.toHaveBeenCalled();
    expect(store.showTokenElevation).toHaveBeenCalledTimes(3);
  });

  it("keeps the keys within the map's limits, a held key stopping at the ground once", () => {
    const { tokens, maps } = setup();
    room(maps, 2, 2);
    const heights = (steps: [number, boolean][]) =>
      steps.map(([by, held]) => {
        tokens.stepElevation(pip(maps), by, held);
        return pip(maps).elevation;
      });

    expect(
      heights([
        [1, false],
        [1, true],
        [1, true],
      ]),
    ).toEqual([1, 2, 2]);
    expect(
      heights([
        [-1, false],
        [-1, true],
        [-1, true],
        [-1, false],
        [-1, true],
        [-1, true],
      ]),
    ).toEqual([1, 0, 0, -1, -2, -2]);
    // A step of five lands on the ground rather than crossing it.
    expect(
      heights([
        [5, false],
        [5, false],
      ]),
    ).toEqual([0, 2]);
  });

  it('on a map that keeps everybody on the ground, tells the GM once where to give it room', () => {
    const { tokens, store, view, maps } = setup();
    const notices = TestBed.inject(NoticeService);

    tokens.stepElevation(pip(maps), 1);
    tokens.stepElevation(pip(maps), -1);

    expect(store.showTokenElevation).not.toHaveBeenCalled();
    expect(notices.notices()).toHaveLength(1);
    const [told] = notices.notices();
    expect(told.text).toBe(
      'This map keeps PCs and NPCs on the ground. Give it room under Map › Scale, or type a height in the editor.',
    );
    expect(told.action?.label).toBe('Show');
    notices.act(told.id);
    expect(view.showMapPanel).toHaveBeenCalledOnce();
    tokens.stepElevation(pip(maps), 1);
    expect(notices.notices()).toEqual([]);
  });

  it('tells a player too, once, without a way to change it', () => {
    const { tokens, store, maps } = setup();
    store.viewer.set({ role: 'PLAYER', participantId: 'p1' });
    const notices = TestBed.inject(NoticeService);

    tokens.stepElevation(pip(maps), 1);
    tokens.stepElevation(pip(maps), 1);

    expect(notices.notices().map((n) => [n.text, n.action])).toEqual([
      ['This map keeps PCs and NPCs on the ground.', null],
    ]);
  });

  it('says nothing at the limits of a map that gives room', () => {
    const { tokens, maps } = setup();
    room(maps, 1);

    tokens.stepElevation(pip(maps), -1);
    tokens.stepElevation(pip(maps), 1);
    tokens.stepElevation(pip(maps), 1);

    expect(pip(maps).elevation).toBe(1);
    expect(TestBed.inject(NoticeService).notices()).toEqual([]);
  });

  it('takes a typed height in whole squares within what the server takes, below the ground too, from the GM anywhere', () => {
    const { tokens, store, maps } = setup();

    tokens.setElevation('pip', -2.4);
    expect(pip(maps).elevation).toBe(-2);
    tokens.setElevation('pip', 5000);
    vi.advanceTimersByTime(ELEVATION_SEND_MS);

    expect(store.setTokenElevation).toHaveBeenCalledExactlyOnceWith('pip', 999, 'm1');
  });

  it("keeps a player's typed height within the map's limits, or toward them from where the GM put it", () => {
    const { tokens, store, maps } = setup();
    store.viewer.set({ role: 'PLAYER', participantId: 'p1' });
    room(maps, 3);

    tokens.setElevation('pip', 9);
    expect(pip(maps).elevation).toBe(3);
    tokens.setElevation('pip', -2);
    expect(pip(maps).elevation).toBe(0);
    vi.advanceTimersByTime(ELEVATION_SEND_MS);
    at(maps, -4);
    tokens.setElevation('pip', -6);
    expect(pip(maps).elevation).toBe(-4);
    tokens.setElevation('pip', -1);
    expect(pip(maps).elevation).toBe(-1);
  });

  it('sends a height still waiting when the board is left', () => {
    const { tokens, store } = setup();

    tokens.setElevation('pip', 2);
    TestBed.resetTestingModule();

    expect(store.setTokenElevation).toHaveBeenCalledExactlyOnceWith('pip', 2, 'm1');
  });
});

describe("BoardTokens: a map's limits above and below the ground", () => {
  /** The first map, with room 5 squares up and 2 down; Pip flies at 4, and the GM put Bat at 9, beyond the limits. */
  function lake() {
    const set = setup();
    set.maps.update((all) =>
      all.map((m, i) =>
        i === 0
          ? {
              ...m,
              highestAbove: 5,
              deepestBelow: 2,
              tokens: [
                { ...m.tokens[0], elevation: 4 },
                { ...m.tokens[0], id: 'bat', label: 'Bat', elevation: 9 },
                { ...m.tokens[0], id: 'eel', label: 'Eel', elevation: -2 },
              ],
            }
          : m,
      ),
    );
    return { ...set, notices: TestBed.inject(NoticeService) };
  }
  /** The server's echo: the limits, and the PCs/NPCs at their new heights. */
  const echo = (
    maps: WritableSignal<MapState[]>,
    limits: object,
    heights: Record<string, number>,
  ) =>
    maps.update((all) =>
      all.map((m, i) =>
        i === 0
          ? {
              ...m,
              ...limits,
              tokens: m.tokens.map((t) => ({ ...t, elevation: heights[t.id] ?? t.elevation })),
            }
          : m,
      ),
    );

  it('sends the new limits, and tells of the one moved into them, with Undo', () => {
    const { tokens, store, maps, notices } = lake();

    tokens.setElevationLimits({ highestAbove: 2 });
    echo(maps, { highestAbove: 2 }, { pip: 2 });

    expect(store.setElevationLimits).toHaveBeenCalledExactlyOnceWith({ highestAbove: 2 });
    const [told] = notices.notices();
    expect([told.text, told.action?.label]).toEqual(['Pip moved into the new range', 'Undo']);

    notices.act(told.id);
    expect(store.setElevationLimits).toHaveBeenLastCalledWith(
      { highestAbove: 5, deepestBelow: 2 },
      'm1',
    );
    expect(store.setTokenElevation.mock.calls).toEqual([['pip', 4, 'm1']]);
  });

  it('counts several moved, and takes changes made one after the other back together', () => {
    const { tokens, store, maps, notices } = lake();

    tokens.setElevationLimits({ highestAbove: 3 });
    echo(maps, { highestAbove: 3 }, { pip: 3 });
    tokens.setElevationLimits({ deepestBelow: 0 });
    echo(maps, { deepestBelow: 0 }, { eel: 0 });

    expect(notices.notices().map((n) => n.text)).toEqual(['2 PCs/NPCs moved into the new range']);
    notices.act(notices.notices()[0].id);
    expect(store.setElevationLimits).toHaveBeenLastCalledWith(
      { highestAbove: 5, deepestBelow: 2 },
      'm1',
    );
    expect(store.setTokenElevation.mock.calls).toEqual([
      ['pip', 4, 'm1'],
      ['eel', -2, 'm1'],
    ]);
  });

  it('leaves those the GM put beyond the limits, and keeps those the old limits would move where they are now', () => {
    const { tokens, store, maps, notices } = lake();

    tokens.setElevationLimits({ highestAbove: 1, deepestBelow: 4 });
    echo(maps, { highestAbove: 1, deepestBelow: 4 }, { pip: 1 });
    // Meanwhile Eel dives deeper, as the new limits allow and the old ones do not.
    echo(maps, {}, { eel: -4 });
    notices.act(notices.notices()[0].id);

    expect(store.setElevationLimits).toHaveBeenLastCalledWith(
      { highestAbove: 5, deepestBelow: 2 },
      'm1',
    );
    expect(store.setTokenElevation.mock.calls).toEqual([
      ['pip', 4, 'm1'],
      ['eel', -4, 'm1'],
    ]);
  });

  it('tells nothing when none moves, and sends nothing for the limits there are', () => {
    const { tokens, store, notices } = lake();

    tokens.setElevationLimits({ highestAbove: 5 });
    expect(store.setElevationLimits).not.toHaveBeenCalled();
    tokens.setElevationLimits({ highestAbove: 20, deepestBelow: 10 });

    expect(store.setElevationLimits).toHaveBeenCalledExactlyOnceWith({
      highestAbove: 20,
      deepestBelow: 10,
    });
    expect(notices.notices()).toEqual([]);
  });

  describe('with a party on a map with fog of war', () => {
    const ALL = btoa(String.fromCharCode(...new Uint8Array(75).fill(255)));
    const pc = (id: string, x: number, y: number, visionRadius: number): Token => ({
      ...base,
      id,
      label: id,
      characterId: id,
      type: 'PC',
      x,
      y,
      visionRadius,
    });
    function fogged(...tokens: Token[]) {
      const view = setup();
      view.maps.update((all) => [
        {
          ...all[0],
          fogEnabled: true,
          defaultVisionRadius: 5,
          walls: [],
          fog: {
            originX: 0,
            originY: 0,
            cellSize: 70,
            cols: 30,
            rows: 20,
            visible: ALL,
            explored: ALL,
          },
          tokens,
        },
        { ...all[1], tokens: [pc('Cy', 0, 0, 6), { ...pc('Rat', 0, 0, 0), type: 'NPC' }] },
      ]);
      const notices = TestBed.inject(NoticeService);
      return { ...view, told: () => notices.notices().map((n) => n.text) };
    }

    it('adds a PC beside the party, saying so when that is out of view', async () => {
      const { tokens, store, told } = fogged(pc('Ari', 1785, 1085, 6));
      await tokens.addToken({ ...newNpc, type: 'PC', label: 'Bo', image: null });
      expect(store.addToken.mock.lastCall![0]).toMatchObject({ label: 'Bo', x: 1855, y: 1085 });
      expect(told()).toEqual(['Bo is beside the party.']);
    });

    it("adds a player's PC beside their own", async () => {
      const own = { ...pc('Di', 385, 1015, 6), ownerParticipantId: 'p1' };
      const { tokens, store } = fogged(pc('Ari', 1785, 1085, 6), pc('Eve', 1715, 1085, 6), own);
      store.viewer.set({ role: 'PLAYER', participantId: 'p1' });
      await tokens.addToken({ ...newNpc, type: 'PC', label: 'Bo', image: null });
      expect(store.addToken.mock.lastCall![0]).toMatchObject({ x: 455, y: 1015 });
    });

    it('copies PCs beside the party, and NPCs to their area', () => {
      const { tokens, store } = fogged(pc('Ari', 1785, 1085, 6));
      tokens.importTokens(['Rat', 'Cy']);
      expect(store.copyTokens.mock.lastCall![3]).toEqual([
        { x: 35, y: 18 * 70 + 35 },
        { x: 1855, y: 1085 },
      ]);
    });

    it('activates vision where a PC stands, and brings one from the corner to the party first', () => {
      const { tokens, store, undo, told } = fogged(
        pc('Ari', 1785, 1085, 6),
        pc('Bo', 35, 35, 0),
        pc('Di', 1015, 385, 0),
      );
      tokens.activateVision(['Bo', 'Di']);
      expect(store.setVision.mock.calls).toEqual([['Di', 5]]);
      expect(undo.joinParty).toHaveBeenCalledExactlyOnceWith({
        kind: 'join',
        mapId: 'm1',
        joined: [
          {
            id: 'Bo',
            name: 'Bo',
            corner: { x: 35, y: 35 },
            party: { x: 1855, y: 1085 },
            visionRadius: 5,
          },
        ],
      });
      expect(told()).toEqual([]);
    });

    it('leaves a PC in the corner blind when there is no place for it yet, saying what to do', () => {
      const { tokens, store, maps, undo, told } = fogged(
        pc('Bo', 35, 35, 0),
        pc('Di', 1015, 385, 0),
      );
      tokens.activateVision(['Bo', 'Di']);
      expect(store.setVision.mock.calls).toEqual([['Di', 5]]);
      expect(told()[0]).toBe(
        'Bo is still in the corner, seeing nothing. Activate again to bring Bo to the party.',
      );

      maps.update((all) => [
        {
          ...all[0],
          fog: { ...all[0].fog!, visible: '' },
          tokens: [pc('Bo', 35, 35, 0), pc('Di', 1015, 385, 5)],
        },
        all[1],
      ]);
      tokens.activateVision(['Bo']);
      expect(told()).toContain(
        'There is no free place in view beside the party for Bo. Drag Bo there, then activate vision.',
      );
      expect(undo.joinParty).not.toHaveBeenCalled();
    });
  });
});
