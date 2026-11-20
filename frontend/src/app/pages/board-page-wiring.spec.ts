import { Component, forwardRef, input, output, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BoardCanvas } from '../board/board-canvas';
import { ApiService } from '../core/api.service';
import { BoardSocketService, ConnectionState, SocketHandlers } from '../core/board-socket.service';
import { BoardStore } from '../core/board.store';
import { BoardEvent, BoardSnapshot, SessionInfo } from '../core/models';
import { setTabParticipant } from '../core/tab-login';
import { BoardPage } from './board-page';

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
  readonly selectedTokenId = input<unknown>();
  readonly selectedObjectId = input<unknown>();
  readonly campaignStates = input<unknown>();
  readonly showStateTurns = input<unknown>();
  readonly placementAreas = input<unknown>();
  readonly placementAreaChanged = output<unknown>();
  readonly tokenSelected = output<unknown>();
  readonly objectSelected = output<unknown>();
  readonly tokenMoved = output<unknown>();
  readonly objectMoved = output<unknown>();
  readonly strokeDrawn = output<unknown>();
  readonly strokeErased = output<unknown>();
  readonly wallDrawn = output<unknown>();
  readonly wallsDrawn = output<unknown>();
  readonly doorToggled = output<unknown>();
  readonly secretRevealed = output<unknown>();
  readonly wallErased = output<unknown>();
  readonly wallPieceErased = output<unknown>();
  readonly notePlaced = output<unknown>();
  readonly noteMoved = output<unknown>();
  readonly noteOpened = output<unknown>();
  readonly noteHovered = output<unknown>();
  readonly pinged = output<unknown>();
  readonly tokenHovered = output<unknown>();
  readonly statesRequested = output<unknown>();
  readonly hitPointsRequested = output<unknown>();
  readonly objectMenuRequested = output<unknown>();

  readonly viewCenter = vi.fn(() => ({ x: 100, y: 200 }));
  readonly viewRect = vi.fn(() => ({ x: 0, y: 0, width: 2100, height: 1400 }));
  readonly centerOn = vi.fn();
  readonly resetView = vi.fn();
  readonly contentBounds = vi.fn(() => null);
  readonly pictureSize = vi.fn(() => null);
  readonly endWallChain = vi.fn(() => false);
  readonly isBusy = vi.fn(() => false);
  readonly setRotateHeld = vi.fn();
  readonly getView = vi.fn(() => ({ centerX: 0, centerY: 0, scale: 1 }));
  readonly showView = vi.fn();
  readonly showPing = vi.fn();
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
 * reach the page's canvas, dialogs and undo history through the actions the page provides.
 */
async function setup() {
  let handlers!: SocketHandlers;
  const socket = {
    state: signal<ConnectionState>('disconnected'),
    sent: [] as string[],
    connect: (_s: string, _p: string, _gm: boolean, h: SocketHandlers) => (handlers = h),
    disconnect: () => undefined,
    send(destination: string) {
      this.sent.push(destination);
      return true;
    },
  };
  TestBed.configureTestingModule({
    providers: [
      { provide: BoardSocketService, useValue: socket },
      { provide: ApiService, useValue: { board: () => of(snapshot) } },
      provideRouter([]),
    ],
  });
  TestBed.overrideComponent(BoardPage, {
    remove: { imports: [BoardCanvas] },
    add: { imports: [FakeCanvas] },
  });
  TestBed.inject(BoardStore).enter(gm);
  socket.state.set('connected');
  handlers.onConnected();
  await Promise.resolve();

  const fixture = TestBed.createComponent(BoardPage);
  fixture.detectChanges();
  await fixture.whenStable();
  const root = fixture.nativeElement as HTMLElement;
  const canvas = fixture.debugElement.query(By.directive(FakeCanvas))
    .componentInstance as FakeCanvas;
  const event = (e: Partial<BoardEvent>) => handlers.onEvent(e as BoardEvent, 'gm');
  const button = (label: string) =>
    root.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
  return { fixture, root, canvas, socket, event, button };
}

describe('BoardPage wiring', () => {
  afterEach(() => {
    setTabParticipant(null);
    localStorage.clear();
    sessionStorage.clear();
  });

  it("centres the board's view on a PC/NPC from the side panel's list", async () => {
    const { button, canvas } = await setup();

    button('Center map on Pip').click();

    expect(canvas.centerOn).toHaveBeenCalledWith(70, 140);
  });

  it('deletes a PC/NPC from the list at once, and Ctrl+Z on the page brings it back', async () => {
    const { fixture, root, button, socket } = await setup();

    button('Delete Pip').click();
    fixture.detectChanges();
    expect(socket.sent.at(-1)).toBe('map/m1/token/remove');
    expect(root.querySelector('.board-notice')?.textContent).toContain('Pip deleted');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true }));
    expect(socket.sent.at(-1)).toBe('undo/restore');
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

  it('shows two pings that come in a row, both', async () => {
    const { event, canvas } = await setup();
    const ping = (x: number) => ({ participantId: 'p-cara', x, y: 0, pull: false });

    event({ type: 'PING', mapId: 'm1', ping: ping(1) });
    event({ type: 'PING', mapId: 'm1', ping: ping(2) });

    expect(canvas.showPing.mock.calls.map((call) => call[1])).toEqual([1, 2]);
  });
});
