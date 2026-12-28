import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MapState, SessionInfo, SessionSettings } from '../core/models';
import { BoardCanvas, TokenHover, TokenMove } from './board-canvas';
import { PixiBoard, RenderState, TOKEN_IMAGE_SIZE } from './pixi-board';

/** The board drawn by a stand-in for Pixi (which needs WebGL): what the canvas asks it to draw, or to clear. */
function fakePixi() {
  return {
    render: vi.fn(),
    clear: vi.fn(),
    destroy: vi.fn(),
    setPen: vi.fn(),
    setWallColor: vi.fn(),
    setWallThickness: vi.fn(),
    setWallCap: vi.fn(),
    setSelectedWalls: vi.fn(),
    setSelectedStrokes: vi.fn(),
    setSelected: vi.fn(),
    setSelectedFloor: vi.fn(),
    setTool: vi.fn(),
    setPingOnHold: vi.fn(),
    setMoveDistances: vi.fn(),
    setWallsStopMyDrags: vi.fn(),
    setFadedNameOpacity: vi.fn(),
    setCovered: vi.fn(),
    setEraseColors: vi.fn(),
    setLandBrush: vi.fn(),
    setLandShare: vi.fn(),
    setMovedSite: vi.fn(),
    setPickedHex: vi.fn(),
    setWays: vi.fn(),
    setPlacementAreas: vi.fn(),
    setStairsInHand: vi.fn(),
    setRotateHeld: vi.fn(),
    endWallChain: vi.fn(),
    finishFloor: vi.fn(),
    deleteFloorCorner: vi.fn(),
    isBusy: vi.fn(() => false),
    getView: vi.fn(() => ({ centerX: 0, centerY: 0, scale: 1 })),
    showMeasure: vi.fn(),
    cancelTokenDrag: vi.fn(() => true),
    addTokenWaypoint: vi.fn(() => true),
    removeTokenWaypoint: vi.fn(() => false),
    clearMeasure: vi.fn(() => true),
    measureStarts: vi.fn(() => 3),
    keepMeasureOnToolChange: vi.fn(),
  };
}

const map = { id: 'm1', name: 'Town', tokens: [], strokes: [], walls: [], notes: [], objects: [] };
const settings = {
  playersDraw: false,
  playersMoveAnyPc: false,
  doorThickness: 4,
  tokenSnap: 'FREE',
} as unknown as SessionSettings;
const me = { participantId: 'p1', role: 'PLAYER' } as SessionInfo;

describe('BoardCanvas', () => {
  afterEach(() => vi.restoreAllMocks());

  async function render() {
    const pixi = fakePixi();
    vi.spyOn(PixiBoard, 'create').mockResolvedValue(pixi as unknown as PixiBoard);
    const fixture = TestBed.createComponent(BoardCanvas);
    fixture.componentRef.setInput('map', map as unknown as MapState);
    fixture.componentRef.setInput('settings', settings);
    fixture.componentRef.setInput('me', me);
    fixture.componentRef.setInput('imageUrl', (id: string, size?: number) =>
      size ? `/img/${id}?size=${size}` : `/img/${id}`,
    );
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, pixi };
  }

  it('says so when the browser cannot start the board, instead of showing an empty area', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(PixiBoard, 'create').mockRejectedValue(new Error('WebGL unsupported'));
    const fixture = TestBed.createComponent(BoardCanvas);
    fixture.componentRef.setInput('map', map as unknown as MapState);
    fixture.componentRef.setInput('settings', settings);
    fixture.componentRef.setInput('me', me);
    fixture.componentRef.setInput('imageUrl', (id: string) => `/img/${id}`);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const alert = (fixture.nativeElement as HTMLElement).querySelector('[role=alert]');
    expect(alert?.textContent).toContain('could not start WebGL');
    expect(error).toHaveBeenCalled();
  });

  it('tells the board whether a press held still pings, as it does unless turned off', async () => {
    const { fixture, pixi } = await render();
    expect(pixi.setPingOnHold).toHaveBeenLastCalledWith(true);
    fixture.componentRef.setInput('pingOnHold', false);
    fixture.detectChanges();
    expect(pixi.setPingOnHold).toHaveBeenLastCalledWith(false);
  });

  it('tells the board which move distances show, none unless the user chose them', async () => {
    const { fixture, pixi } = await render();
    expect(pixi.setMoveDistances).toHaveBeenLastCalledWith('NONE');
    fixture.componentRef.setInput('moveDistances', 'OWN');
    fixture.detectChanges();
    expect(pixi.setMoveDistances).toHaveBeenLastCalledWith('OWN');
  });

  it('tells the board where new PCs are put: the corner, or the area the GM set', async () => {
    const { fixture, pixi } = await render();
    const last = () => pixi.render.mock.lastCall![0] as RenderState;
    const sized = { ...map, originX: 0, originY: 0, worldWidth: 1400, worldHeight: 1400 };
    fixture.componentRef.setInput('map', sized as unknown as MapState);
    fixture.detectChanges();
    expect(last().pcArea).toEqual({ x: 0, y: 0, width: 560, height: 140 });

    const pcArea = { x: 700, y: 700, width: 140, height: 70 };
    fixture.componentRef.setInput('map', { ...sized, pcArea } as unknown as MapState);
    fixture.detectChanges();
    expect(last().pcArea).toEqual(pcArea);
  });

  it("tells the board whether walls stop the GM's drags, not unless the GM chose so", async () => {
    const { fixture, pixi } = await render();
    expect(pixi.setWallsStopMyDrags).toHaveBeenLastCalledWith(false);
    fixture.componentRef.setInput('wallsStopMyDrags', true);
    fixture.detectChanges();
    expect(pixi.setWallsStopMyDrags).toHaveBeenLastCalledWith(true);
  });

  it('tells the board how strongly partly covered names show, 30% unless the user chose otherwise', async () => {
    const { fixture, pixi } = await render();
    expect(pixi.setFadedNameOpacity).toHaveBeenLastCalledWith(0.3);
    fixture.componentRef.setInput('fadedNameOpacity', 0);
    fixture.detectChanges();
    expect(pixi.setFadedNameOpacity).toHaveBeenLastCalledWith(0);
  });

  it('tells the board how far the panels lie over it, before it is drawn and as they change', async () => {
    const { fixture, pixi } = await render();
    expect(pixi.setCovered).toHaveBeenCalledWith({ left: 0, right: 0 });
    expect(pixi.setCovered.mock.invocationCallOrder[0]).toBeLessThan(
      pixi.render.mock.invocationCallOrder[0],
    );

    fixture.componentRef.setInput('covered', { left: 155, right: 265 });
    fixture.detectChanges();
    expect(pixi.setCovered).toHaveBeenLastCalledWith({ left: 155, right: 265 });
  });

  it('hands the board the pen, wall color, selection and tool, each only when it changes', async () => {
    const { fixture, pixi } = await render();
    expect(pixi.setPen).toHaveBeenLastCalledWith('#ff3b30', 4);
    expect(pixi.setWallColor).toHaveBeenLastCalledWith('#000000');
    expect(pixi.setSelected).toHaveBeenLastCalledWith(null, new Set());
    expect(pixi.setTool).toHaveBeenLastCalledWith('select');
    const calls = () =>
      [pixi.setPen, pixi.setWallColor, pixi.setSelected, pixi.setTool].map(
        (f) => f.mock.calls.length,
      );
    const before = calls();

    // A pen width dragged, and a token selected, do not set the tool again: that redoes the whole board's interactivity.
    fixture.componentRef.setInput('penWidth', 6);
    fixture.detectChanges();
    fixture.componentRef.setInput('selectedTokenId', 't1');
    fixture.detectChanges();
    expect(pixi.setPen).toHaveBeenLastCalledWith('#ff3b30', 6);
    expect(pixi.setSelected).toHaveBeenLastCalledWith('t1', new Set());
    expect(calls()).toEqual([before[0] + 1, before[1], before[2] + 1, before[3]]);

    fixture.componentRef.setInput('tool', 'pen');
    fixture.detectChanges();
    expect(pixi.setTool).toHaveBeenLastCalledWith('pen');
    expect(calls()).toEqual([before[0] + 1, before[1], before[2] + 1, before[3] + 1]);
  });

  it('hands the board the drawings selected with the line select tool, none at first', async () => {
    const { fixture, pixi } = await render();
    expect(pixi.setSelectedStrokes).toHaveBeenLastCalledWith([]);
    fixture.componentRef.setInput('selectedStrokes', ['l1']);
    fixture.detectChanges();
    expect(pixi.setSelectedStrokes).toHaveBeenLastCalledWith(['l1']);
  });

  it('hands the board the walls selected with the wall select tool, none at first', async () => {
    const { fixture, pixi } = await render();
    expect(pixi.setSelectedWalls).toHaveBeenLastCalledWith([]);

    fixture.componentRef.setInput('selectedWalls', ['w1', 'w2']);
    fixture.detectChanges();

    expect(pixi.setSelectedWalls).toHaveBeenLastCalledWith(['w1', 'w2']);
  });

  it('hands the board how new walls end, round at first', async () => {
    const { fixture, pixi } = await render();
    expect(pixi.setWallCap).toHaveBeenLastCalledWith('ROUND');

    fixture.componentRef.setInput('wallCap', 'BUTT');
    fixture.detectChanges();

    expect(pixi.setWallCap).toHaveBeenLastCalledWith('BUTT');
  });

  it('hands the board the thickness new walls are drawn with, thin at first', async () => {
    const { fixture, pixi } = await render();
    expect(pixi.setWallThickness).toHaveBeenLastCalledWith('THIN');

    fixture.componentRef.setInput('wallThickness', 'THICK');
    fixture.detectChanges();

    expect(pixi.setWallThickness).toHaveBeenLastCalledWith('THICK');
  });

  it('hands the board the eraser colors, and again when the user changes them', async () => {
    const { fixture, pixi } = await render();
    expect(pixi.setEraseColors).toHaveBeenLastCalledWith({ whole: '#ff4d4d', part: '#00e5ff' });

    const colors = { whole: '#112233', part: '#445566' };
    fixture.componentRef.setInput('eraseColors', colors);
    fixture.detectChanges();
    expect(pixi.setEraseColors).toHaveBeenLastCalledWith(colors);
  });

  it('draws the map it is given', async () => {
    const { pixi } = await render();

    expect(pixi.render).toHaveBeenCalledWith(expect.objectContaining({ mapId: 'm1' }));
    expect(pixi.clear).not.toHaveBeenCalled();
  });

  it('tells the board whether the map is hatched, not until it says so', async () => {
    const { fixture, pixi } = await render();
    const last = () => (pixi.render.mock.calls.at(-1)![0] as RenderState).hatching;
    expect(last()).toBe(false);

    fixture.componentRef.setInput('map', { ...map, hatching: true } as unknown as MapState);
    fixture.detectChanges();
    await fixture.whenStable();

    expect(last()).toBe(true);
  });

  it("tells the board how long a square is, the map's own or the campaign's, and how diagonals count", async () => {
    const { fixture, pixi } = await render();
    const last = () => pixi.render.mock.calls.at(-1)![0] as RenderState;
    expect([last().square, last().diagonals]).toEqual([
      { size: 1.5, unit: 'm' },
      'EACH_COUNTS_ONE',
    ]);

    fixture.componentRef.setInput('settings', {
      ...settings,
      distances: { square: { size: 5, unit: 'ft' }, diagonals: 'ALTERNATE' },
    });
    fixture.detectChanges();
    await fixture.whenStable();
    expect([last().square, last().diagonals]).toEqual([{ size: 5, unit: 'ft' }, 'ALTERNATE']);

    fixture.componentRef.setInput('map', {
      ...map,
      scale: { size: 1, unit: 'km' },
    } as unknown as MapState);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(last().square).toEqual({ size: 1, unit: 'km' });
  });

  it("tells the board where tokens land on the map, its own placement or the campaign's from before", async () => {
    const { fixture, pixi } = await render();
    const last = () => pixi.render.mock.calls.at(-1)![0] as RenderState;
    expect(last().tokenSnap).toBe('FREE');

    fixture.componentRef.setInput('settings', { ...settings, tokenSnap: 'GRID' });
    fixture.detectChanges();
    await fixture.whenStable();
    expect(last().tokenSnap).toBe('GRID');

    fixture.componentRef.setInput('map', { ...map, tokenSnap: 'HALF' } as unknown as MapState);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(last().tokenSnap).toBe('HALF');
  });

  it("tells the board whether walls stop the players' tokens on the map", async () => {
    const { fixture, pixi } = await render();
    const last = () => pixi.render.mock.calls.at(-1)![0] as RenderState;
    expect(last().wallsStopTokens).toBe(false);

    fixture.componentRef.setInput('map', { ...map, wallsStopTokens: true } as unknown as MapState);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(last().wallsStopTokens).toBe(true);
    expect(last().wallsRouteTokens).toBe(true); // missing: the tokens go round

    fixture.componentRef.setInput('map', {
      ...map,
      wallsStopTokens: true,
      wallsRouteTokens: false,
    } as unknown as MapState);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(last().wallsRouteTokens).toBe(false);
  });

  it("tells the board the viewer's measure color, whether theirs are private, and the others' drags", async () => {
    const { fixture, pixi } = await render();
    const last = () => pixi.render.mock.calls.at(-1)![0] as RenderState;
    expect([last().measureColor, last().measuresPrivate, last().othersDrags.size]).toEqual([
      '#ffffff',
      false,
      0,
    ]);

    const drags = new Map([['orc', { x: 35, y: 35 }]]);
    fixture.componentRef.setInput('measureColor', '#ff8800');
    fixture.componentRef.setInput('measuresPrivate', true);
    fixture.componentRef.setInput('othersDrags', drags);
    fixture.detectChanges();
    await fixture.whenStable();

    expect([last().measureColor, last().measuresPrivate, last().othersDrags]).toEqual([
      '#ff8800',
      true,
      drags,
    ]);
  });

  it("sends the viewer's measures on, and hands the board the others' and the ruler key's asks", async () => {
    const { fixture, pixi } = await render();
    const measured: unknown[] = [];
    fixture.componentInstance.measured.subscribe((m) => measured.push(m));
    const callbacks = vi.mocked(PixiBoard.create).mock.calls[0][1];
    const line = { fromX: 35, fromY: 35, toX: 105, toY: 35 };

    callbacks.measure('m1', line, true, false);
    expect(measured).toEqual([{ mapId: 'm1', line, ended: true, shown: false }]);

    const canvas = fixture.componentInstance;
    const other = { participantId: 'p2', ...line, ended: false, shown: true };
    canvas.showMeasure('m1', other, '#00ff00', 'Bo');
    expect(pixi.showMeasure).toHaveBeenCalledWith('m1', other, '#00ff00', 'Bo');
    expect(canvas.clearMeasure()).toBe(true);
    expect(canvas.cancelTokenDrag()).toBe(true);
    expect(canvas.measureStarts()).toBe(3);
    canvas.keepMeasureOnToolChange();
    expect(pixi.keepMeasureOnToolChange).toHaveBeenCalled();
  });

  it('tells the board whether the campaign tracks Total HP, for the blood drop badges', async () => {
    const { fixture, pixi } = await render();
    const last = () => (pixi.render.mock.calls.at(-1)![0] as RenderState).totalHpShown;
    expect(last()).toBe(false);

    fixture.componentRef.setInput('totalHpShown', true);
    fixture.detectChanges();
    await fixture.whenStable();

    expect(last()).toBe(true);
  });

  it("sends a token's moves on with the waypoints of its drag, and hands the board the waypoint keys", async () => {
    const { fixture, pixi } = await render();
    const moves: TokenMove[] = [];
    fixture.componentInstance.tokenMoved.subscribe((m) => moves.push(m));
    const callbacks = vi.mocked(PixiBoard.create).mock.calls[0][1];

    callbacks.moveToken('orc', 210, 70, 0, true, 'm1', [{ x: 70, y: 140 }]);
    callbacks.moveToken('orc', 280, 70, 0, false, 'm1');
    callbacks.moveToken('orc', 350, 70, 0, true, 'm1', [], { wallsStop: true, placed: true });

    expect(moves).toEqual([
      {
        tokenId: 'orc',
        x: 210,
        y: 70,
        rotation: 0,
        done: true,
        mapId: 'm1',
        waypoints: [{ x: 70, y: 140 }],
      },
      { tokenId: 'orc', x: 280, y: 70, rotation: 0, done: false, mapId: 'm1' },
      {
        tokenId: 'orc',
        x: 350,
        y: 70,
        rotation: 0,
        done: true,
        mapId: 'm1',
        wallsStop: true,
        placed: true,
      },
    ]);
    expect(fixture.componentInstance.addTokenWaypoint()).toBe(true);
    expect(fixture.componentInstance.removeTokenWaypoint()).toBe(false);
    expect(pixi.addTokenWaypoint).toHaveBeenCalledOnce();
    expect(pixi.removeTokenWaypoint).toHaveBeenCalledOnce();
  });

  it('tells which PC/NPC the pointer is on, and which of its badges, as squares in the viewport', async () => {
    const { fixture } = await render();
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      top: 50,
    } as DOMRect);
    const hovered: (TokenHover | null)[] = [];
    fixture.componentInstance.tokenHovered.subscribe((h) => hovered.push(h));
    const callbacks = vi.mocked(PixiBoard.create).mock.calls[0][1];

    callbacks.hoverToken('orc', 40, 30, 20);
    callbacks.hoverToken('orc', 40, 30, 20, { key: 'prone', x: 25, y: 40, radius: 9 });
    callbacks.hoverToken(null, 0, 0, 0);

    expect(hovered).toEqual([
      { tokenId: 'orc', left: 120, top: 60, right: 160, bottom: 100 },
      {
        tokenId: 'orc',
        left: 120,
        top: 60,
        right: 160,
        bottom: 100,
        badge: { key: 'prone', left: 116, top: 81, right: 134, bottom: 99 },
      },
      null,
    ]);
  });

  it('shows the GM a fogged map as unexplored before the first Update FoW, and players nothing new', async () => {
    const { fixture, pixi } = await render();
    const fogged = { ...map, fogEnabled: true, fog: null, worldWidth: 700, worldHeight: 350 };
    const lastFog = () => pixi.render.mock.calls.at(-1)?.[0].fog;

    fixture.componentRef.setInput('map', fogged as unknown as MapState);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(lastFog()).toBeNull(); // a player: their darkness comes from what the server sends

    fixture.componentRef.setInput('me', { ...me, role: 'GM' });
    fixture.detectChanges();
    await fixture.whenStable();
    expect(lastFog()).toMatchObject({ cols: 10, rows: 5, explored: '', visible: '' });
  });

  it('hands the board the same unexplored fog while the board keeps its size, so it is not drawn anew on every change', async () => {
    const { fixture, pixi } = await render();
    const fogged = {
      ...map,
      fogEnabled: true,
      fog: null,
      originX: 0,
      originY: 0,
      worldWidth: 700,
      worldHeight: 350,
    };
    const lastFog = () => pixi.render.mock.calls.at(-1)?.[0].fog;
    const show = async (shown: object) => {
      fixture.componentRef.setInput('map', shown as unknown as MapState);
      fixture.detectChanges();
      await fixture.whenStable();
    };
    fixture.componentRef.setInput('me', { ...me, role: 'GM' });
    await show(fogged);
    const first = lastFog();
    const renders = pixi.render.mock.calls.length;

    await show({ ...fogged, tokens: [{ id: 't1', x: 35, y: 35 }] }); // a token moved: a new map, the same board
    expect(pixi.render.mock.calls.length).toBeGreaterThan(renders);
    expect(lastFog()).toBe(first);

    await show({ ...fogged, tokens: [], worldWidth: 770 }); // the board grew a column
    expect(lastFog()).not.toBe(first);
    expect(lastFog()).toMatchObject({ cols: 11, rows: 5 });
  });

  it('asks for token pictures about as large as tokens are drawn, and for object and map pictures whole', async () => {
    const { fixture, pixi } = await render();
    fixture.componentRef.setInput('map', { ...map, mapImageId: 'm' } as unknown as MapState);
    fixture.detectChanges();
    await fixture.whenStable();
    const state = pixi.render.mock.calls.at(-1)![0] as RenderState;

    expect(state.tokenImageUrl('t')).toBe(`/img/t?size=${TOKEN_IMAGE_SIZE}`);
    // At least four times the 56 pixels a token is drawn across, and one of the sizes the server hands out.
    expect(TOKEN_IMAGE_SIZE).toBeGreaterThanOrEqual(4 * 56);
    expect([64, 128, 256, 512]).toContain(TOKEN_IMAGE_SIZE);
    expect(state.objectImageUrl('o')).toBe('/img/o');
    expect(state.mapUrl).toBe('/img/m');
  });

  it('clears the board when the map goes away, so a hidden map does not stay on screen', async () => {
    const { fixture, pixi } = await render();

    fixture.componentRef.setInput('map', null);
    fixture.detectChanges();
    await fixture.whenStable();

    expect(pixi.clear).toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('not revealed a map yet');
  });

  it('says the board is loading, not that no map is revealed, until it has arrived', async () => {
    const { fixture } = await render();

    fixture.componentRef.setInput('map', null);
    fixture.componentRef.setInput('loading', true);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Loading the board...');
    expect(fixture.nativeElement.textContent).not.toContain('not revealed');
  });
});

@Component({
  imports: [BoardCanvas],
  template: `<app-board-canvas [map]="null" [settings]="null" [me]="null" [imageUrl]="url">
    <p class="laid-over">Getting started</p>
  </app-board-canvas>`,
})
class CanvasWithCard {
  protected readonly url = () => '';
}

describe('BoardCanvas content', () => {
  afterEach(() => vi.restoreAllMocks());

  it('lays what the page puts in it over the board', async () => {
    vi.spyOn(PixiBoard, 'create').mockResolvedValue(fakePixi() as unknown as PixiBoard);
    const fixture = TestBed.createComponent(CanvasWithCard);
    fixture.detectChanges();
    await fixture.whenStable();

    const canvas = (fixture.nativeElement as HTMLElement).querySelector('app-board-canvas')!;
    expect(canvas.querySelector('.laid-over')?.textContent).toBe('Getting started');
  });
});
