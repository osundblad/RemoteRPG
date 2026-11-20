import { HttpErrorResponse } from '@angular/common/http';
import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { BoardStore } from '../../core/board.store';
import { MapState, NewToken, Token } from '../../core/models';
import {
  BoardCommands,
  expandRange,
  importableTokens,
  tokenUpdate,
  uploadFailure,
} from './board-commands';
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

describe('expandRange', () => {
  it('expands an ascending [n-m] range into one name per number', () => {
    expect(expandRange('Orc [2-5]')).toEqual(['Orc 2', 'Orc 3', 'Orc 4', 'Orc 5']);
  });

  it('keeps text around the range and trims the result', () => {
    expect(expandRange('Guard [1-2] (north)')).toEqual(['Guard 1 (north)', 'Guard 2 (north)']);
  });

  it('leaves a plain name alone', () => {
    expect(expandRange('Goblin')).toEqual(['Goblin']);
  });

  it('ignores a descending or absurdly large range', () => {
    expect(expandRange('Orc [5-2]')).toEqual(['Orc [5-2]']);
    expect(expandRange('Orc [1-9999]')).toEqual(['Orc [1-9999]']);
  });
});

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

describe('uploadFailure', () => {
  it("gives the server's reason when it sent one", () => {
    const rejected = new HttpErrorResponse({
      status: 400,
      error: { message: 'Only PNG, JPEG, GIF and WebP images are supported' },
    });
    expect(uploadFailure('object image', rejected)).toBe(
      'Could not upload the object image: Only PNG, JPEG, GIF and WebP images are supported',
    );
  });

  it('explains a file that is too large, a server that is down and other failures', () => {
    expect(uploadFailure('token image', new HttpErrorResponse({ status: 413 }))).toBe(
      'Could not upload the token image: the file is larger than 100 MB',
    );
    expect(uploadFailure('token image', new HttpErrorResponse({ status: 0 }))).toBe(
      'Could not upload the token image: the server cannot be reached',
    );
    expect(uploadFailure('token image', new HttpErrorResponse({ status: 500 }))).toBe(
      'Could not upload the token image: the server answered 500',
    );
    expect(uploadFailure('object image', new Error('Not in a session'))).toBe(
      'Could not upload the object image: Not in a session',
    );
    expect(uploadFailure('object image', 'odd')).toBe('Could not upload the object image.');
  });
});

describe('BoardCommands', () => {
  function setup() {
    const maps = signal([
      { id: 'm1', tokens: [{ ...base, id: 'pip', label: 'Pip' }], objects: [] },
      { id: 'm2', tokens: [], objects: [] },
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
      removeToken: vi.fn(),
      updateToken: vi.fn(),
    };
    const view = { viewCenter: vi.fn(() => ({ x: 400, y: 300 })) };
    const undo = { deleted: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        BoardCommands,
        BoardSelection,
        { provide: BoardStore, useValue: store },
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
