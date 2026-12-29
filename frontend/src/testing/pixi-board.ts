import { Application, Container, FederatedPointerEvent, Point, Texture } from 'pixi.js';
import { Mock, vi } from 'vitest';
import { Floor, MapObject, Note, Stroke, Token, Wall } from '../app/core/models';
import { DEFAULT_ERASE_COLORS } from '../app/core/settings.service';
import type { BoardCallbacks, RenderState } from '../app/board/pixi/board-api';
import type { BoardContext, Viewer } from '../app/board/pixi/board-context';
import { Viewport } from '../app/board/pixi/viewport';
import { TextureCache } from '../app/board/texture-cache';
import { installPixiCanvas } from './pixi-canvas';

installPixiCanvas();

/** The canvas the board draws on in these tests, in pixels. */
export const SCREEN = { width: 800, height: 600 };

/** A stand-in for Pixi's application: only the screen's size and the canvas's place, which the view reads. */
export function fakeApp(): Application {
  return {
    screen: { ...SCREEN },
    canvas: {
      getBoundingClientRect: () => ({
        left: 0,
        top: 0,
        width: SCREEN.width,
        height: SCREEN.height,
      }),
    },
    renderer: { background: { color: 0 } },
  } as unknown as Application;
}

/**
 * A Pixi application that draws nothing, for making a whole {@link PixiBoard} in a test (there is no WebGL in jsdom):
 * a real stage to build the scene on and send pointer events to, a canvas, and the screen size of the tests.
 */
export function drawlessApp(): Application {
  const canvas = document.createElement('canvas');
  return {
    init: () => Promise.resolve(),
    stage: new Container(),
    canvas,
    screen: { x: 0, y: 0, ...SCREEN },
    renderer: { on: vi.fn(), background: { color: 0 }, events: { features: { move: true } } },
    render: vi.fn(),
    resize: vi.fn(),
    destroy: vi.fn(),
  } as unknown as Application;
}

/** Every callback of the board as a mock, to check what a piece of the board asked for. */
export type MockCallbacks = { [K in keyof BoardCallbacks]: Mock<BoardCallbacks[K]> };

/** A mock for every callback of the board, made the first time it is used. */
export function mockCallbacks(): MockCallbacks {
  return new Proxy({} as MockCallbacks, {
    get(target, key: string) {
      const mocks = target as unknown as Record<string, Mock>;
      mocks[key] ??= vi.fn();
      return mocks[key];
    },
  });
}

/** What a piece of the board is given in these tests, and the mocks to check what it did. */
export interface FakeBoard {
  board: BoardContext;
  callbacks: MockCallbacks;
  requestRender: Mock<() => void>;
  /** The board's world: what the view moves and zooms, which the layers are put in. */
  world: Container;
}

/**
 * A board context for testing its pieces (layers, the view) without a renderer: a real {@link Viewport} on an 800 by
 * 600 screen, a GM with the select tool, and mocks for the callbacks. Pictures load as Pixi's plain white texture.
 * {@code state} is the state last drawn, which some pieces read (the eraser, a placement area's drag); the map shown
 * is its map, or m1 (that of {@link renderState}).
 */
export function fakeBoard(
  viewer: Partial<Viewer> = {},
  state: RenderState | null = null,
): FakeBoard {
  const world = new Container();
  const requestRender = vi.fn<() => void>();
  const callbacks = mockCallbacks();
  const view = new Viewport(world, fakeApp(), document.createElement('div'), requestRender, () => {
    // the board would redraw what keeps its size on screen
  });
  const board: BoardContext = {
    app: fakeApp(),
    view,
    viewer: {
      tool: 'select',
      penColor: '#000000',
      penWidth: 4,
      wallColor: '#000000',
      wallThickness: 'THIN',
      wallCap: 'ROUND',
      eraseColors: DEFAULT_ERASE_COLORS,
      isGm: true,
      canDraw: true,
      canMoveAnyToken: true,
      playersMoveAnyPc: false,
      playersFrozen: false,
      myParticipantId: 'gm',
      doorThickness: 16,
      mediumWallThickness: 18,
      thickWallThickness: 30,
      tokenSnap: 'FREE',
      wallsStop: false,
      wallsRoute: false,
      wallsStopMyDrags: false,
      gridShape: 'SQUARES',
      selectedId: null,
      selectedObjectIds: new Set(),
      rotateHeld: false,
      pingOnHold: true,
      fadedNameOpacity: 0.3,
      moveDistances: 'ALL',
      shiftHeld: false,
      ...viewer,
    },
    callbacks,
    textures: new TextureCache(),
    loadTexture: () => Promise.resolve(Texture.WHITE),
    loadFloorTexture: () => Promise.resolve(Texture.WHITE),
    state: () => state,
    mapId: () => state?.mapId ?? 'm1',
    requestRender,
  };
  return { board, callbacks, requestRender, world };
}

/** A token as the server sends it, with these fields. */
export function token(fields: Partial<Token> & { id: string }): Token {
  return {
    type: 'NPC',
    label: fields.id,
    description: null,
    x: 0,
    y: 0,
    color: '#cc3333',
    ownerParticipantId: null,
    imageId: null,
    visionRadius: 0,
    revealed: true,
    characterId: null,
    rotation: 0,
    acted: false,
    states: [],
    wounds: [],
    ...fields,
  };
}

/** An object on the map as the server sends it, with these fields: a plain one-square box unless told otherwise. */
export function mapObject(fields: Partial<MapObject> & { id: string }): MapObject {
  return {
    name: fields.id,
    description: null,
    imageId: null,
    x: 0,
    y: 0,
    width: 1,
    height: 1,
    rotation: 0,
    playersCanMove: false,
    locked: false,
    revealed: true,
    blocksVision: false,
    round: false,
    stackOrder: 0,
    color: '#888888',
    visionLimit: null,
    opacity: 1,
    overheadImageId: null,
    ...fields,
  };
}

/** A note's booklet as the server sends it to the GM, with these fields. */
export function note(fields: Partial<Note> & { id: string }): Note {
  return { title: fields.id, playerText: '', gmText: '', x: 0, y: 0, revealed: true, ...fields };
}

/** A drawing as the server sends it, with these fields: a black line drawn by the GM. */
export function stroke(fields: Partial<Stroke> & { id: string; points: number[] }): Stroke {
  return { color: '#000000', width: 4, playerDrawn: false, authorParticipantId: null, ...fields };
}

/** A wall (or door, or window) as the server sends it, with these fields: a plain wall in the old colors. */
export function wall(fields: Partial<Wall> & { id: string }): Wall {
  return {
    x1: 0,
    y1: 0,
    x2: 140,
    y2: 0,
    kind: 'WALL',
    doorOpen: false,
    revealed: false,
    color: null,
    ...fields,
  };
}

/** What the board draws: an empty 20 by 15 squares map seen by the GM, with these fields. */
export function renderState(fields: Partial<RenderState> = {}): RenderState {
  return {
    mapId: 'm1',
    selectedPartyId: null,
    originX: 0,
    originY: 0,
    worldWidth: 1400,
    worldHeight: 1050,
    showGrid: true,
    hatching: false,
    hatchingColor: null,
    gridColor: '#000000',
    gridOpacity: 0.3,
    backgroundColor: '#ffffff',
    imageScale: 1,
    imageOffsetX: 0,
    imageOffsetY: 0,
    tokens: [],
    strokes: [],
    walls: [],
    notes: [],
    objects: [],
    floors: [],
    travel: null,
    travelPictureUrl: null,
    fog: null,
    dark: false,
    ambientLight: '#000000',
    bakedLighting: false,
    glows: [],
    mapUrl: null,
    myParticipantId: 'gm',
    isGm: true,
    playersDraw: true,
    playersMoveAnyPc: false,
    playersFrozen: false,
    doorThickness: 16,
    mediumWallThickness: 18,
    thickWallThickness: 30,
    tokenSnap: 'FREE',
    wallsStopTokens: false,
    wallsRouteTokens: false,
    exploresWays: false,
    pcArea: null,
    gridShape: 'SQUARES',
    square: { size: 1.5, unit: 'm' },
    diagonals: 'EACH_COUNTS_ONE',
    coneDegrees: 53,
    turn: null,
    measureColor: '#ff8800',
    measuresPrivate: true,
    othersDrags: new Map(),
    turnsEnabled: false,
    statesEnabled: false,
    campaignStates: [],
    showStateTurns: true,
    tokenImageUrl: (id: string) => `/images/${id}`,
    objectImageUrl: (id: string) => `/images/${id}`,
    floorImageUrl: (id: string) => `/images/${id}`,
    ...fields,
  };
}

/** A floor as the server sends it, with these fields: two squares by two of one texture. */
export function floor(fields: Partial<Floor> & { id: string }): Floor {
  return {
    name: fields.id,
    points: [0, 0, 140, 0, 140, 140, 0, 140],
    imageId: 'planks',
    tileSquares: 2,
    rotation: 0,
    offsetX: 0,
    offsetY: 0,
    softEdge: 0,
    opacity: 1,
    stackOrder: 1,
    ...fields,
  };
}

/** A press at a point on the screen (canvas pixels), as Pixi hands it to a layer; with Shift when asked. */
export function press(x: number, y: number, shiftKey = false): FederatedPointerEvent {
  return { global: new Point(x, y), shiftKey } as unknown as FederatedPointerEvent;
}
