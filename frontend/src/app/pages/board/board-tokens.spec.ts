import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MapState, Token } from '../../core/models';
import { ELEVATION_SEND_MS, importableTokens, tokenUpdate } from './board-tokens';
import { base, newNpc, setupBoardCommands as setup } from '../../../testing/board-commands';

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

describe('BoardTokens', () => {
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
    const { tokens, store } = setup();

    await tokens.addToken({ ...newNpc, image: null });
    await tokens.addToken({ ...newNpc, type: 'PC', label: 'Aria', image: null });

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

    expect(store.copyTokens).toHaveBeenCalledWith(['rat', 'aria'], 400, 300, [
      { x: 35, y: 18 * 70 + 35 },
      { x: 35, y: 35 },
    ]);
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

    expect(store.copyTokens).toHaveBeenCalledWith(['ogre', 'rat'], 400, 300, [
      { x: 210, y: 19 * 70 },
      { x: 35, y: 18 * 70 + 35 },
    ]);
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
    expect(undo.deleted).toHaveBeenCalledWith(undoId, 'Pip deleted');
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

  it('shows each key press at once, and sends the height once the presses stop, as one step to undo', () => {
    const { tokens, store, undo, maps } = setup();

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

    tokens.stepElevation(pip(maps), 5);
    // An echo of some other change to Pip puts it back on the ground here.
    maps.update((all) =>
      all.map((m) => ({ ...m, tokens: m.tokens.map((t) => ({ ...t, elevation: 0 })) })),
    );
    tokens.stepElevation(pip(maps), 1);
    vi.advanceTimersByTime(ELEVATION_SEND_MS);

    expect(store.setTokenElevation).toHaveBeenCalledExactlyOnceWith('pip', 6, 'm1');
  });

  it('sends nothing when it ends where it began, or once the PC/NPC is gone', () => {
    const { tokens, store, undo, maps } = setup();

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

  it('takes a typed height in whole squares within what the server takes, below the ground too', () => {
    const { tokens, store, maps } = setup();

    tokens.setElevation('pip', -2.4);
    expect(pip(maps).elevation).toBe(-2);
    tokens.setElevation('pip', 5000);
    vi.advanceTimersByTime(ELEVATION_SEND_MS);

    expect(store.setTokenElevation).toHaveBeenCalledExactlyOnceWith('pip', 999, 'm1');
  });

  it('sends a height still waiting when the board is left', () => {
    const { tokens, store } = setup();

    tokens.setElevation('pip', 2);
    TestBed.resetTestingModule();

    expect(store.setTokenElevation).toHaveBeenCalledExactlyOnceWith('pip', 2, 'm1');
  });
});
