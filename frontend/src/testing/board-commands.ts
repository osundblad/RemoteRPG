import { TokenUploads } from '../app/tokens/token-uploads.service';
import { PICTURE_LIGHTENER } from '../app/uploads/picture-uploads.service';
import { computed, signal } from '@angular/core';
import type { BoardTool } from '../app/core/board-tools';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { MapState, NewToken, Token } from '../app/core/models';
import { BoardCommands } from '../app/pages/board/board-commands';
import { BoardMapFiles } from '../app/pages/board/board-map-files';
import { BoardObjects } from '../app/pages/board/board-objects';
import { BoardPlacing } from '../app/pages/board/board-placing';
import { BoardSelection } from '../app/pages/board/board-selection';
import { BoardGrid } from '../app/pages/board/board-grid';
import { GridLineUp } from '../app/pages/board/grid-line-up';
import { BoardTokens } from '../app/pages/board/board-tokens';
import { BoardUndo } from '../app/pages/board/board-undo';
import { BoardView } from '../app/pages/board/board-view';
import { boardErrors, provideBoardStore } from './board-store';

/**
 * For the specs of the board page's commands (BoardCommands, BoardTokens, BoardObjects, BoardPlacing, BoardMapFiles):
 * the real ones, on two maps of a store and view of stand-ins, with the undo's calls recorded.
 */

export const base: Token = {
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

export function setupBoardCommands() {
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
  /** The campaign's tools of the board; none from the server (every one) unless a test sets them. */
  const tools = signal<BoardTool[] | undefined>(undefined);
  let uploaded!: (imageId: string) => void;
  const store = {
    board: computed(() => ({ maps: maps(), settings: { tools: tools() } })),
    me: signal({ sessionId: 's1' }),
    requireSessionId: () => 's1',
    setTools: vi.fn(),
    activeMap: computed(() => maps().find((m) => m.id === shownMap()) ?? null),
    activeMapId: computed(() => shownMap()),
    isGm: signal(true),
    seesAsGm: signal(true),
    viewAsPlayers: signal(false),
    /** The board is the GM's, and as the server has it. */
    boardIsCurrent: signal(true),
    viewer: signal<{ role: 'GM' | 'PLAYER'; participantId: string }>({
      role: 'GM',
      participantId: 'g1',
    }),
    ...boardErrors(),
    uploadImage: vi.fn(() => new Promise<string>((resolve) => (uploaded = resolve))),
    addToken: vi.fn(),
    setVision: vi.fn(),
    addObject: vi.fn(),
    copyTokens: vi.fn(),
    setPlacementAreas: vi.fn(),
    importObjects: vi.fn(() => Promise.resolve([{ id: 'o1', x: 1085, y: 1295 }])),
    removeToken: vi.fn(),
    updateToken: vi.fn(),
    // Shown here at once, as the store does.
    showTokenElevation: vi.fn((tokenId: string, elevation: number, mapId: string) =>
      maps.update((all) =>
        all.map((m) =>
          m.id === mapId
            ? { ...m, tokens: m.tokens.map((t) => (t.id === tokenId ? { ...t, elevation } : t)) }
            : m,
        ),
      ),
    ),
    setTokenElevation: vi.fn(),
    setElevationLimits: vi.fn(),
    setGridShape: vi.fn(),
    setImageScale: vi.fn(),
    setImageOffset: vi.fn(),
    updateObject: vi.fn(),
    eraseAlong: vi.fn(),
    eraseWallParts: vi.fn(),
    addWall: vi.fn(),
    addWalls: vi.fn(),
    styleWalls: vi.fn(),
    moveWalls: vi.fn(),
    placeWalls: vi.fn(),
    styleStrokes: vi.fn(),
    moveStrokes: vi.fn(),
    placeStrokes: vi.fn(),
    addStroke: vi.fn(),
    eraseStroke: vi.fn(),
    removeWall: vi.fn(),
  };
  // The view shows the middle of the board, away from the placement areas along its edges.
  const viewRect = signal({ x: 700, y: 350, width: 700, height: 700 });
  const view = {
    viewCenter: vi.fn(() => ({ x: 400, y: 300 })),
    viewRect: vi.fn(() => viewRect()),
    centerOn: vi.fn(),
    showMapPanel: vi.fn(),
  };
  const undo = {
    deleted: vi.fn(),
    moving: vi.fn(),
    moved: vi.fn(),
    /** Erases at once under the undo id u1, as if the sweep had begun with it. */
    erase: vi.fn((send: (undoId: string) => void) => send('u1')),
    rememberAdded: vi.fn(),
    /** Starts a step for what is added: each command to add a PC/NPC or object gets "r-token" or "r-object". */
    joinParty: vi.fn(),
    adding: vi.fn(() => (of: string) => `r-${of}`),
    added: vi.fn(),
    /** Adds the door at once, as the real one does. */
    addDoor: vi.fn((add: () => { ids: string[]; undoId: string }) => add()),
    wallsStyled: vi.fn(),
    wallsMoved: vi.fn(),
    wallsPlaced: vi.fn(),
    strokesStyled: vi.fn(),
    strokesMoved: vi.fn(),
    strokesPlaced: vi.fn(),
    elevationChanged: vi.fn(),
  };
  /** Uploads through the store, as it is; a test presses Use the original by calling what it was given. */
  const tokenUploads = {
    upload: vi.fn((_file: File, _useOriginal: (original: string, small: string) => void) =>
      store.uploadImage(),
    ),
  };
  /** Makes no picture smaller unless a test has it do so. */
  const lighten = vi.fn(async (_file: File, _large: number): Promise<File | null> => null);
  TestBed.configureTestingModule({
    providers: [
      BoardCommands,
      BoardPlacing,
      BoardObjects,
      BoardTokens,
      BoardGrid,
      GridLineUp,
      BoardMapFiles,
      BoardSelection,
      ...provideBoardStore(store),
      { provide: BoardUndo, useValue: undo },
      { provide: BoardView, useValue: view },
      { provide: TokenUploads, useValue: tokenUploads },
      { provide: PICTURE_LIGHTENER, useValue: lighten },
    ],
  });
  const upload = async (imageId: string) => {
    await new Promise((resolve) => setTimeout(resolve)); // the picture is looked at first
    uploaded(imageId);
    await new Promise((resolve) => setTimeout(resolve));
  };
  return {
    commands: TestBed.inject(BoardCommands),
    placing: TestBed.inject(BoardPlacing),
    objects: TestBed.inject(BoardObjects),
    tokens: TestBed.inject(BoardTokens),
    grid: TestBed.inject(BoardGrid),
    lineUp: TestBed.inject(GridLineUp),
    mapFiles: TestBed.inject(BoardMapFiles),
    selection: TestBed.inject(BoardSelection),
    store,
    undo,
    view,
    viewRect,
    maps,
    shownMap,
    tools,
    upload,
    lighten,
    tokenUploads,
  };
}

export const newNpc: NewToken = {
  type: 'NPC',
  label: 'Orc [1-2]',
  description: null,
  color: '#00ff00',
  ownerParticipantId: null,
  image: new File(['x'], 'orc.png'),
  imageId: null,
};
