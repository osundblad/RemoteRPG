import { signal, WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Mock, vi } from 'vitest';
import {
  CharacterSheet,
  DEFAULT_SQUARE,
  GridShape,
  SquareScale,
  TokenSnap,
} from '../app/core/models';
import { ElevationRange } from '../app/board/elevation';
import { BoardActions } from '../app/pages/board/board-actions';
import type { StairsInHand } from '../app/pages/board/board-stairs';
import type { LineUpState } from '../app/pages/board/grid-line-up';

// A helper for the specs, outside any spec file (see zip.ts): the panels' stand-in for the board page's BoardActions.

type Actions = Omit<
  BoardActions,
  | 'isGm'
  | 'away'
  | 'square'
  | 'tokenSnap'
  | 'gridShape'
  | 'elevationRange'
  | 'changedSheet'
  | 'editingAreas'
  | 'lineUpState'
  | 'stairsInHand'
  | 'nextStairsTag'
  | 'sheetWindows'
  | 'sheetEditRequests'
  | 'selectedObjectIds'
>;

/**
 * BoardActions with every action a mock, and the GM role, who is away, the shown map's square, token placement, grid shape and room above and below the ground, the latest sheet change, whether the placement areas are
 * being edited, how far Line up the grid... has got, the + Stairs tool and its next tag, the open sheet windows (and those asked to open their form) and the objects selected as signals a spec sets (selecting objects updates the
 * last).
 */
export type BoardActionsDouble = { [K in keyof Actions]: Mock<Actions[K]> } & {
  isGm: WritableSignal<boolean>;
  away: WritableSignal<ReadonlySet<string>>;
  square: WritableSignal<SquareScale>;
  tokenSnap: WritableSignal<TokenSnap>;
  gridShape: WritableSignal<GridShape>;
  elevationRange: WritableSignal<ElevationRange>;
  selectedObjectIds: WritableSignal<ReadonlySet<string>>;
  changedSheet: WritableSignal<CharacterSheet | null>;
  editingAreas: WritableSignal<boolean>;
  lineUpState: WritableSignal<LineUpState | null>;
  stairsInHand: WritableSignal<StairsInHand | null>;
  nextStairsTag: WritableSignal<string>;
  sheetWindows: WritableSignal<readonly string[]>;
  sheetEditRequests: WritableSignal<ReadonlySet<string>>;
};

/** Says that a spec reached a sheet it did not set up, as the real store does without a campaign. */
const noSheet = () => Promise.reject(new Error('No sheet in this spec'));

/**
 * A stand-in for BoardActions: actions do nothing (those that answer resolve at once), the image searches find
 * nothing, image URLs are empty, and the sheet calls fail until a spec gives them an answer. Provide it with
 * {@code { provide: BoardActions, useValue: actions }} and check what the panel asked for on its mocks.
 */
export function boardActionsDouble(): BoardActionsDouble {
  const done = async () => undefined;
  // The object selection behaves as the real one does, unless a spec mocks it otherwise.
  const selectedObjectIds = signal<ReadonlySet<string>>(new Set());
  return {
    imageUrl: vi.fn(() => ''),
    loadBackgrounds: vi.fn(async () => []),
    loadTokenImages: vi.fn(async () => []),
    loadObjectImages: vi.fn(async () => []),
    rejoinLink: vi.fn(async () => ''),
    contentBounds: vi.fn(() => null),
    pictureSize: vi.fn(() => null),
    removeParticipant: vi.fn(),
    setParticipantRole: vi.fn(),
    addMember: vi.fn(done),
    offerOwnership: vi.fn(),
    withdrawOffer: vi.fn(),
    answerOffer: vi.fn(done),
    updateSettings: vi.fn(),
    raiseHand: vi.fn(),
    lowerHand: vi.fn(),
    setAway: vi.fn(),
    takeChangedRules: vi.fn(() => false),
    goAwayPausing: vi.fn(),
    comeBack: vi.fn(),
    takeBackKnowingly: vi.fn(() => false),
    playSafetyCard: vi.fn(),
    uploadMap: vi.fn(done),
    importMapInPlace: vi.fn(async () => true),
    importVttInPlace: vi.fn(done),
    shownMapIsBlank: vi.fn(() => true),
    exportMap: vi.fn(async () => true),
    chooseBackground: vi.fn(done),
    clearBackground: vi.fn(done),
    setBackgroundColor: vi.fn(),
    growMap: vi.fn(),
    fitBoardToPicture: vi.fn(),
    leftOffBoard: vi.fn(() => null),
    setGridVisible: vi.fn(),
    setHatching: vi.fn(),
    setHatchingColor: vi.fn(),
    setScale: vi.fn(),
    setTokenSnap: vi.fn(),
    setWallsStopTokens: vi.fn(),
    setWallsRouteTokens: vi.fn(),
    setExploreAlongWay: vi.fn(),
    setGridShape: vi.fn(),
    setElevationLimits: vi.fn(),
    setGridColor: vi.fn(),
    setGridOpacity: vi.fn(),
    setImageScale: vi.fn(),
    setImageOffset: vi.fn(),
    updateFogSettings: vi.fn(),
    setDefaultVision: vi.fn(),
    editingAreas: signal(false),
    setEditingAreas: vi.fn(),
    resetPlacementArea: vi.fn(),
    setTurnsEnabled: vi.fn(),
    setStatesEnabled: vi.fn(),
    setStateTurnsGmOnly: vi.fn(),
    activateVision: vi.fn(),
    visionPlace: vi.fn(() => null),
    resetExploration: vi.fn(),
    pickToken: vi.fn(),
    centerToken: vi.fn(),
    showSheet: vi.fn(),
    addToken: vi.fn(() => Promise.resolve<string[]>([])),
    importTokens: vi.fn(),
    editToken: vi.fn(),
    setTokenColor: vi.fn(),
    setTokenSize: vi.fn(),
    setTokenElevation: vi.fn(),
    setTokenPicture: vi.fn(done),
    setTokenImage: vi.fn(),
    clearTokenPicture: vi.fn(),
    removeToken: vi.fn(),
    assignOwner: vi.fn(),
    setTokenRevealed: vi.fn(),
    setVision: vi.fn(),
    setDarkSight: vi.fn(),
    setTokenLight: vi.fn(),
    setMapLight: vi.fn(),
    lightObjects: vi.fn(),
    setActed: vi.fn(),
    nextTurn: vi.fn(),
    setTurn: vi.fn(),
    selectObject: vi.fn((id: string | null) => selectedObjectIds.set(new Set(id ? [id] : []))),
    toggleObject: vi.fn((id: string) => {
      const ids = new Set(selectedObjectIds());
      if (!ids.delete(id)) {
        ids.add(id);
      }
      selectedObjectIds.set(ids);
    }),
    selectObjects: vi.fn((ids: readonly string[], add = false) =>
      selectedObjectIds.set(new Set([...(add ? selectedObjectIds() : []), ...ids])),
    ),
    centerObject: vi.fn(),
    addMade: vi.fn(async () => null),
    addObject: vi.fn(done),
    importObjects: vi.fn(done),
    updateObject: vi.fn(),
    rotateObjectTo: vi.fn(),
    setObjectPicture: vi.fn(done),
    setObjectImage: vi.fn(),
    removeObjects: vi.fn(),
    reorderObjects: vi.fn(),
    restackObjects: vi.fn(),
    duplicateObjects: vi.fn(),
    revealObjects: vi.fn(),
    lockObjects: vi.fn(),
    roll: vi.fn(),
    sheetRoll: vi.fn(),
    revealRoll: vi.fn(),
    ensureSheets: vi.fn(done),
    addExperience: vi.fn(done),
    isGm: signal(false),
    away: signal<ReadonlySet<string>>(new Set()),
    square: signal(DEFAULT_SQUARE),
    tokenSnap: signal<TokenSnap>('FREE'),
    gridShape: signal<GridShape>('SQUARES'),
    lineUpState: signal<LineUpState | null>(null),
    stairsInHand: signal<StairsInHand | null>(null),
    nextStairsTag: signal('A'),
    stairsWaysOf: vi.fn(() => []),
    takeStairs: vi.fn(),
    takeStairsInHand: vi.fn(),
    setNextStairsTag: vi.fn(),
    startLineUp: vi.fn(),
    cancelLineUp: vi.fn(),
    finishLineUp: vi.fn(),
    elevationRange: signal<ElevationRange>({ deepest: 0, highest: 0 }),
    selectedObjectIds,
    changedSheet: signal<CharacterSheet | null>(null),
    loadSheet: vi.fn(noSheet),
    uploadSheet: vi.fn(noSheet),
    setCurrentHp: vi.fn(noSheet),
    setExperience: vi.fn(noSheet),
    setStatModifier: vi.fn(noSheet),
    setSheetGearActive: vi.fn(noSheet),
    setSheetWeaponDurability: vi.fn(noSheet),
    sheetWindows: signal<readonly string[]>([]),
    sheetEditRequests: signal<ReadonlySet<string>>(new Set()),
    openSheetWindow: vi.fn(),
    takeEditRequest: vi.fn(() => false),
    closeSheetWindow: vi.fn(),
  };
}

/**
 * Provides a fresh {@link boardActionsDouble} to the components the spec makes next, and hands it back. Call it before
 * the spec makes a component or injects anything (in a beforeEach when it does that first).
 */
export function provideBoardActions(): BoardActionsDouble {
  const actions = boardActionsDouble();
  TestBed.configureTestingModule({ providers: [{ provide: BoardActions, useValue: actions }] });
  return actions;
}

/** The stand-in {@link provideBoardActions} provided, once the spec has made a component or injected something. */
export function providedBoardActions(): BoardActionsDouble {
  return TestBed.inject(BoardActions) as unknown as BoardActionsDouble;
}
