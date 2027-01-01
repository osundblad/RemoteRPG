import { Component, forwardRef, input, output, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { HttpErrorResponse } from '@angular/common/http';
import { provideRouter, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BoardCanvas } from '../board/board-canvas';
import { BoardHeader } from '../board/board-header';
import { BoardToolbar } from '../board/board-toolbar';
import { JoinNotices } from '../board/join-notices';
import { GettingStarted, gettingStartedDismissed } from '../board/getting-started';
import { GettingStartedMemory } from '../board/getting-started-memory';
import { ToolDefaults } from '../core/tool-defaults';
import { MapTabs } from '../board/map-tabs';
import { SidePanel } from '../board/panels/side-panel';
import { floor, mapObject } from '../../testing/pixi-board';
import { provideApi } from '../../testing/api';
import { discordSettings } from '../../testing/discord';

import { BoardSocketService, ConnectionState, SocketHandlers } from '../core/board-socket.service';
import { JourneyCommands } from '../core/commands/journey-commands';
import { BoardStore } from '../core/board.store';
import { ConfirmService } from '../ui/confirm';
import { CreatureSaving } from '../board/creature-saving';
import { SettingsService } from '../core/settings.service';
import {
  BoardEvent,
  BoardSnapshot,
  Handout,
  MapInfo,
  SessionInfo,
  Stairs,
  TravelHexes,
} from '../core/models';
import { PLAIN_LAND, travelMap, travelSite, travelParty } from '../../testing/travel-map';
import { Brush, FIRST_BRUSH } from '../travel/brush';
import { hexesOf, Land } from '../travel/land';
import { HILLS } from '../travel/land-kinds';
import { setTabParticipant } from '../core/tab-login';
import { BoardJourney } from './board/board-journey';
import { BoardTravel } from './board/board-travel';
import { BoardPage } from './board-page';
import { NoticeService } from '../ui/notices';
import { BoardActions } from './board/board-actions';
import { NOTICE_GAP } from './board/board-notice-area';
import { BoardUndo } from './board/board-undo';
import { PANEL_WIDTHS, RESIZER_WIDTH } from './board/panel-layout';
import { GM_PING_COLOR, pingColor } from '../board/ping-color';

/** Stands in for the board's Pixi canvas, which jsdom cannot draw, and records what the page asks of it. */
@Component({
  selector: 'app-board-canvas',
  template: '<ng-content />',
  providers: [{ provide: BoardCanvas, useExisting: forwardRef(() => FakeCanvas) }],
})
class FakeCanvas {
  readonly map = input<unknown>();
  readonly loading = input<unknown>();
  readonly settings = input<unknown>();
  readonly me = input<unknown>();
  readonly imageUrl = input<unknown>();
  readonly tool = input<unknown>();
  readonly penColor = input<unknown>();
  readonly penWidth = input<unknown>();
  readonly wallColor = input<unknown>();
  readonly wallThickness = input<unknown>();
  readonly wallCap = input<unknown>();
  readonly landBrush = input<unknown>();
  readonly landPainted = output<{ mapId: string; hexes: TravelHexes }>();
  readonly landPickedUp = output<Brush>();
  readonly hexesExplored = output<{ mapId: string; hexes: number[]; explored: boolean }>();
  readonly sitePlaced = output<{ hex: number; place: number }>();
  readonly siteMoved = output<{ id: string; hex: number; place: number }>();
  readonly siteRemoved = output<string>();
  readonly landShare = input<number | null>();
  readonly pickedHex = input<number | null>();
  readonly selectedPartyId = input<string | null>();
  readonly ways = input<readonly { hexes: readonly number[]; color: string }[]>([]);
  readonly hexPicked = output<number | null>();
  readonly hexOpened = output<number>();
  readonly selectedWalls = input<unknown>();
  readonly selectedStrokes = input<unknown>();
  readonly pingOnHold = input<unknown>();
  readonly fadedNameOpacity = input<number>();
  readonly moveDistances = input<string>();
  readonly wallsStopMyDrags = input<boolean>();
  readonly eraseColors = input<unknown>();
  readonly selectedTokenId = input<unknown>();
  readonly selectedFloorId = input<string | null>(null);
  readonly selectedObjectId = input<unknown>();
  readonly selectedObjectIds = input<unknown>();
  readonly campaignStates = input<unknown>();
  readonly showStateTurns = input<unknown>();
  readonly totalHpShown = input<boolean>();
  readonly placementAreas = input<unknown>();
  readonly covered = input<{ left: number; right: number }>({ left: 0, right: 0 });
  readonly measureColor = input<string>();
  readonly measuresPrivate = input<boolean>();
  readonly othersDrags = input<ReadonlyMap<string, { x: number; y: number }>>();
  readonly measured = output<{
    mapId: string;
    line: { fromX: number; fromY: number; toX: number; toY: number } | null;
    ended: boolean;
    shown: boolean;
  }>();
  readonly placementAreaChanged = output<unknown>();
  readonly tokenSelected = output<unknown>();
  readonly objectSelected = output<unknown>();
  readonly objectToggled = output<unknown>();
  readonly objectsBoxed = output<unknown>();
  readonly tokenMoved = output<unknown>();
  readonly tokenReleased = output<string>();
  readonly stairsInHand = input<unknown>();
  readonly stairsPlaced = output<{ x: number; y: number }>();
  readonly stairsHovered = output<string | null>();
  /** The board's top left corner is beside the panel on the left, where the page has it in sight. */
  readonly shownView = signal({ scale: 1, x: 600, y: 100, width: 2000, height: 900 });
  readonly objectMoved = output<unknown>();
  readonly objectsMoved = output<unknown>();
  readonly strokeDrawn = output<unknown>();
  readonly strokeErased = output<unknown>();
  readonly strokePartsErased = output<unknown>();
  readonly wallDrawn = output<unknown>();
  readonly wallsDrawn = output<unknown>();
  readonly doorToggled = output<unknown>();
  readonly wallSelected = output<{ id: string | null; add: boolean }>();
  readonly wallsBoxed = output<{ ids: string[]; add: boolean }>();
  readonly wallsMoved = output<{ ids: string[]; dx: number; dy: number }>();
  readonly strokeSelected = output<{ id: string | null; add: boolean }>();
  readonly strokesBoxed = output<{ ids: string[]; add: boolean }>();
  readonly strokesMoved = output<{ ids: string[]; dx: number; dy: number }>();
  readonly secretRevealed = output<unknown>();
  readonly secretHidden = output<unknown>();
  readonly wallErased = output<unknown>();
  readonly wallPieceErased = output<unknown>();
  readonly wallPartsErased = output<unknown>();
  readonly eraserChanged = output<unknown>();
  readonly floorDrawn = output<number[]>();
  readonly floorSelected = output<string | null>();
  readonly floorChanged = output<{ id: string; points: number[] }>();
  readonly floorRefused = output<string>();
  readonly notePlaced = output<unknown>();
  readonly noteMoved = output<unknown>();
  readonly noteOpened = output<unknown>();
  readonly noteHovered = output<unknown>();
  readonly pinged = output<unknown>();
  readonly tokenHovered = output<unknown>();
  readonly statesRequested = output<unknown>();
  readonly hitPointsRequested = output<unknown>();
  readonly objectMenuRequested = output<unknown>();
  readonly tokenMenuRequested = output<unknown>();

  readonly viewCenter = vi.fn(() => ({ x: 100, y: 200 }));
  readonly viewRect = vi.fn(() => ({ x: 0, y: 0, width: 2100, height: 1400 }));
  readonly centerOn = vi.fn();
  readonly resetView = vi.fn();
  /** A hand-drawn picture of the view: a canvas whose PNG is a stand-in file. */
  readonly sketch = vi.fn(() => {
    const canvas = document.createElement('canvas');
    canvas.toBlob = (done: BlobCallback) => done(new Blob(['png'], { type: 'image/png' }));
    return canvas;
  });
  readonly contentBounds = vi.fn(() => null);
  readonly pictureSize = vi.fn(() => null);
  readonly endWallChain = vi.fn(() => false);
  readonly finishFloor = vi.fn(() => false);
  readonly deleteFloorCorner = vi.fn(() => false);
  readonly isBusy = vi.fn(() => false);
  readonly setRotateHeld = vi.fn();
  readonly getView = vi.fn(() => ({ centerX: 0, centerY: 0, scale: 1 }));
  readonly showView = vi.fn();
  readonly showPing = vi.fn();
  readonly showMeasure = vi.fn();
  readonly cancelTokenDrag = vi.fn(() => false);
  readonly addTokenWaypoint = vi.fn(() => false);
  readonly removeTokenWaypoint = vi.fn(() => false);
  readonly clearMeasure = vi.fn(() => false);
  readonly measureStarts = vi.fn(() => 0);
  readonly keepMeasureOnToolChange = vi.fn();
}

const gm: SessionInfo = {
  sessionId: 's1',
  sessionName: 'Campaign',
  joinCode: 'CODE1234',
  participantId: 'p-gm',
  displayName: 'Gwen',
  role: 'GM',
  rejoinKey: 'key',
};

const snapshot = {
  sessionId: 's1',
  sessionName: 'Campaign',
  joinCode: 'CODE1234',
  settings: { playersMoveAnyPc: false, playersAddTokens: false, playersDraw: false },
  participants: [
    { id: 'p-gm', displayName: 'Gwen', role: 'GM', presence: 'CONNECTED' },
    { id: 'p-cara', displayName: 'Cara', role: 'PLAYER', presence: 'DISCONNECTED' },
  ],
  states: [],
  stats: [],
  skills: [],
  hitPoints: { enabled: false, totalHpUsed: true, hitLocationsUsed: true, die: 20, tables: [] },
  rolls: [],
  maps: [
    {
      id: 'm1',
      name: 'Town',
      revealed: true,
      sortOrder: 0,
      originX: 0,
      originY: 0,
      worldWidth: 2100,
      worldHeight: 1400,
      tokens: [
        {
          id: 'pip',
          type: 'PC',
          label: 'Pip',
          description: null,
          x: 70,
          y: 140,
          color: '#ff0000',
          ownerParticipantId: null,
          imageId: null,
          visionRadius: 6,
          revealed: true,
          characterId: 'pip',
          rotation: 0,
          acted: false,
          states: [],
          wounds: [],
        },
      ],
      strokes: [],
      walls: [],
      notes: [],
      objects: [],
      fog: null,
    },
  ],
} as unknown as BoardSnapshot;

/**
 * The board page over the real store, its socket and REST calls stood in for, and the canvas stood in for: the panels
 * reach the page's canvas, dialogs and undo history through the actions the page provides. {@code api} adds REST
 * calls; {@code map} changes fields of the map shown.
 */
async function setup(api: object = {}, map: object = {}, me: SessionInfo = gm) {
  let handlers!: SocketHandlers;
  const socket = {
    state: signal<ConnectionState>('disconnected'),
    sent: [] as string[],
    bodies: [] as [string, unknown][],
    connect: (_s: string, _p: string, _gm: boolean, h: SocketHandlers) => (handlers = h),
    disconnect: () => undefined,
    send(destination: string, body?: unknown) {
      this.sent.push(destination);
      this.bodies.push([destination, body]);
      return true;
    },
  };
  TestBed.configureTestingModule({
    providers: [
      { provide: BoardSocketService, useValue: socket },
      ...provideApi({
        tableProjects: () => of([]),
        authStatus: () => of({ loginRequired: false, canHost: true, email: null }),
        imageUrl: () => 'picture.png',
        board: () => of({ ...snapshot, maps: [{ ...snapshot.maps[0], ...map }] }),
        ...api,
      }),
      provideRouter([]),
    ],
  });
  TestBed.overrideComponent(BoardPage, {
    remove: { imports: [BoardCanvas] },
    add: { imports: [FakeCanvas] },
  });
  TestBed.inject(BoardStore).enter(me);
  socket.state.set('connected');
  handlers.onConnected();
  await Promise.resolve();

  const fixture = TestBed.createComponent(BoardPage);
  fixture.detectChanges();
  await fixture.whenStable();
  const root = fixture.nativeElement as HTMLElement;
  const canvas = fixture.debugElement.query(By.directive(FakeCanvas))
    .componentInstance as FakeCanvas;
  const event = (e: Partial<BoardEvent>) =>
    handlers.onEvent(e as BoardEvent, me.role === 'GM' ? 'gm' : 'players');
  /** An event on the viewer's own queue, as a handout comes to a player. */
  const privately = (e: Partial<BoardEvent>) => handlers.onEvent(e as BoardEvent, 'private');
  const button = (label: string) =>
    root.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
  /** The page's child component of type {@code type}, to have it say what the user did. */
  const child = <T>(type: new (...args: never[]) => T) =>
    fixture.debugElement.query(By.directive(type)).componentInstance as T;
  const dialogs = () =>
    [...root.querySelectorAll('[role=dialog]')].map((dialog) => dialog.textContent).join(' ');
  const confirm = (label: string) => {
    [...root.querySelectorAll<HTMLButtonElement>('[role=dialog] button')]
      .find((b) => b.textContent?.trim() === label)!
      .click();
    fixture.detectChanges();
  };
  return { fixture, root, canvas, socket, event, privately, button, child, dialogs, confirm };
}

/** What the page told in notices, kind and words. */
function told(): string[] {
  return TestBed.inject(NoticeService)
    .notices()
    .map((n) => `${n.kind}: ${n.text}`);
}

/** Presses the button of the notice that has one labeled so. */
function pressInNotice(label: string): void {
  const notices = TestBed.inject(NoticeService);
  notices.act(notices.notices().find((n) => n.action?.label === label)!.id);
}

describe('BoardPage wiring', () => {
  afterEach(() => {
    vi.useRealTimers();
    setTabParticipant(null);
    localStorage.clear();
    sessionStorage.clear();
  });

  it('shows what came of a Save to campaign, and asks before replacing a creature of the name', async () => {
    const orc = {
      id: 'c1',
      name: 'Orc',
      form: '',
      description: null,
      size: 1,
      color: '#000000',
      imageId: null,
      source: null,
    };
    const saved: unknown[] = [];
    const { fixture, dialogs, confirm } = await setup({
      saveCreatures: (_sessionId: string, changes: unknown) => {
        saved.push(changes);
        return of([orc]);
      },
    });
    const saving = TestBed.inject(CreatureSaving);

    saving.clash.set({ creature: { ...orc, id: null }, existing: orc });
    fixture.detectChanges();
    expect(dialogs()).toContain('Replace Orc in the campaign?');
    confirm('Replace');
    await new Promise((resolve) => setTimeout(resolve)); // the library saved
    fixture.detectChanges();

    expect(saved).toEqual([{ saved: [orc], removed: [] }]);
    expect(dialogs()).not.toContain('Replace Orc');
    expect(told()).toContain('success: Saved Orc to the campaign (Campaign › Creatures).');
  });

  it("centers the board's view on a PC/NPC from the side panel's list", async () => {
    const { button, canvas } = await setup();

    button('Select Pip').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));

    expect(canvas.centerOn).toHaveBeenCalledWith(70, 140);
  });

  it('makes a travel map, shows it with the brush in hand, and paints on it, with Ctrl+Z', async () => {
    const { fixture, root, canvas, socket, event, child } = await setup();
    event({
      type: 'SETTINGS_CHANGED',
      settings: { ...snapshot.settings, tools: ['TRAVEL', 'WALLS'] },
    } as unknown as BoardEvent);
    fixture.detectChanges();
    expect(child(MapTabs).mayTravel()).toBe(true);
    const travel = { columns: 8, rows: 6, shape: 'HEX_FLAT', terrain: 'PLAIN' } as const;
    child(MapTabs).travelAdded.emit({ name: 'North', travel });
    expect(socket.bodies.at(-1)).toEqual(['maps/add', { name: 'North', travel }]);

    const map = {
      ...snapshot.maps[0],
      id: 'm2',
      name: 'North',
      kind: 'TRAVEL',
      gridShape: 'HEX_FLAT',
      revealed: false,
    } as unknown as MapInfo;
    event({ type: 'MAP_ADDED', mapId: 'm2', map, travel: travelMap() });
    fixture.detectChanges();
    expect(root.querySelector('app-paint-panel')).not.toBeNull();
    expect(root.querySelector('app-map-background-panel')).toBeNull();
    expect(child(BoardToolbar).tool()).toBe('land');

    // A picture to paint over shows while the Paint section is open, whatever is in hand, and a site is placed.
    expect(canvas.landShare()).toBeNull();
    const picture = { imageId: 'pic', scale: 1, x: 0, y: 0 };
    event({ type: 'TRAVEL_CHANGED', mapId: 'm2', travelChange: { picture } });
    fixture.detectChanges();
    expect(root.querySelector('app-paint-picture input[type=range]')).not.toBeNull();
    expect(canvas.landShare()).toBeCloseTo(0.65);
    child(BoardToolbar).tool.set('select'); // the hand, which picks no hex here
    canvas.hexPicked.emit(3);
    fixture.detectChanges();
    expect(canvas.pickedHex()).toBeNull();
    child(BoardToolbar).tool.set('ruler');
    fixture.detectChanges();
    expect(canvas.landShare()).toBeCloseTo(0.65);
    child(BoardToolbar).dock.show('Travel');
    fixture.detectChanges();
    expect(canvas.landShare()).toBeNull();
    fixture.debugElement.injector.get(BoardTravel).startPlacing('weis');
    fixture.detectChanges();
    expect(canvas.landShare()).toBeCloseTo(0.65);
    event({
      type: 'TRAVEL_CHANGED',
      mapId: 'm2',
      travelChange: { picture: { ...picture, imageId: null } },
    });
    child(BoardToolbar).showPaint();
    fixture.detectChanges();
    expect(canvas.landShare()).toBeNull();

    const hexes = hexesOf(new Map([[3, { ...PLAIN_LAND, terrain: HILLS }]]), ['terrain']);
    canvas.landPainted.emit({ mapId: 'm2', hexes });
    expect(socket.bodies.at(-1)).toEqual(['map/m2/travel/paint', hexes]);
    const land = () => Land.of(TestBed.inject(BoardStore).activeMap()!.travel!).at(3);
    expect(land().terrain).toBe(HILLS);
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }),
    );
    expect(land()).toEqual(PLAIN_LAND);

    canvas.landPickedUp.emit({ ...FIRST_BRUSH, reach: 2 });
    fixture.detectChanges();
    expect(canvas.landBrush()).toEqual({ ...FIRST_BRUSH, reach: 2 });
  });

  it('draws the way to the hex picked, and the ways the players suggest', async () => {
    const { fixture, root, canvas, event, child } = await setup();
    event({
      type: 'SETTINGS_CHANGED',
      settings: { ...snapshot.settings, tools: ['TRAVEL'] },
    } as unknown as BoardEvent);
    const travel = {
      ...travelMap(),
      parties: [travelParty({ id: 'm2', hex: 0 })],
      sites: [travelSite({ hex: 9, localMapId: 'm1' })],
    };
    const anywhere = { terrain: null, vegetation: null, percent: 9, projectId: null, table: null };
    travel.rules = { ...travel.rules!, encounters: [anywhere] };
    const map = {
      ...snapshot.maps[0],
      ...{ id: 'm2', name: 'North', kind: 'TRAVEL', gridShape: 'HEX_FLAT', revealed: true },
    } as unknown as MapInfo;
    event({ type: 'MAP_ADDED', mapId: 'm2', map, travel } as unknown as BoardEvent);
    fixture.detectChanges();
    // On a map a site leads to, the GM can go back to the party.
    expect(child(BoardToolbar).journeyMap()).toBe('North');
    child(BoardToolbar).backToJourney.emit();
    fixture.detectChanges();
    expect(TestBed.inject(BoardStore).activeMapId()).toBe('m2');
    expect(child(BoardToolbar).journeyMap()).toBeNull();

    canvas.hexPicked.emit(2);
    fixture.detectChanges();
    expect(canvas.ways()).toHaveLength(1);
    expect([canvas.ways()[0].hexes[0], canvas.ways()[0].hexes.at(-1)]).toEqual([0, 2]);
    expect(root.querySelector('app-hex-card')).not.toBeNull();

    // What is met on the way is asked about at the top of the board, but not in the player view.
    const encounters = vi.spyOn(TestBed.inject(JourneyCommands), 'encounters');
    encounters.mockResolvedValueOnce([{ hexes: 1, what: 'A bear', problem: null }]);
    const route = fixture.debugElement.injector.get(BoardJourney).route()!;
    await fixture.debugElement.injector.get(BoardJourney).go(route);
    fixture.detectChanges();
    expect(root.querySelector('app-met-bar')!.textContent).toContain('A bear');
    child(BoardHeader).viewAsPlayersChange.emit(true);
    fixture.detectChanges();
    expect(root.querySelector('app-met-bar')).toBeNull();
    child(BoardHeader).viewAsPlayersChange.emit(false);
    fixture.detectChanges();
    expect(root.querySelector('app-met-bar')).not.toBeNull();
    encounters.mockResolvedValue([]);

    // While the party is under way, Halt is at the top of the board.
    expect(root.querySelector('app-journey-bar')).toBeNull();
    vi.spyOn(TestBed.inject(JourneyCommands), 'start').mockReturnValue(
      new Promise(() => undefined),
    );
    const journey = fixture.debugElement.injector.get(BoardJourney);
    void journey.go(route);
    await vi.waitFor(() => expect(journey.underWay()).not.toBeNull());
    fixture.detectChanges();
    expect(root.querySelector('app-met-bar')).toBeNull();
    expect(root.querySelector('app-journey-bar')!.textContent).toContain('Traveling: 0 of ');
  });

  it('opens a travel map with the party on it on Travel where Paint was open last', async () => {
    localStorage.setItem('rrpg.toolbarTravelSection', 'Paint');
    const { fixture, event, child } = await setup();
    event({
      type: 'SETTINGS_CHANGED',
      settings: { ...snapshot.settings, tools: ['TRAVEL', 'SHEET'] },
    } as unknown as BoardEvent);
    const add = (id: string, hex: number | null) => {
      const map = { ...snapshot.maps[0], id, name: id, gridShape: 'HEX_FLAT' };
      const travel = { ...travelMap(), parties: [travelParty({ id, hex })] };
      event({ type: 'MAP_ADDED', mapId: id, map, travel } as unknown as BoardEvent);
    };
    add('made', null);
    add('played', 5);
    const open = (id: string) => {
      TestBed.inject(BoardStore).selectMap(id);
      fixture.detectChanges();
      return child(BoardToolbar).dock.shown();
    };
    expect(open('made')).toBe('Paint'); // still being made
    fixture.debugElement.injector.get(BoardTravel).placeParty(5);
    fixture.detectChanges();
    expect(child(BoardToolbar).dock.shown()).toBe('Paint'); // never while it is shown
    child(BoardToolbar).tool.set('land');
    expect(open('played')).toBe('Travel');
    expect(child(BoardToolbar).tool()).toBe('select');
    child(BoardToolbar).showPaint();
    fixture.detectChanges();
    expect(child(BoardToolbar).dock.shown()).toBe('Paint'); // picked there, it stays
    child(BoardToolbar).dock.show('Sheet');
    expect(open('made')).toBe('Sheet');
  });

  it('places the party and a site on a travel map, and marks hexes as explored', async () => {
    const { fixture, root, canvas, socket, event, child } = await setup();
    event({
      type: 'SETTINGS_CHANGED',
      settings: { ...snapshot.settings, tools: ['TRAVEL'] },
    } as unknown as BoardEvent);
    const map = { ...snapshot.maps[0], id: 'm2', name: 'North', gridShape: 'HEX_FLAT' };
    event({ type: 'MAP_ADDED', mapId: 'm2', map, travel: travelMap() } as unknown as BoardEvent);
    TestBed.inject(BoardStore).selectMap('m2');
    fixture.detectChanges();
    const travel = () => TestBed.inject(BoardStore).activeMap()!.travel!;

    canvas.hexPicked.emit(19);
    fixture.detectChanges();
    expect(canvas.pickedHex()).toBe(19);
    child(BoardToolbar).tool.set('ruler');
    fixture.detectChanges();
    expect(canvas.pickedHex()).toBeNull(); // another tool is taken up
    child(BoardToolbar).tool.set('select');
    fixture.detectChanges();
    fixture.debugElement.injector.get(BoardTravel).placeParty(19);
    expect(socket.bodies.at(-1)).toEqual(['map/m2/travel/party', { hex: 19, partyId: 'm1' }]);
    expect(travel().parties[0].hex).toBe(19);

    canvas.hexesExplored.emit({ mapId: 'm2', hexes: [0], explored: true });
    expect(Land.of(travel()).isExplored(0)).toBe(true);

    canvas.sitePlaced.emit({ hex: 40, place: 2 });
    fixture.detectChanges();
    expect(root.querySelector('app-site-window')).not.toBeNull();
    expect(travel().sites).toHaveLength(1);
    const { id } = travel().sites[0];
    fixture.debugElement.injector.get(BoardTravel).startPlacing(id);
    fixture.detectChanges();
    expect(canvas.tool()).toBe('site');
    expect(root.querySelector('app-site-moving-bar')!.textContent).toContain('moves to');
    canvas.sitePlaced.emit({ hex: 40, place: 2 }); // where it is already
    fixture.detectChanges();
    expect(canvas.tool()).toBe('select');
    canvas.siteMoved.emit({ id, hex: 41, place: 0 });
    expect(travel().sites[0]).toMatchObject({ hex: 41, place: 0 });
    canvas.siteMoved.emit({ id, hex: 40, place: 2 });
    canvas.siteRemoved.emit(id);
    expect(travel().sites).toHaveLength(0);

    const undo = () =>
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }),
      );
    undo(); // the site is back
    expect(travel().sites[0]).toMatchObject({ hex: 40, place: 2 });
    undo();
    expect(travel().sites[0]).toMatchObject({ hex: 41, place: 0 });
    undo(); // where it was put first
    undo();
    expect(travel().sites).toEqual([]);
    undo();
    expect(Land.of(travel()).isExplored(0)).toBe(false);
    undo();
    expect(travel().parties[0].hex).toBeNull();
  });

  describe('stairs', () => {
    const flight = (id: string, x: number, stairs: Stairs) =>
      mapObject({ id, x, y: 140, stairs, name: `Stairs ${id}` });
    const objects = [
      flight('foot', 70, { up: { tag: 'A' } }),
      flight('top', 1015, { down: { tag: 'A' } }),
    ];
    const landed = { type: 'TOKEN_MOVED', mapId: 'm1', settled: true } as const;
    const pip = snapshot.maps[0].tokens[0];

    it('are offered beside a PC let go of on them, taken from there, and followed by the view', async () => {
      const { fixture, root, canvas, socket, event, button } = await setup({}, { objects });
      button('Select Pip').click();
      const offered = () => root.querySelector<HTMLButtonElement>('app-stairs-popover button');
      canvas.tokenReleased.emit('pip');
      fixture.detectChanges();
      expect(offered()).toBeNull();

      event({ ...landed, token: pip });
      fixture.detectChanges();
      offered()!.click();
      fixture.detectChanges();
      expect(socket.bodies.at(-1)).toEqual([
        'map/m1/stairs/take',
        { tokenId: 'pip', objectId: 'foot', way: 'UP', undoId: expect.any(String) },
      ]);
      expect(offered()).toBeNull();

      event({
        ...landed,
        token: { ...pip, x: 1015 },
        stairs: { way: 'UP', byParticipantId: 'p-gm' },
      });
      expect(canvas.centerOn).toHaveBeenLastCalledWith(1015, 140);
      expect(told()).toEqual(['info: Pip went up the stairs']);
      pressInNotice('Undo');
      expect(socket.sent.at(-1)).toBe('undo/restore');
    });

    it('go away with Escape, which leaves the PC selected', async () => {
      const { fixture, root, canvas, event, button } = await setup({}, { objects });
      button('Select Pip').click();
      canvas.tokenReleased.emit('pip');
      event({ ...landed, token: pip });
      fixture.detectChanges();
      expect(root.querySelector('app-stairs-popover button')).not.toBeNull();

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      fixture.detectChanges();

      expect(root.querySelector('app-stairs-popover button')).toBeNull();
      expect(canvas.selectedTokenId()).toBe('pip');
    });

    it('are made with + Stairs, which another tool puts away', async () => {
      const { fixture, canvas, socket, child } = await setup();
      const actions = fixture.debugElement.injector.get(BoardActions);
      actions.takeStairsInHand(true);
      fixture.detectChanges();
      expect(canvas.tool()).toBe('stairs');
      expect(canvas.stairsInHand()).toEqual({ foot: null });

      canvas.stairsPlaced.emit({ x: 300, y: 300 });
      fixture.detectChanges();
      expect(canvas.stairsInHand()).toEqual({ foot: { x: 315, y: 315 } });
      canvas.stairsPlaced.emit({ x: 900, y: 300 });
      expect(socket.sent.at(-1)).toBe('map/m1/stairs/make');

      child(BoardToolbar).tool.set('pen');
      fixture.detectChanges();
      expect(canvas.tool()).toBe('pen');
      expect(canvas.stairsInHand()).toBeNull();
    });

    it('and lining up the grid are never in hand together', async () => {
      const { fixture, canvas } = await setup({}, { mapImageId: 'pic' });
      const actions = fixture.debugElement.injector.get(BoardActions);
      actions.takeStairsInHand(true);
      fixture.detectChanges();
      actions.startLineUp();
      fixture.detectChanges();
      expect([canvas.tool(), actions.stairsInHand()]).toEqual(['line-up', null]);

      actions.takeStairsInHand(true);
      fixture.detectChanges();
      expect([canvas.tool(), actions.lineUpState()]).toEqual(['stairs', null]);
    });

    it('say under the pointer which way they go', async () => {
      const { fixture, root, canvas } = await setup({}, { objects });
      canvas.stairsHovered.emit('foot');
      fixture.detectChanges();
      expect(root.innerHTML).toContain('Stairs up. Put a PC or NPC here to use them.');
    });
  });

  it('deletes a PC/NPC from the list at once, and Ctrl+Z on the page brings it back', async () => {
    const { fixture, button, socket } = await setup();

    button('Delete Pip').click();
    fixture.detectChanges();
    expect(socket.sent.at(-1)).toBe('map/m1/token/remove');
    expect(told()).toEqual(['info: Pip deleted, with its sheet']);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true }));
    expect(socket.sent.at(-1)).toBe('undo/restore');
  });

  it('asks the GM what to draw with I, then shows the hand-drawn picture of the view in a window named after the map', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:town');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const { fixture, root, canvas } = await setup();
    const buttonIn = (where: Element, text: string) =>
      [...where.querySelectorAll<HTMLButtonElement>('button')].find(
        (b) => b.textContent?.trim() === text,
      )!;
    expect(root.querySelector('app-sketch-window')).toBeNull();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'i', cancelable: true }));
    fixture.detectChanges();

    // First what to draw: nothing is drawn until Draw is pressed.
    const dialog = root.querySelector('app-sketch-options-dialog')!;
    expect(canvas.sketch).not.toHaveBeenCalled();
    dialog.querySelector<HTMLInputElement>('input[name=gridInRooms]')!.click();
    dialog.querySelector<HTMLInputElement>('input[name=drawnWith][value=pen]')!.click();
    buttonIn(dialog, 'Draw').click();
    fixture.detectChanges();

    expect(root.querySelector('app-sketch-options-dialog')).toBeNull();
    expect(canvas.sketch).toHaveBeenCalledExactlyOnceWith({
      gridInRooms: true,
      hatching: true,
      drawnWith: 'pen',
    });
    const window = root.querySelector('app-sketch-window')!;
    expect(window.querySelector('.name')!.textContent).toContain('Town');
    expect(window.querySelector('img')!.getAttribute('src')).toBe('blob:town');

    // Options asks again, starting from what was chosen, and draws the view anew.
    buttonIn(window, 'Options').click();
    fixture.detectChanges();
    const again = root.querySelector('app-sketch-options-dialog')!;
    expect(again.querySelector<HTMLInputElement>('input[name=gridInRooms]')!.checked).toBe(true);
    buttonIn(again, 'Draw').click();
    fixture.detectChanges();
    expect(canvas.sketch).toHaveBeenCalledTimes(2);

    // Cancel draws nothing more.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'i', cancelable: true }));
    fixture.detectChanges();
    buttonIn(root.querySelector('app-sketch-options-dialog')!, 'Cancel').click();
    fixture.detectChanges();
    expect(root.querySelector('app-sketch-options-dialog')).toBeNull();
    expect(canvas.sketch).toHaveBeenCalledTimes(2);

    root
      .querySelector('app-sketch-window')!
      .querySelector<HTMLButtonElement>('button[aria-label="Close the picture"]')!
      .click();
    fixture.detectChanges();
    expect(root.querySelector('app-sketch-window')).toBeNull();
    vi.restoreAllMocks();
  });

  it('opens Past sessions from the side panel, and a recap written there as a hidden handout in its window', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-21T12:00:00Z') }); // in its year, left out
    const past = {
      from: '2026-12-20T16:00:00Z',
      to: '2026-12-20T23:00:00Z',
      start: '2026-12-20T18:00:00Z',
      planned: true,
      note: null,
      firstAt: null,
      lastAt: null,
      rolls: 0,
      fights: 0,
      recapId: null,
      playersStart: '2026-12-20T18:00:00Z',
    };
    const { fixture, root, socket, child } = await setup({
      list: () => of([past]),
      log: () => of({ rolls: [], fights: [] }),
    });
    expect(root.querySelector('app-past-sessions-dialog')).toBeNull();

    child(SidePanel).pastSessionsRequested.emit();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const dialog = root.querySelector('app-past-sessions-dialog')!;
    dialog.querySelector<HTMLButtonElement>('.row')!.click();
    fixture.detectChanges();
    [...dialog.querySelectorAll<HTMLButtonElement>('button')]
      .find((b) => b.textContent?.trim() === 'Write a recap…')!
      .click();
    fixture.detectChanges();

    expect(root.querySelector('app-past-sessions-dialog')).toBeNull();
    const added = socket.bodies.find(([destination]) => destination === 'handout/add')![1];
    expect(added).toMatchObject({ recapOf: past.start, discordPost: false });
    expect((added as { title: string }).title).toMatch(/^Recap of \w{3} 20 Dec$/);
    expect(root.querySelector('app-handout-window')).not.toBeNull();
  });

  it('draws walls ending as picked in the toolbar, flat half the width past the end until then', async () => {
    const { fixture, canvas, socket, child } = await setup();
    const wall = { kind: 'WALL', x1: 0, y1: 0, x2: 140, y2: 0 };
    canvas.wallDrawn.emit(wall);
    expect(socket.bodies.at(-1)).toEqual([
      'map/m1/wall/add',
      expect.objectContaining({ cap: 'SQUARE' }),
    ]);

    child(BoardToolbar).wallCap.set('ROUND');
    fixture.detectChanges();
    canvas.wallDrawn.emit(wall);
    canvas.wallsDrawn.emit({ kind: 'WALL', segments: [wall] });

    expect(socket.bodies.slice(-2)).toEqual([
      ['map/m1/wall/add', expect.objectContaining({ cap: 'ROUND' })],
      ['map/m1/wall/add-many', expect.objectContaining({ cap: 'ROUND' })],
    ]);
  });

  it('draws walls as thick as picked in the toolbar, thin until then', async () => {
    const { fixture, canvas, socket, child } = await setup();
    const wall = { kind: 'WALL', x1: 0, y1: 0, x2: 140, y2: 0 };
    canvas.wallDrawn.emit(wall);
    expect(socket.bodies.at(-1)).toEqual([
      'map/m1/wall/add',
      expect.objectContaining({ thickness: 'THIN' }),
    ]);

    child(BoardToolbar).wallThickness.set('MEDIUM');
    fixture.detectChanges();
    canvas.wallDrawn.emit(wall);
    canvas.wallsDrawn.emit({ kind: 'WALL', segments: [wall] });

    expect(socket.bodies.slice(-2)).toEqual([
      ['map/m1/wall/add', expect.objectContaining({ thickness: 'MEDIUM' })],
      ['map/m1/wall/add-many', expect.objectContaining({ thickness: 'MEDIUM' })],
    ]);
  });

  it('asks the GM before removing a player from the People box in the top bar', async () => {
    const { fixture, root, button } = await setup();
    button('People').click();
    fixture.detectChanges();

    button('remove Cara').click();
    fixture.detectChanges();

    expect(
      [...root.querySelectorAll('[role=dialog]')].map((dialog) => dialog.textContent).join(' '),
    ).toContain('Cara will be removed from the game.');
  });

  it("shows the map's placement areas on the board while the GM edits them, and stores a moved one", async () => {
    const { fixture, root, canvas, socket, button } = await setup();
    expect(canvas.placementAreas()).toBeNull();
    button('Map section').click();
    fixture.detectChanges();
    // Folded, as it is seldom needed.
    root.querySelector<HTMLButtonElement>('button[aria-label="Unfold Placement areas"]')!.click();
    fixture.detectChanges();

    [...root.querySelectorAll('button')]
      .find((b) => b.textContent?.trim() === 'Edit placement areas')!
      .click();
    fixture.detectChanges();

    expect(canvas.placementAreas()).toMatchObject({ pc: { x: 0, y: 0, width: 560, height: 140 } });
    canvas.placementAreaChanged.emit({
      kind: 'pc',
      area: { x: 70, y: 70, width: 140, height: 70 },
    });
    expect(socket.sent.at(-1)).toBe('map/m1/placement-areas');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    fixture.detectChanges();
    expect(canvas.placementAreas()).toBeNull();
  });

  it('tells the board and its tools whether a long click pings, as the user chose', async () => {
    const { fixture, canvas, child } = await setup();
    expect([canvas.pingOnHold(), child(BoardToolbar).pingOnHold()]).toEqual([true, true]);

    TestBed.inject(SettingsService).setPingOnHold(false);
    fixture.detectChanges();
    expect([canvas.pingOnHold(), child(BoardToolbar).pingOnHold()]).toEqual([false, false]);
  });

  it('tells the board which move distances show, as the user chose: none at first', async () => {
    const { fixture, canvas } = await setup();
    expect(canvas.moveDistances()).toBe('NONE');

    TestBed.inject(SettingsService).setMoveDistances('ALL');
    fixture.detectChanges();
    expect(canvas.moveDistances()).toBe('ALL');
  });

  it("tells the board whether walls stop the GM's drags, as the GM chose: not at first", async () => {
    const { fixture, canvas } = await setup();
    expect(canvas.wallsStopMyDrags()).toBe(false);
    TestBed.inject(SettingsService).setWallsStopMyDrags(true);
    fixture.detectChanges();
    expect(canvas.wallsStopMyDrags()).toBe(true);
  });

  it('tells the board how strongly partly covered names show, as the user chose', async () => {
    const { fixture, canvas } = await setup();
    const settings = TestBed.inject(SettingsService);
    expect(canvas.fadedNameOpacity()).toBe(0.3);

    settings.setFadedNameOpacity(0.8);
    fixture.detectChanges();

    expect(canvas.fadedNameOpacity()).toBe(0.8);
    localStorage.clear();
  });

  it('tells the board the eraser colors, as the user chose', async () => {
    const { fixture, canvas } = await setup();

    TestBed.inject(SettingsService).setEraseColor('part', '#123456');
    fixture.detectChanges();

    expect(canvas.eraseColors()).toEqual({ whole: '#ff4d4d', part: '#123456' });
  });

  it('tells the board whether the campaign tracks Total HP, for the blood drop badges', async () => {
    const { fixture, event, canvas } = await setup();
    expect(canvas.totalHpShown()).toBe(false); // hit points are off

    event({
      type: 'HIT_POINTS_CHANGED',
      hitPoints: { ...snapshot.hitPoints, enabled: true },
    } as Partial<BoardEvent>);
    fixture.detectChanges();

    expect(canvas.totalHpShown()).toBe(true);
  });

  it('shows two pings that come in a row, both', async () => {
    const { event, canvas } = await setup();
    const ping = (x: number) => ({ participantId: 'p-cara', x, y: 0, pull: false });

    event({ type: 'PING', mapId: 'm1', ping: ping(1) });
    event({ type: 'PING', mapId: 'm1', ping: ping(2) });

    expect(canvas.showPing.mock.calls.map((call) => call[1])).toEqual([1, 2]);
  });
  it("sends the viewer's measures, shows the others' in their color, and tells the board the GM's are private", async () => {
    const { event, canvas, socket } = await setup();
    expect(canvas.measuresPrivate()).toBe(true);
    expect(canvas.measureColor()).toBe(GM_PING_COLOR);
    expect(canvas.othersDrags()?.size).toBe(0);

    canvas.measured.emit({
      mapId: 'm1',
      line: { fromX: 35, fromY: 35, toX: 105, toY: 35 },
      ended: true,
      shown: false,
    });
    expect(socket.sent.at(-1)).toBe('map/m1/measure');

    const measure = {
      participantId: 'p-cara',
      fromX: 35,
      fromY: 35,
      toX: 105,
      toY: 35,
      ended: false,
      shown: true,
    };
    event({ type: 'MEASURED', mapId: 'm1', measure });
    expect(canvas.showMeasure).toHaveBeenCalledWith(
      'm1',
      measure,
      pingColor('p-cara', 'PLAYER'),
      'Cara',
    );
  });

  it('removes a player once the GM confirms it, and not when canceled', async () => {
    const { fixture, button, socket, confirm, dialogs } = await setup();
    button('People').click();
    fixture.detectChanges();
    button('remove Cara').click();
    fixture.detectChanges();

    confirm('Remove player');

    expect(socket.sent.at(-1)).toBe('participant/p-cara/remove');
    expect(dialogs()).not.toContain('Cara will be removed');
  });

  it('deletes a map from its tab once the GM confirms it', async () => {
    const { fixture, child, socket, confirm, dialogs } = await setup();

    child(MapTabs).removeRequested.emit(snapshot.maps[0]);
    fixture.detectChanges();
    expect(dialogs()).toContain('Map Town and everything on it will be deleted.');
    confirm('Cancel');
    expect(socket.sent).not.toContain('map/m1/remove');

    child(MapTabs).removeRequested.emit(snapshot.maps[0]);
    fixture.detectChanges();
    confirm('Delete map');
    expect(socket.sent.at(-1)).toBe('map/m1/remove');
  });

  it('offers the GM the getting-started card on an empty map, until it is put away for good', async () => {
    const { fixture, root, child } = await setup();
    expect(root.querySelector('app-getting-started')).not.toBeNull();

    child(GettingStarted).dismissed.emit();
    fixture.detectChanges();

    expect(root.querySelector('app-getting-started')).toBeNull();
    expect(gettingStartedDismissed()).toBe(true);
  });

  it('closes the getting-started card without putting it away for good', async () => {
    const { fixture, root, child } = await setup();

    child(GettingStarted).closed.emit();
    fixture.detectChanges();

    expect(root.querySelector('app-getting-started')).toBeNull();
    expect(gettingStartedDismissed()).toBe(false);
  });

  it("sends the GM from the getting-started card to the side panel's Map › Background", async () => {
    const { child } = await setup();
    const shown = vi.spyOn(child(SidePanel), 'showBackground').mockImplementation(() => undefined);

    child(GettingStarted).mapSection.emit();

    expect(shown).toHaveBeenCalledOnce();
  });

  it("opens and closes the top bar's People box from the getting-started card", async () => {
    const { fixture, root, child } = await setup();

    child(GettingStarted).people.emit();
    fixture.detectChanges();
    expect(root.querySelector('.people-box')).not.toBeNull();
    expect(child(GettingStarted).peopleOpen()).toBe(true);

    child(GettingStarted).people.emit();
    fixture.detectChanges();
    expect(root.querySelector('.people-box')).toBeNull();
    expect(child(GettingStarted).peopleOpen()).toBe(false);
  });

  it('sends the GM from the getting-started card to PCs/NPCs, naming the players without a PC', async () => {
    const { child } = await setup();
    expect(child(GettingStarted).waitingPlayers()).toEqual([{ id: 'p-cara', name: 'Cara' }]); // the one PC has no player
    const shown = vi.spyOn(child(SidePanel), 'showSection').mockImplementation(() => undefined);

    child(GettingStarted).pcsSection.emit();

    expect(shown).toHaveBeenCalledExactlyOnceWith('Tokens');
    TestBed.resetTestingModule();
    const pc = { ...snapshot.maps[0].tokens[0], ownerParticipantId: 'p-cara' };
    const given = await setup({}, { tokens: [pc] });
    expect(given.child(GettingStarted).waitingPlayers()).toEqual([]);
  });

  it('opens the new NPC form from the getting-started card, whose NPC step is done once an NPC is on a map', async () => {
    const { child } = await setup();
    expect(snapshot.maps[0].tokens.map((t) => t.type)).toEqual(['PC']);
    expect(child(GettingStarted).hasNpcs()).toBe(false);
    const opened = vi.spyOn(child(SidePanel), 'newNpc').mockImplementation(() => undefined);

    child(GettingStarted).addNpc.emit();

    expect(opened).toHaveBeenCalledOnce();
    TestBed.resetTestingModule();
    const npc = { ...snapshot.maps[0].tokens[0], id: 't-orc', type: 'NPC' as const, label: 'Orc' };
    const withNpc = await setup({}, { tokens: [npc] });
    expect(withNpc.child(GettingStarted).hasNpcs()).toBe(true);
    expect(withNpc.child(GettingStarted).hasPcs()).toBe(false);
  });

  it('turns a tool on from the getting-started card for this campaign only, with a notice, and shows its section', async () => {
    const drawOnly = { ...snapshot, settings: { ...snapshot.settings, tools: ['DRAW'] } };
    const { fixture, child, socket } = await setup({ board: () => of(drawOnly) });
    const defaults = vi.spyOn(TestBed.inject(ToolDefaults), 'add');
    const toolbar = child(BoardToolbar);
    const shown = vi.spyOn(toolbar.dock, 'show');

    child(GettingStarted).openTool.emit('WALLS');
    fixture.detectChanges();

    expect(socket.bodies).toContainEqual(['settings', { tools: { WALLS: true } }]);
    expect(told()).toContain('info: Walls turned on for this campaign.');
    expect(defaults).not.toHaveBeenCalled(); // never the GM's new campaigns
    expect(shown).toHaveBeenLastCalledWith('Walls'); // shown once the campaign has the tool
    expect(child(GettingStarted).tools()).not.toContain('WALLS');

    const settings = () => socket.sent.filter((d) => d === 'settings').length;
    const sent = settings();
    child(GettingStarted).openTool.emit('DRAW'); // on already: only shown
    fixture.detectChanges();
    expect(settings()).toBe(sent);
    expect(toolbar.dock.shown()).toBe('Draw');
    expect(shown).toHaveBeenLastCalledWith('Draw');
  });

  it('sends the GM from the getting-started card to the Fog of war switch and the player view', async () => {
    const { fixture, child } = await setup();
    const fog = vi.spyOn(child(SidePanel), 'showFog').mockImplementation(() => undefined);

    child(GettingStarted).fogSection.emit();
    expect(fog).toHaveBeenCalledOnce();

    child(GettingStarted).playerView.emit();
    fixture.detectChanges();
    expect(TestBed.inject(BoardStore).viewAsPlayers()).toBe(true);
  });

  it('notes the player view however it is opened, and keeps the card shut once every step was done', async () => {
    const { fixture, root, child } = await setup();
    const memory = TestBed.inject(GettingStartedMemory);
    expect(memory.record().triedPlayerView).toBe(false);

    child(BoardHeader).viewAsPlayersChange.emit(true); // the top bar's Player view, the card hidden meanwhile
    fixture.detectChanges();
    expect(root.querySelector('app-getting-started')).toBeNull();
    expect(memory.record().triedPlayerView).toBe(true);
    expect(JSON.parse(localStorage.getItem('rrpg.gettingStarted.s1')!).triedPlayerView).toBe(true);

    child(BoardHeader).viewAsPlayersChange.emit(false);
    memory.update({ allSet: true });
    fixture.detectChanges();
    expect(root.querySelector('app-getting-started')).not.toBeNull(); // All set: it stays for this visit

    TestBed.resetTestingModule();
    const again = await setup();
    expect(again.root.querySelector('app-getting-started')).toBeNull();
  });

  it('tells the getting-started card about walls, fog, notes and handouts, and the tools on', async () => {
    const wall = {
      id: 'w1',
      x1: 0,
      y1: 0,
      x2: 70,
      y2: 0,
      kind: 'WALL',
      open: false,
      color: '#000000',
    };
    const { child } = await setup({}, { walls: [wall], fogEnabled: true });
    const card = child(GettingStarted);
    expect(card.wallsOnMap()).toBe(true);
    expect(card.fogOn()).toBe(true);
    expect(card.hasNotesOrHandouts()).toBe(false);
    expect(card.tools()).toContain('DRAW');

    TestBed.resetTestingModule();
    const note = { id: 'n1', x: 0, y: 0, title: 'Here', text: '', revealed: false };
    const noted = await setup({}, { notes: [note] });
    expect(noted.child(GettingStarted).hasNotesOrHandouts()).toBe(true);
    expect(noted.child(GettingStarted).wallsOnMap()).toBe(false);
  });

  it('offers the getting-started card on a map with something on it too, its first step ticked', async () => {
    const wall = {
      id: 'w1',
      x1: 0,
      y1: 0,
      x2: 70,
      y2: 0,
      kind: 'WALL',
      open: false,
      color: '#000000',
    };
    const { root, child } = await setup({}, { walls: [wall] });

    expect(root.querySelector('app-getting-started')).not.toBeNull();
    expect(child(GettingStarted).mapReady()).toBe(true);
    TestBed.resetTestingModule();
    const empty = await setup();
    expect(empty.child(GettingStarted).mapReady()).toBe(false);
  });

  it('shows the board as the players see it in the player view, letting the GM still draw and move every PC', async () => {
    const { fixture, root, canvas, child } = await setup();

    child(BoardHeader).viewAsPlayersChange.emit(true);
    fixture.detectChanges();

    expect(root.querySelector('.player-view')?.textContent).toContain(
      'the board as the players see it',
    );
    expect(canvas.settings()).toMatchObject({ playersDraw: true, playersMoveAnyPc: true });
    expect(root.querySelector('app-getting-started')).toBeNull();
  });

  it('tells in the player view when the map shown is hidden from the players', async () => {
    const strip = async (map: object) => {
      TestBed.resetTestingModule();
      const { fixture, root, child } = await setup({}, map);
      child(BoardHeader).viewAsPlayersChange.emit(true);
      fixture.detectChanges();
      return root.querySelector('.player-view')?.textContent;
    };

    expect(await strip({ revealed: false })).toContain('hidden from them');
    expect(await strip({ revealed: true })).not.toContain('hidden from them');
  });

  it('adds a note where the note tool was dropped, and goes back to the move tool', async () => {
    const { fixture, canvas, child, socket } = await setup();
    child(BoardToolbar).tool.set('note');
    fixture.detectChanges();
    expect(canvas.tool()).toBe('note');

    canvas.notePlaced.emit({ x: 140, y: 210 });
    fixture.detectChanges();

    expect(socket.sent.at(-1)).toBe('map/m1/note/add');
    expect(canvas.tool()).toBe('select');

    // Ctrl+Z takes it away again.
    expect(fixture.debugElement.injector.get(BoardUndo).undoLast()).toBe(true);
    expect(socket.sent.at(-1)).toBe('map/m1/note/remove');
  });

  it("shows the title of the note under the pointer as the board's tooltip", async () => {
    const note = (id: string, title: string) => ({
      id,
      title,
      playerText: '',
      gmText: '',
      x: 0,
      y: 0,
      revealed: true,
    });
    const { fixture, root, canvas } = await setup(
      {},
      { notes: [note('n1', 'Crypt'), note('n2', '')] },
    );
    const tooltip = () => {
      fixture.detectChanges();
      return root.querySelector('app-board-canvas')!.getAttribute('title');
    };

    canvas.noteHovered.emit({ noteId: 'n1', x: 0, y: 0 });
    expect(tooltip()).toBe('Crypt');
    canvas.noteHovered.emit({ noteId: 'n2', x: 0, y: 0 });
    expect(tooltip()).toBe('Note');
    canvas.noteHovered.emit({ noteId: null, x: 0, y: 0 });
    expect(tooltip()).toBeNull();
  });

  it("shows the admins' notices at the top of the board with nothing else to deal with there", async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify([{ id: 'r', level: 'WARNING', text: 'Restart at 18:00' }])),
      ),
    );
    try {
      const { fixture, root } = await setup();
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(root.querySelector('.board-top .site-notice')?.textContent).toContain(
          'Restart at 18:00',
        );
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('tells a player at the top of the board that it is their turn, and then that it is over', async () => {
    const entry = (id: string, tokenIds: string[]) => ({
      id,
      tokenIds,
      label: null,
      value: 10,
      valueHidden: false,
      card: null,
      extraOf: null,
      waited: false,
      keepCard: false,
      acted: false,
      passed: false,
      held: false,
      surprised: false,
      hidden: false,
      problem: null,
    });
    const combat = (current: string) => ({
      stage: 'RUNNING',
      cardsLeft: null,
      current,
      entries: [entry('e0', []), entry('e1', ['pip'])].map((e, i) =>
        i === 0 ? { ...e, label: 'Lair actions' } : e,
      ),
    });
    const cara: SessionInfo = {
      ...gm,
      participantId: 'p-cara',
      displayName: 'Cara',
      role: 'PLAYER',
    };
    const tokens = [{ ...snapshot.maps[0].tokens[0], ownerParticipantId: 'p-cara' }];
    const { fixture, root, event, socket } = await setup(
      {},
      { tokens, combat: combat('e0') },
      cara,
    );

    expect(root.querySelector('app-turn-notice')?.textContent?.trim()).toBe("You're next: Pip");
    event({ type: 'COMBAT_UPDATED', mapId: 'm1', combat: combat('e1') } as Partial<BoardEvent>);
    fixture.detectChanges();
    expect(root.querySelector('app-turn-notice')?.textContent).toContain('Your turn: Pip');
    // The admins' notices come below it, so End turn does not move when one comes
    expect(root.querySelector('.board-top')!.lastElementChild!.localName).toBe(
      'app-board-site-notices',
    );

    [...root.querySelectorAll<HTMLButtonElement>('app-turn-notice button')][0].click();
    expect(socket.bodies.at(-1)).toEqual(['map/m1/combat/next', { entryId: 'e1' }]);
    event({ type: 'COMBAT_UPDATED', mapId: 'm1', combat: null } as Partial<BoardEvent>);
    fixture.detectChanges();
    expect(root.querySelector('app-turn-notice')).toBeNull();
  });

  it('offers the GM the free PCs for a player who just joined, and gives one', async () => {
    const { fixture, root, event, child, socket } = await setup();

    event({
      type: 'PARTICIPANT_JOINED',
      participant: { id: 'p-dan', displayName: 'Dan', role: 'PLAYER', presence: 'CONNECTED' },
    });
    fixture.detectChanges();
    expect(root.querySelector('app-join-notices')?.textContent).toContain('Dan');

    child(JoinNotices).pcGiven.emit({ tokenId: 'pip', participantId: 'p-dan' });
    fixture.detectChanges();

    expect(socket.sent.at(-1)).toBe('map/m1/token/assign');
    expect(root.querySelector('app-join-notices')).toBeNull();
  });

  it("tells the GM why the server refused the campaign's new name", async () => {
    const refused = new HttpErrorResponse({
      status: 409,
      error: { message: 'That name is taken.' },
    });
    const { fixture, root, child } = await setup({
      renameSession: () => throwError(() => refused),
    });

    child(BoardHeader).renamed.emit('Taken');
    await fixture.whenStable();
    fixture.detectChanges();

    expect(told()).toEqual(['error: That name is taken.']);
    expect(root.querySelector('app-error-banner')).toBeNull(); // it goes by itself, as a notice
  });

  it('keeps an error that asks the GM to act at the top of the board until dismissed', async () => {
    const { fixture, root } = await setup({
      board: () => throwError(() => new HttpErrorResponse({ status: 403 })),
    });
    const banner = () => root.querySelector('app-board-canvas .board-top app-error-banner');

    expect(banner()?.textContent).toContain('Could not load the board.');
    [...banner()!.querySelectorAll('button')]
      .find((b) => b.textContent?.trim() === 'Dismiss')!
      .click();
    fixture.detectChanges();
    expect(banner()).toBeNull();
  });

  it('puts the notices over the part of the board in sight, below its top row, and back once it is left', async () => {
    // The board below a 40-pixel header, the full width of the window; its top row 50 pixels high.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      if (this.classList.contains('body')) {
        return new DOMRect(0, 40, window.innerWidth, 600);
      }
      return this.classList.contains('board-top') ? new DOMRect(400, 52, 300, 50) : new DOMRect();
    });
    try {
      const { fixture, root, event } = await setup();
      const notices = TestBed.inject(NoticeService);
      const body = root.querySelector<HTMLElement>('.body')!;
      const covered = {
        left: parseFloat(body.style.getPropertyValue('--cover-left')),
        right: parseFloat(body.style.getPropertyValue('--cover-right')),
      };
      expect(covered.left).toBeGreaterThan(0);
      expect(notices.area()).toEqual({ top: 40 + NOTICE_GAP, ...covered });

      event({
        type: 'PARTICIPANT_JOINED',
        participant: { id: 'p-new', displayName: 'Nova', role: 'PLAYER', presence: 'CONNECTED' },
      });
      fixture.detectChanges();
      expect(root.querySelector('.board-top app-join-notices')).not.toBeNull();
      expect(notices.area()).toEqual({ top: 102 + NOTICE_GAP, ...covered });

      fixture.destroy();
      expect(notices.area()).toBeNull();
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('moves the getting-started card below the notices at the top of the board while they would cover it', async () => {
    // The card in the board's top left corner, 352 pixels wide; the top row 50 pixels high, 52 down the board.
    const placed = async (rowLeft: number) => {
      TestBed.resetTestingModule();
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: Element,
      ) {
        if (this.classList.contains('card') && this.closest('app-getting-started')) {
          return new DOMRect(200, 16, 352, 600);
        }
        return this.classList.contains('board-top')
          ? new DOMRect(rowLeft, 52, 300, 50)
          : new DOMRect();
      });
      const made = await setup();
      const card = () => made.root.querySelector<HTMLElement>('app-getting-started')!;
      expect(card().style.top).toBe(''); // no notices yet: its own place
      made.event({
        type: 'PARTICIPANT_JOINED',
        participant: { id: 'p-new', displayName: 'Nova', role: 'PLAYER', presence: 'CONNECTED' },
      });
      made.fixture.detectChanges();
      await made.fixture.whenStable();
      made.fixture.detectChanges();
      expect(made.root.querySelector('.board-top app-join-notices')).not.toBeNull();
      return card().style.top;
    };
    try {
      expect(await placed(400)).toBe(`${102 + NOTICE_GAP}px`); // over the card's side: below the row
      expect(await placed(600)).toBe(''); // beside the card: it stays
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('shows the eraser in effect in the top bar, and sends the parts of walls erased', async () => {
    const { fixture, root, canvas, child, socket } = await setup();
    child(BoardToolbar).tool.set('wall-eraser');
    fixture.detectChanges();
    const shown = () => root.querySelector('app-board-header .tool')?.getAttribute('aria-label');
    expect(shown()).toBe('Tool: Erase walls');

    canvas.eraserChanged.emit('wall-part-eraser');
    fixture.detectChanges();
    expect(shown()).toBe('Tool: Erase wall parts');
    expect(child(BoardToolbar).tool()).toBe('wall-eraser'); // still the one picked

    canvas.wallPartsErased.emit([{ id: 'w1', spans: [[0, 0.5]] }]);
    expect(socket.sent.at(-1)).toBe('map/m1/wall/erase-parts');
  });

  it('says so when no new invitation code could be made, or the GM could not go back to being GM', async () => {
    const failed = () => throwError(() => new Error('offline'));
    const { fixture, child } = await setup({ newJoinCode: failed, enterLogin: failed });
    const banner = async () => {
      await fixture.whenStable();
      return told().at(-1);
    };

    child(BoardHeader).newJoinCode.emit();
    expect(await banner()).toBe('error: Could not make a new invitation code.');
    child(BoardHeader).backToGm.emit();
    expect(await banner()).toContain('error: Could not go back to being GM.');
  });

  it('says to try again later when the server cannot let the GM change sides for now', async () => {
    const away = () => throwError(() => new HttpErrorResponse({ status: 503 }));
    const { fixture, child } = await setup({ enterLogin: away });
    child(BoardHeader).backToGm.emit();
    await fixture.whenStable();
    expect(told().at(-1)).toContain(
      "Can't go back to being GM right now. Try again in a few minutes.",
    );
  });

  it('forgets a guest on this computer only once they are sure', async () => {
    const { fixture, child } = await setup();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const forget = vi.spyOn(TestBed.inject(BoardStore), 'forgetMe').mockResolvedValue();
    const ask = vi.spyOn(TestBed.inject(ConfirmService), 'ask').mockResolvedValueOnce(false);

    child(BoardHeader).forgetMe.emit();
    await fixture.whenStable();
    expect(ask).toHaveBeenCalledOnce();
    expect(forget).not.toHaveBeenCalled();

    ask.mockResolvedValueOnce(true);
    child(BoardHeader).forgetMe.emit();
    await fixture.whenStable();
    expect(forget).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledWith(['/']);
  });

  it('goes off the board to the home page', async () => {
    const { fixture, child, socket } = await setup();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const disconnect = vi.spyOn(socket, 'disconnect');

    child(BoardHeader).goHome.emit();
    await fixture.whenStable();

    expect(disconnect).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith(['/']);
  });

  it('answers a player who asks where the GM is looking with the view of the board', async () => {
    const { canvas, socket } = await setup();

    TestBed.inject(BoardStore).gmViewRequested.set(1);
    TestBed.tick();

    expect(canvas.getView).toHaveBeenCalled();
    expect(socket.sent.at(-1)).toBe('gm-view/publish');
  });
  it("brings up a PC's sheet in the tools panel when it is selected while the panel shows Play", async () => {
    const { fixture, root, canvas, button } = await setup();
    button('Play section').click();
    fixture.detectChanges();
    expect(root.querySelector('.column.sheet')).toBeNull();

    canvas.tokenSelected.emit('pip');
    fixture.detectChanges();
    TestBed.tick();
    fixture.detectChanges();

    expect(root.querySelector('.column.sheet')).not.toBeNull();
    expect(button('Sheet section').getAttribute('aria-pressed')).toBe('true');
  });

  it('tells the board how far the open panels lie over it, the same whichever tools section is shown', async () => {
    const { fixture, root, canvas, button } = await setup();
    if (button('Play section').getAttribute('aria-pressed') !== 'true') {
      button('Play section').click();
      fixture.detectChanges();
    }
    const left = PANEL_WIDTHS.toolbar.default + RESIZER_WIDTH;
    expect(canvas.covered().left).toBe(left);

    canvas.tokenSelected.emit('pip'); // brings up the sheet in the tools panel
    TestBed.tick();
    fixture.detectChanges();
    expect(root.querySelector('.column.sheet')).not.toBeNull();
    expect(canvas.covered().left).toBe(left);

    // The panel's resize handle is on its edge, over the board; a wider panel covers more of it.
    const resizer = root.querySelector<HTMLElement>('app-board-toolbar .column app-panel-resizer')!;
    resizer.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    fixture.detectChanges();
    expect(canvas.covered().left).toBe(left + 16);

    fixture.debugElement.query(By.directive(BoardToolbar)).componentInstance.dock.hide();
    fixture.detectChanges();
    expect(root.querySelector('app-board-toolbar .column')).toBeNull();
    expect(canvas.covered().left).toBe(0);
  });

  it('leaves the tools panel on another section when a PC is selected', async () => {
    const { fixture, root, canvas, button } = await setup();
    button('Draw section').click();
    fixture.detectChanges();

    canvas.tokenSelected.emit('pip');
    TestBed.tick();
    fixture.detectChanges();

    expect(root.querySelector('.column.sheet')).toBeNull();
  });

  describe('floors', () => {
    const planks = floor({ id: 'f1', name: 'Planks' });
    const api = {
      sessionImages: () => of([{ id: 'old', name: 'Wooden planks', builtin: 'planks@1' }]),
    };

    it('drawn on the board are laid, and Ctrl+Z on the page removes them', async () => {
      const { canvas, socket, event, fixture } = await setup(api);
      canvas.floorDrawn.emit([0, 0, 70, 0, 70, 70]);
      await vi.waitFor(() => expect(socket.sent.at(-1)).toContain('map/m1/floor/add'));
      const [[, added]] = socket.bodies.slice(-1) as [string, { id: string }][];
      event({ type: 'FLOOR_ADDED', mapId: 'm1', floor: { ...planks, id: added.id } });
      fixture.detectChanges();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true }));
      expect(socket.sent.at(-1)).toContain('map/m1/floor/remove');
    });

    it('are selected, changed and refused as the board says', async () => {
      const { canvas, socket, fixture } = await setup(api, { floors: [planks] });
      canvas.floorSelected.emit('f1');
      fixture.detectChanges();
      expect(canvas.selectedFloorId()).toBe('f1');
      canvas.floorChanged.emit({ id: 'f1', points: [0, 0, 140, 0, 140, 70] });
      expect(socket.sent.at(-1)).toContain('map/m1/floor/update');
      canvas.floorRefused.emit('The room is not closed');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'o' }));
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('app-floor-panel .refusal')?.textContent).toBe(
        'The room is not closed',
      );
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', ctrlKey: true }));
      fixture.detectChanges();
      expect(socket.sent.at(-1)).toContain('map/m1/floor/remove');
      expect(canvas.selectedFloorId()).toBeNull();
    });
  });
  describe('Discord', () => {
    it("offers the GM to announce the session in the People box once the campaign's channel is connected", async () => {
      const { fixture, root, button } = await setup({ discord: () => of(discordSettings()) });
      await fixture.whenStable();
      fixture.detectChanges();

      button('People').click();
      fixture.detectChanges();

      expect(root.querySelector('app-discord-announce button')?.textContent?.trim()).toBe(
        'Announce on Discord',
      );
      expect(root.textContent).not.toContain('Discord posts stopped');
    });

    it('tells the GM on the board that Discord stopped taking messages, until it is dismissed', async () => {
      const discord = vi.fn(() => of(discordSettings({ stoppedAt: '2026-12-11T20:30:00Z' })));
      const { fixture, root, button } = await setup({ discord });
      await fixture.whenStable();
      fixture.detectChanges();
      const notice = () =>
        [...root.querySelectorAll('.board-notice')].find((n) =>
          n.textContent?.includes('Discord posts stopped'),
        );

      expect(discord).toHaveBeenCalledWith('s1');
      // Straight to the Discord section, unfolded.
      const link = notice()?.querySelector('a');
      expect(link?.textContent?.trim()).toBe('Connect a new webhook');
      expect(link?.getAttribute('href')).toBe('/campaign?open=discord');
      button('Dismiss').click();
      fixture.detectChanges();
      expect(notice()).toBeUndefined();
    });

    it('asks nothing about Discord for a player', async () => {
      const discord = vi.fn(() => of(discordSettings()));
      await setup({ discord }, {}, { ...gm, participantId: 'p-cara', role: 'PLAYER' });

      expect(discord).not.toHaveBeenCalled();
    });
  });

  describe('handouts', () => {
    const letter: Handout = {
      id: 'h1',
      title: 'Letter',
      playerText: 'Meet me at midnight',
      gmText: null,
      imageId: null,
      revealed: true,
      toAll: true,
      players: null,
      shownAt: '2026-12-11T10:00:00Z',
    };
    const cara: SessionInfo = {
      ...gm,
      participantId: 'p-cara',
      displayName: 'Cara',
      role: 'PLAYER',
    };

    it('counts a handout revealed to a player on the Handouts icon, and pops up one the GM opens, read at once', async () => {
      const { fixture, root, privately } = await setup({}, {}, cara);
      const icon = () => root.querySelector('[aria-label="Handouts section"]')!;

      privately({ type: 'HANDOUT_UPDATED', handout: letter });
      fixture.detectChanges();
      expect(icon().querySelector('.badge')?.textContent).toBe('1');
      expect(root.querySelector('app-handout-window')).toBeNull();

      privately({
        type: 'HANDOUT_OPENED',
        handout: { ...letter, shownAt: '2026-12-11T11:00:00Z' },
      });
      await new Promise((resolve) => setTimeout(resolve));
      fixture.detectChanges();
      expect(root.querySelector('app-handout-window')?.textContent).toContain(
        'Meet me at midnight',
      );
      expect(icon().querySelector('.badge')).toBeNull();
    });

    it('opens a handout for the players, telling the GM none of them is here, and deletes one with Undo in the notice only', async () => {
      const { fixture, event, button, socket } = await setup();
      event({
        type: 'HANDOUT_UPDATED',
        handout: { ...letter, revealed: false, gmText: '', players: [] },
      });
      fixture.detectChanges();
      button('Handouts section').click();
      fixture.detectChanges();

      button('Open Letter for players').click();
      fixture.detectChanges();
      expect(socket.bodies.at(-1)).toEqual(['handout/open', { handoutId: 'h1' }]);
      expect(told().join('\n')).toContain('Letter revealed: none of its players is here now');

      button('Delete Letter').click();
      fixture.detectChanges();
      const [destination, removed] = socket.bodies.at(-1)!;
      expect(destination).toBe('handout/remove');
      expect(told().join('\n')).toContain('Letter deleted');

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true }));
      expect(socket.sent.at(-1)).toBe('handout/remove');

      pressInNotice('Undo');
      expect(socket.bodies.at(-1)).toEqual([
        'undo/restore',
        { undoId: (removed as { undoId: string }).undoId },
      ]);
    });
  });
});
