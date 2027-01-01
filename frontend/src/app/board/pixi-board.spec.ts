import { Container, FederatedPointerEvent, Graphics, Point, Sprite } from 'pixi.js';
import { afterEach, beforeAll, beforeEach, describe, expect, it, Mock, vi } from 'vitest';
import {
  drawlessApp,
  floor,
  mapObject,
  mockCallbacks,
  note,
  renderState,
  stroke,
  token,
  wall,
} from '../../testing/pixi-board';
import { travelMap, travelSite } from '../../testing/travel-map';
import { hexCenter } from '../core/hexes';
import type { AreaTemplate } from '../core/models';
import { FIRST_BRUSH } from '../travel/brush';
import { LandGrid } from '../travel/land-grid';
import type { BoardCallbacks } from './pixi/board-api';
import { GRID_SIZE, type Viewer } from './pixi/board-context';
import type { Eraser } from './pixi/eraser';
import { MeasureLayer, MY_MEASURE } from './pixi/measure-layer';
import type { Plate } from './pixi/plate';
import { STAIRS_OUTLINE_LABEL, StairsLayer } from './pixi/stairs-layer';
import {
  MY_TEMPLATE,
  TemplateActions,
  TemplateContext,
  TemplateLayer,
} from './pixi/template-layer';
import type { NoteLayer } from './pixi/note-layer';
import type { ObjectLayer } from './pixi/object-layer';
import type { TokenLayer } from './pixi/token-layer';
import { PixiBoard, Tool } from './pixi-board';
import { hideExpectedErrors, JSDOM_PICTURE_ERRORS } from '../../testing/expected-errors';

/** A pointer event as Pixi hands it to the board: the main button at a point on the canvas, unless told otherwise. */
function pointer(
  x: number,
  y: number,
  fields: Partial<FederatedPointerEvent> = {},
): FederatedPointerEvent {
  return {
    button: 0,
    pointerType: 'mouse',
    altKey: false,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    global: new Point(x, y),
    stopPropagation: () => undefined,
    ...fields,
  } as unknown as FederatedPointerEvent;
}

/** The boards made by the test under way; they listen on the window, which other specs share, until destroyed. */
const boards: PixiBoard[] = [];

/** A whole board on the screen of the tests, drawing nothing, and the mocks of its callbacks. */
async function makeBoard() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const callbacks = mockCallbacks();
  const app = drawlessApp();
  const board = await PixiBoard.create(host, callbacks as unknown as BoardCallbacks, app);
  boards.push(board);
  /** The board shown at its natural size from its top left corner, so screen and board points are the same. */
  const naturalSize = () => board.applyView(400, 300, 1);
  return { board, app, host, callbacks, naturalSize };
}

/** The board's tokens layer: where a press on a token starts (the board routes it from there). */
function tokensOf(board: PixiBoard): TokenLayer {
  return (board as unknown as { tokens: TokenLayer }).tokens;
}

/** Where the object is drawn and takes presses, beneath the tokens. */
function objectContainer(board: PixiBoard, id: string): Container {
  return (board as unknown as { objects: ObjectLayer }).objects.turnable(id)!.container;
}

/** Where the note's booklet is drawn and takes presses. */
function noteContainer(board: PixiBoard, id: string): Container {
  const notes = (board as unknown as { notes: NoteLayer }).notes;
  return (notes as unknown as { views: Map<string, { container: Container }> }).views.get(id)!
    .container;
}

const orc = token({ id: 'orc', label: 'Orc', x: 140, y: 210 });

// jsdom loads no pictures: the board logs that it could not, as it should, which is kept out of the output.
hideExpectedErrors(JSDOM_PICTURE_ERRORS);

describe('PixiBoard', () => {
  beforeAll(() => {
    // jsdom watches no sizes; the board only asks to be told when its host changes size.
    globalThis.ResizeObserver ??= class {
      observe(): void {
        // no sizes change in the tests
      }
      unobserve(): void {
        // nothing is observed
      }
      disconnect(): void {
        // nothing is observed
      }
    } as unknown as typeof ResizeObserver;
  });
  afterEach(() => {
    boards.splice(0).forEach((board) => board.destroy());
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  describe("walls stopping the players' tokens", () => {
    it('stop a player on a map that says so, never the GM', async () => {
      const { board } = await makeBoard();
      const viewer = () => (board as unknown as { viewer: Viewer }).viewer;

      board.render(renderState({ isGm: false, wallsStopTokens: true }));
      expect(viewer().wallsStop).toBe(true);
      board.render(renderState({ isGm: true, wallsStopTokens: true }));
      expect(viewer().wallsStop).toBe(false);
      board.render(renderState({ isGm: false, wallsStopTokens: false }));
      expect(viewer().wallsStop).toBe(false);
    });

    it("take a player's token round walls where they stop it and the map says so, never the GM's", async () => {
      const { board } = await makeBoard();
      const viewer = () => (board as unknown as { viewer: Viewer }).viewer;

      board.render(renderState({ isGm: false, wallsStopTokens: true, wallsRouteTokens: true }));
      expect(viewer().wallsRoute).toBe(true);
      board.render(renderState({ isGm: false, wallsStopTokens: true, wallsRouteTokens: false }));
      expect(viewer().wallsRoute).toBe(false);
      board.render(renderState({ isGm: false, wallsStopTokens: false, wallsRouteTokens: true }));
      expect(viewer().wallsRoute).toBe(false);
      board.render(renderState({ isGm: true, wallsStopTokens: true, wallsRouteTokens: true }));
      expect(viewer().wallsRoute).toBe(false);
    });

    it('cancel the drag under way with Esc', async () => {
      const { board } = await makeBoard();
      const cancel = vi.spyOn(tokensOf(board), 'cancelDragBack').mockReturnValue(true);

      expect(board.cancelTokenDrag()).toBe(true);
      expect(cancel).toHaveBeenCalledOnce();
    });

    it('set and take back the waypoints of the drag under way', async () => {
      const { board } = await makeBoard();
      const add = vi.spyOn(tokensOf(board), 'addWaypoint').mockReturnValue(true);
      const remove = vi.spyOn(tokensOf(board), 'removeWaypoint').mockReturnValue(false);

      expect(board.addTokenWaypoint()).toBe(true);
      expect(board.removeTokenWaypoint()).toBe(false);
      expect(add).toHaveBeenCalledOnce();
      expect(remove).toHaveBeenCalledOnce();
    });
  });

  it('puts its canvas in the host, and fits a new map in the window', async () => {
    const { board, app, host } = await makeBoard();
    expect(host.contains(app.canvas)).toBe(true);

    board.render(renderState({ worldWidth: 1400, worldHeight: 1050 }));

    expect(board.getView().scale).toBeCloseTo(Math.min(800 / 1400, 600 / 1050) * 0.95);
    expect(board.getView().centerX).toBeCloseTo(700);
    expect(board.getView().centerY).toBeCloseTo(525);
  });

  it('lets Pixi follow the pointer only over its canvas, not over a window lying on it, until destroyed', async () => {
    const { board, app } = await makeBoard();
    const features = app.renderer.events.features;
    const fire = (type: string) =>
      app.canvas.dispatchEvent(new PointerEvent(type, { pointerId: 1 }));
    expect(features.move).toBe(false);

    fire('pointerover');
    expect(features.move).toBe(true);
    fire('pointerout');
    expect(features.move).toBe(false);

    board.destroy();
    expect(features.move).toBe(true);
  });

  it('shows the tokens and objects of what it renders, and nothing once cleared', async () => {
    const { board, app } = await makeBoard();
    board.render(renderState({ tokens: [orc], objects: [mapObject({ id: 'table' })] }));
    const world = app.stage.children[0] as Container;

    expect(tokensOf(board).views.has('orc')).toBe(true);
    expect(world.visible).toBe(true);

    board.clear();
    expect(world.visible).toBe(false);
  });

  it('lets go of the selection and pans when the empty board is pressed with the select tool', async () => {
    const { board, app, callbacks, naturalSize } = await makeBoard();
    board.render(renderState());
    naturalSize();
    const before = board.getView();

    app.stage.emit('pointerdown', pointer(400, 300));
    app.stage.emit('globalpointermove', pointer(460, 340));
    app.stage.emit('pointerup', pointer(460, 340));

    expect(callbacks.selectToken).toHaveBeenCalledWith(null);
    expect(board.getView().centerX).toBeCloseTo(before.centerX - 60);
    expect(board.getView().centerY).toBeCloseTo(before.centerY - 40);
  });

  describe('erasing parts of drawings', () => {
    const line = stroke({ id: 's1', points: [100, 100, 300, 100] });

    async function sweep(tool: 'eraser' | 'part-eraser', shiftKey = false) {
      const made = await makeBoard();
      made.board.render(renderState({ strokes: [line] }));
      made.naturalSize();
      made.board.setTool(tool);
      made.app.stage.emit('pointerdown', pointer(200, 60, { shiftKey }));
      made.app.stage.emit('globalpointermove', pointer(200, 140, { shiftKey }));
      expect(made.callbacks.eraseAlong).not.toHaveBeenCalled();
      return made;
    }

    it.each([
      ['the part eraser', 'part-eraser', false],
      ['the drawing eraser with Shift', 'eraser', true],
    ] as const)('sends where %s went, once let go', async (_, tool, shiftKey) => {
      const { app, callbacks } = await sweep(tool, shiftKey);

      app.stage.emit('pointerup', pointer(200, 140, { shiftKey }));

      expect(callbacks.eraseAlong).toHaveBeenCalledTimes(1);
      const [path, radius] = callbacks.eraseAlong.mock.calls[0];
      expect(path).toHaveLength(4);
      expect(radius).toBeCloseTo(8);
      expect(callbacks.eraseStroke).not.toHaveBeenCalled();
    });

    it('sends it when the held eraser is let go before the button', async () => {
      const { board, app, callbacks } = await sweep('eraser', true);

      board.setTool('pen');
      expect(callbacks.eraseAlong).toHaveBeenCalledTimes(1);

      app.stage.emit('globalpointermove', pointer(250, 140));
      app.stage.emit('pointerup', pointer(250, 140));
      expect(callbacks.eraseAlong).toHaveBeenCalledTimes(1);
      expect(callbacks.addStroke).not.toHaveBeenCalled();
    });

    it('gives it up when another map is shown', async () => {
      const { board, app, callbacks } = await sweep('part-eraser');

      board.render(renderState({ mapId: 'm2' }));
      app.stage.emit('pointerup', pointer(200, 140));

      expect(callbacks.eraseAlong).not.toHaveBeenCalled();
    });

    it('does nothing for one who may not draw', async () => {
      const { board, app, callbacks, naturalSize } = await makeBoard();
      board.render(renderState({ strokes: [line], isGm: false, playersDraw: false }));
      naturalSize();
      board.setTool('part-eraser');

      app.stage.emit('pointerdown', pointer(200, 100));
      app.stage.emit('pointerup', pointer(200, 100));

      expect(callbacks.eraseAlong).not.toHaveBeenCalled();
    });
  });

  describe('erasing parts of walls', () => {
    const line = wall({ id: 'w1', x1: 100, y1: 100, x2: 310, y2: 100 });

    async function wallBoard(tool: 'wall-eraser' | 'wall-part-eraser') {
      const made = await makeBoard();
      made.board.render(renderState({ walls: [line] }));
      made.naturalSize();
      made.board.setTool(tool);
      return made;
    }

    it.each([
      ['the wall part eraser', 'wall-part-eraser', false],
      ['the wall eraser with Shift', 'wall-eraser', true],
    ] as const)(
      'takes a stretch with a click of %s, and parts with a drag',
      async (_, tool, shiftKey) => {
        const { app, callbacks } = await wallBoard(tool);

        app.stage.emit('pointerdown', pointer(200, 100, { shiftKey }));
        app.stage.emit('pointerup', pointer(200, 100, { shiftKey }));
        expect(callbacks.eraseWallPiece).toHaveBeenCalledTimes(1);
        expect(callbacks.eraseWallParts).not.toHaveBeenCalled();

        const dragged = await wallBoard(tool);
        dragged.app.stage.emit('pointerdown', pointer(200, 60, { shiftKey }));
        dragged.app.stage.emit('globalpointermove', pointer(200, 140, { shiftKey }));
        dragged.app.stage.emit('pointerup', pointer(200, 140, { shiftKey }));
        expect(dragged.callbacks.eraseWallParts.mock.calls[0][0].map((part) => part.id)).toEqual([
          'w1',
        ]);
        expect(dragged.callbacks.eraseWallPiece).not.toHaveBeenCalled();
      },
    );

    it('takes parts of a wall that bends, told along its whole length', async () => {
      const { board, app, callbacks, naturalSize } = await makeBoard();
      // 200 right, then 200 down
      const bent = wall({ id: 'w1', x1: 100, y1: 100, x2: 300, y2: 300, bends: [300, 100] });
      board.render(renderState({ walls: [bent] }));
      naturalSize();
      board.setTool('wall-part-eraser');

      app.stage.emit('pointerdown', pointer(260, 200));
      app.stage.emit('globalpointermove', pointer(340, 200));
      app.stage.emit('pointerup', pointer(340, 200));

      const [part] = callbacks.eraseWallParts.mock.calls[0][0];
      expect(part.spans).toHaveLength(1);
      const [from, to] = part.spans[0];
      expect((from + to) / 2).toBeCloseTo(0.75);
    });

    it('takes the half squares dragged over with Alt', async () => {
      const { app, callbacks } = await wallBoard('wall-part-eraser');

      app.stage.emit('pointerdown', pointer(145, 100, { altKey: true }));
      app.stage.emit('globalpointermove', pointer(170, 100, { altKey: true }));
      app.stage.emit('pointerup', pointer(170, 100, { altKey: true }));

      const [part] = callbacks.eraseWallParts.mock.calls[0][0];
      expect(part.id).toBe('w1');
      expect(part.spans[0][0]).toBeCloseTo(40 / 210);
      expect(part.spans[0][1]).toBeCloseTo(75 / 210);
    });

    it('marks half squares while Alt is held, and keeps its release from the browser', async () => {
      const { board, app } = await wallBoard('wall-part-eraser');
      const eraser = (board as unknown as { eraser: Eraser }).eraser;
      const alt = (type: 'keydown' | 'keyup') => {
        const event = new KeyboardEvent(type, {
          key: 'Alt',
          altKey: type === 'keydown',
          cancelable: true,
        });
        window.dispatchEvent(event);
        return event.defaultPrevented;
      };
      const draw = vi.spyOn(eraser, 'draw');

      alt('keydown'); // the pointer is not on the board yet
      expect(draw).not.toHaveBeenCalled();
      alt('keyup');

      app.stage.emit('globalpointermove', pointer(200, 100));
      draw.mockClear();
      expect(alt('keydown')).toBe(true);
      expect(draw).toHaveBeenCalledTimes(1);
      expect(alt('keyup')).toBe(true);
      expect(draw).toHaveBeenCalledTimes(2);

      const setAlt = vi.spyOn(eraser, 'setAlt');
      app.stage.emit('globalpointermove', pointer(205, 100, { altKey: true }));
      expect(setAlt).toHaveBeenLastCalledWith(true);
    });

    it('marks in the new eraser colors at once', async () => {
      const { board, app } = await wallBoard('wall-part-eraser');
      const eraser = (board as unknown as { eraser: Eraser }).eraser;
      app.stage.emit('globalpointermove', pointer(200, 100));
      const stroke = vi.spyOn(eraser.highlight, 'stroke');

      board.setEraseColors({ whole: '#112233', part: '#445566' });

      const colors = stroke.mock.calls.map(([style]) => (style as { color: number }).color);
      expect(colors).toEqual(expect.arrayContaining([0x112233, 0x445566]));
    });

    it('removes whole walls with Shift', async () => {
      const { app, callbacks } = await wallBoard('wall-part-eraser');

      app.stage.emit('pointerdown', pointer(200, 100, { shiftKey: true }));
      app.stage.emit('pointerup', pointer(200, 100, { shiftKey: true }));

      expect(callbacks.removeWall).toHaveBeenCalledWith('w1');
      expect(callbacks.eraseWallPiece).not.toHaveBeenCalled();
    });

    it('tells which eraser is in effect as Shift is pressed and let go', async () => {
      const { callbacks } = await wallBoard('wall-eraser');
      expect(callbacks.eraserChanged).toHaveBeenLastCalledWith('wall-eraser');

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', shiftKey: true }));
      expect(callbacks.eraserChanged).toHaveBeenLastCalledWith('wall-part-eraser');
      window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift', shiftKey: false }));
      expect(callbacks.eraserChanged).toHaveBeenLastCalledWith('wall-eraser');
    });
  });

  it('draws a line with the pen: what the pointer went through, once let go', async () => {
    const { board, app, callbacks, naturalSize } = await makeBoard();
    board.render(renderState());
    naturalSize();
    board.setTool('pen');

    app.stage.emit('pointerdown', pointer(100, 100));
    app.stage.emit('globalpointermove', pointer(150, 120));
    app.stage.emit('globalpointermove', pointer(200, 160));
    expect(callbacks.addStroke).not.toHaveBeenCalled();
    app.stage.emit('pointerup', pointer(200, 160));

    expect(callbacks.addStroke).toHaveBeenCalledTimes(1);
    const points = callbacks.addStroke.mock.calls[0][0] as number[];
    expect(points.slice(0, 2)).toEqual([100, 100]);
    expect(points.slice(-2)).toEqual([200, 160]);
  });

  it('places a note where the GM presses with the note tool', async () => {
    const { board, app, callbacks, naturalSize } = await makeBoard();
    board.render(renderState());
    naturalSize();
    board.setTool('note');

    app.stage.emit('pointerdown', pointer(250.4, 175.6));

    expect(callbacks.placeNote).toHaveBeenCalledWith(250, 176);
  });

  it('tells where the GM clicks, unrounded, while lining up the grid', async () => {
    const { board, app, callbacks, naturalSize } = await makeBoard();
    board.render(renderState());
    naturalSize();
    board.setTool('line-up');

    app.stage.emit('pointerdown', pointer(250.4, 175.6));

    expect(callbacks.pickPoint).toHaveBeenCalledWith(250.4, 175.6);
    expect(callbacks.placeNote).not.toHaveBeenCalled();
  });

  it('tells where the GM clicks with + Stairs, over a token too', async () => {
    const { board, app, callbacks, naturalSize } = await makeBoard();
    board.render(renderState({ tokens: [orc] }));
    naturalSize();
    board.setTool('stairs');
    board.setStairsInHand({ foot: null });

    app.stage.emit('pointerdown', pointer(140, 210));

    expect(callbacks.placeStairs).toHaveBeenCalledExactlyOnceWith(140, 210);
    expect(callbacks.selectToken).not.toHaveBeenCalled();
  });

  it('lights up stairs under the pointer with Move, and all that work under a drag', async () => {
    const { board, app, callbacks, naturalSize } = await makeBoard();
    const objects = [
      mapObject({ id: 'foot', x: 455, y: 105, stairs: { up: { tag: 'A' } } }),
      mapObject({ id: 'top', x: 455, y: 455, stairs: { down: { tag: 'A' } } }),
    ];
    board.render(renderState({ tokens: [orc], objects }));
    naturalSize();
    const lit = () =>
      (board as unknown as { stairs: StairsLayer }).stairs.layer.children.filter(
        (c) => c.label === STAIRS_OUTLINE_LABEL,
      ).length / 2;

    app.stage.emit('globalpointermove', pointer(460, 110));
    expect(callbacks.hoverStairs).toHaveBeenLastCalledWith('foot');
    expect(lit()).toBe(1);

    tokensOf(board).views.get('orc')!.container.emit('pointerdown', pointer(140, 210));
    app.stage.emit('globalpointermove', pointer(240, 260));
    expect(callbacks.hoverStairs).toHaveBeenLastCalledWith(null);
    expect(lit()).toBe(2);
    app.stage.emit('pointerup', pointer(240, 260));
    expect(lit()).toBe(0);
    expect(callbacks.releaseToken).toHaveBeenCalledExactlyOnceWith('orc');
  });

  it('tells how the view shows the board each time it is drawn', async () => {
    // Frames come when the test says so: those of the test's browser may take long, or never come.
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame));
    try {
      const { board, callbacks, naturalSize } = await makeBoard();
      board.render(renderState());
      naturalSize();
      frames.splice(0).forEach((frame) => frame(0));
      expect(callbacks.viewShown).toHaveBeenLastCalledWith(
        expect.objectContaining({ scale: 1, width: expect.any(Number) }),
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('drags a pressed token, selecting it, and sends where it was let go', async () => {
    const { board, app, callbacks, naturalSize } = await makeBoard();
    board.render(renderState({ tokens: [orc] }));
    naturalSize();
    const container = tokensOf(board).views.get('orc')!.container;

    container.emit('pointerdown', pointer(140, 210));
    app.stage.emit('globalpointermove', pointer(240, 260));
    app.stage.emit('pointerup', pointer(240, 260));

    expect(callbacks.selectToken).toHaveBeenCalledWith('orc');
    expect(callbacks.moveToken).toHaveBeenLastCalledWith('orc', 240, 260, 0, true, 'm1');
  });

  it('gives a press on a token a player may not move to their own PC under it, else pans', async () => {
    const { board, app, callbacks, naturalSize } = await makeBoard();
    const hero = { ...orc, id: 'hero', type: 'PC' as const, ownerParticipantId: 'p1' };
    const harpy = { ...orc, id: 'harpy', elevation: 4 };
    board.render(renderState({ isGm: false, myParticipantId: 'p1', tokens: [hero, harpy] }));
    naturalSize();
    const harpyDisc = tokensOf(board).views.get('harpy')!.container;

    harpyDisc.emit('pointerdown', pointer(140, 210));
    app.stage.emit('globalpointermove', pointer(210, 210));
    app.stage.emit('pointerup', pointer(210, 210));
    expect(callbacks.selectToken).toHaveBeenCalledWith('hero');
    expect(callbacks.moveToken).toHaveBeenLastCalledWith('hero', 210, 210, 0, true, 'm1');

    // The harpy alone: the board pans.
    board.render(renderState({ isGm: false, myParticipantId: 'p1', tokens: [harpy] }));
    callbacks.moveToken.mockClear();
    harpyDisc.emit('pointerdown', pointer(140, 210));
    app.stage.emit('pointerup', pointer(140, 210));
    expect(callbacks.moveToken).not.toHaveBeenCalled();
  });

  it('pings where a press is held still, dropping the drag, unless that is turned off', async () => {
    const { board, callbacks, app, naturalSize } = await makeBoard();
    board.render(renderState({ tokens: [orc] }));
    naturalSize();
    vi.useFakeTimers();
    try {
      const container = tokensOf(board).views.get('orc')!.container;
      container.emit('pointerdown', pointer(140, 210));
      vi.advanceTimersByTime(600);
      expect(callbacks.ping).toHaveBeenCalledWith(140, 210, false);
      app.stage.emit('pointerup', pointer(140, 210));

      board.setPingOnHold(false);
      container.emit('pointerdown', pointer(140, 210));
      vi.advanceTimersByTime(600);
      app.stage.emit('globalpointermove', pointer(240, 260));
      app.stage.emit('pointerup', pointer(240, 260));
      expect(callbacks.ping).toHaveBeenCalledTimes(1);
      expect(callbacks.moveToken).toHaveBeenLastCalledWith('orc', 240, 260, 0, true, 'm1');
    } finally {
      vi.useRealTimers();
    }
  });

  describe('Alt held from the press', () => {
    const crate = mapObject({ id: 'crate', x: 200, y: 200 });
    const statue = mapObject({ id: 'statue', x: 600, y: 400, locked: true });
    const clue = note({ id: 'clue', x: 400, y: 100 });
    const door = wall({ id: 'door', kind: 'DOOR', x1: 100, y1: 500, x2: 200, y2: 500 });
    const alt = { altKey: true };

    async function boardWithAll() {
      const made = await makeBoard();
      made.board.render(
        renderState({ tokens: [orc], objects: [crate, statue], notes: [clue], walls: [door] }),
      );
      made.naturalSize();
      return made;
    }

    const orcOf = (board: PixiBoard) => tokensOf(board).views.get('orc')!.container;

    it('drags a token or object snapped to the grid, pinging nothing', async () => {
      const { board, app, callbacks } = await boardWithAll();

      orcOf(board).emit('pointerdown', pointer(140, 210, alt));
      expect(callbacks.selectToken).not.toHaveBeenCalled();
      app.stage.emit('globalpointermove', pointer(243, 264, alt));
      app.stage.emit('pointerup', pointer(243, 264, alt));
      expect(callbacks.selectToken).toHaveBeenCalledWith('orc');
      const [id, x, y, , final] = callbacks.moveToken.mock.lastCall!;
      expect([id, x % (GRID_SIZE / 2), y % (GRID_SIZE / 2), final]).toEqual(['orc', 0, 0, true]);

      objectContainer(board, 'crate').emit('pointerdown', pointer(200, 200, alt));
      expect(callbacks.selectObject).not.toHaveBeenCalledWith('crate');
      app.stage.emit('globalpointermove', pointer(303, 254));
      const free = callbacks.moveObject.mock.lastCall!.slice(0, 3);
      app.stage.emit('globalpointermove', pointer(303, 254, alt));
      app.stage.emit('pointerup', pointer(303, 254, alt));
      expect(callbacks.selectObject).toHaveBeenCalledWith('crate');
      expect(free).toEqual(['crate', 303, 254]);
      expect(callbacks.moveObject.mock.lastCall!.slice(0, 3)).not.toEqual(free);
      expect(callbacks.ping).not.toHaveBeenCalled();
    });

    /** An Alt press on everything there is to press, let go after {@code ms} without moving, checked each time. */
    async function pressEverything(ms: number, check: (ping: Mock, x: number, y: number) => void) {
      const { board, app, callbacks } = await boardWithAll();
      const presses: [Container[], number, number][] = [
        [[orcOf(board)], 140, 210],
        [[objectContainer(board, 'crate')], 200, 200],
        [[noteContainer(board, 'clue')], 400, 100],
        [[app.stage], 700, 550],
        [[app.stage], 150, 500], // the door
        [[objectContainer(board, 'statue'), app.stage], 600, 400], // locked: it leaves the press to the board
      ];
      vi.useFakeTimers();
      try {
        for (const [targets, x, y] of presses) {
          targets.forEach((target) => target.emit('pointerdown', pointer(x, y, alt)));
          app.stage.emit('globalpointermove', pointer(x + 2, y, alt));
          vi.advanceTimersByTime(ms);
          app.stage.emit('pointerup', pointer(x + 2, y, alt));
          check(callbacks.ping, x, y);
        }
      } finally {
        vi.useRealTimers();
      }
      expect(callbacks.selectToken).not.toHaveBeenCalled();
      expect(callbacks.selectObject).not.toHaveBeenCalled();
      expect(callbacks.moveToken).not.toHaveBeenCalled();
      expect(callbacks.moveObject).not.toHaveBeenCalled();
      expect(callbacks.moveNote).not.toHaveBeenCalled();
      expect(callbacks.openNote).not.toHaveBeenCalled();
      expect(callbacks.toggleDoor).not.toHaveBeenCalled();
      return callbacks.ping;
    }

    it('pings when soon let go without moving, selecting, moving and opening nothing', async () => {
      const ping = await pressEverything(150, (mock, x, y) =>
        expect(mock).toHaveBeenLastCalledWith(x, y, false),
      );
      expect(ping).toHaveBeenCalledTimes(6);
    });

    it('does nothing at all when let go later without moving: the drag was thought better of', async () => {
      const ping = await pressEverything(600, () => undefined);
      expect(ping).not.toHaveBeenCalled();
    });

    it('still drags, snapped, when it moves later', async () => {
      const { board, app, callbacks } = await boardWithAll();
      vi.useFakeTimers();
      try {
        orcOf(board).emit('pointerdown', pointer(140, 210, alt));
        vi.advanceTimersByTime(600);
        app.stage.emit('globalpointermove', pointer(243, 264, alt));
        app.stage.emit('pointerup', pointer(243, 264, alt));
      } finally {
        vi.useRealTimers();
      }
      const [id, x, y, , final] = callbacks.moveToken.mock.lastCall!;
      expect([id, x % (GRID_SIZE / 2), y % (GRID_SIZE / 2), final]).toEqual(['orc', 0, 0, true]);
      expect(callbacks.ping).not.toHaveBeenCalled();
    });

    it('drags a note, and pans the empty board', async () => {
      const { board, app, callbacks } = await boardWithAll();
      noteContainer(board, 'clue').emit('pointerdown', pointer(400, 100, alt));
      app.stage.emit('globalpointermove', pointer(450, 150, alt));
      app.stage.emit('pointerup', pointer(450, 150, alt));
      expect(callbacks.moveNote).toHaveBeenLastCalledWith('clue', 450, 150, true, 'm1');

      const before = board.getView();
      app.stage.emit('pointerdown', pointer(700, 550, alt));
      app.stage.emit('globalpointermove', pointer(650, 530, alt));
      app.stage.emit('pointerup', pointer(650, 530, alt));
      expect(board.getView().centerX).toBeCloseTo(before.centerX + 50);
      expect(board.getView().centerY).toBeCloseTo(before.centerY + 20);
      expect(callbacks.ping).not.toHaveBeenCalled();
    });

    it("draws the GM's box with Shift, which pings and pulls when let go without moving", async () => {
      const { app, callbacks } = await boardWithAll();
      const both = { altKey: true, shiftKey: true };
      app.stage.emit('pointerdown', pointer(150, 150, both));
      app.stage.emit('globalpointermove', pointer(250, 250, both));
      app.stage.emit('pointerup', pointer(250, 250, both));
      expect(callbacks.selectObjects).toHaveBeenLastCalledWith(['crate'], false);
      expect(callbacks.ping).not.toHaveBeenCalled();

      app.stage.emit('pointerdown', pointer(700, 550, both));
      app.stage.emit('pointerup', pointer(700, 550, both));
      expect(callbacks.ping).toHaveBeenLastCalledWith(700, 550, true);
      expect(callbacks.selectObjects).toHaveBeenCalledTimes(1);
    });

    it('drags nothing when what was pressed is gone before it moves', async () => {
      const { board, app, callbacks } = await boardWithAll();
      const containers: [Container, number, number][] = [
        [orcOf(board), 140, 210],
        [objectContainer(board, 'crate'), 200, 200],
        [noteContainer(board, 'clue'), 400, 100],
      ];
      for (const [container, x, y] of containers) {
        container.emit('pointerdown', pointer(x, y, alt));
        board.render(renderState());
        app.stage.emit('globalpointermove', pointer(x + 50, y + 50, alt));
        app.stage.emit('pointerup', pointer(x + 50, y + 50, alt));
        board.render(renderState({ tokens: [orc], objects: [crate], notes: [clue] }));
      }
      expect(callbacks.moveToken).not.toHaveBeenCalled();
      expect(callbacks.moveObject).not.toHaveBeenCalled();
      expect(callbacks.moveNote).not.toHaveBeenCalled();
      expect(callbacks.ping).not.toHaveBeenCalled();
    });
  });

  describe('a travel map', () => {
    const grid = new LandGrid('HEX_FLAT', 8, 6);
    const middle = hexCenter('HEX_FLAT', grid.hex(11));
    async function traveling(tool: Tool = 'select', isGm = true) {
      const made = await makeBoard();
      const travel = { ...travelMap(), sites: [travelSite({ hex: 11 })] };
      made.board.render(renderState({ travel, gridShape: 'HEX_FLAT', isGm }));
      made.board.setTool(tool);
      made.naturalSize();
      const press = (x: number, y: number) =>
        made.app.stage.emit('pointerdown', pointer(x, y, { target: made.app.stage }));
      const move = (x: number, y: number) =>
        made.app.stage.emit('globalpointermove', pointer(x, y));
      const release = (x: number, y: number) => made.app.stage.emit('pointerup', pointer(x, y));
      const click = (x: number, y: number) => {
        press(x, y);
        release(x, y);
      };
      return { ...made, press, move, release, click };
    }

    it('picks the hex clicked, for a player too, and none beside the map', async () => {
      const { callbacks, click } = await traveling('select', false);
      click(middle.x + 10, middle.y);
      expect(callbacks.pickHex).toHaveBeenLastCalledWith(11);
      click(799, 599);
      expect(callbacks.pickHex).toHaveBeenLastCalledWith(null);
      expect(callbacks.openHex).not.toHaveBeenCalled();
    });

    it('opens a hex clicked twice in a row, and not one clicked again later', async () => {
      const { callbacks, click } = await traveling();
      const now = vi.spyOn(performance, 'now').mockReturnValue(1_000);
      click(middle.x, middle.y);
      now.mockReturnValue(3_000);
      click(middle.x, middle.y);
      expect(callbacks.openHex).not.toHaveBeenCalled();
      now.mockReturnValue(3_200);
      click(middle.x, middle.y);
      expect(callbacks.openHex).toHaveBeenCalledExactlyOnceWith(11);
      expect(callbacks.pickHex).toHaveBeenCalledTimes(2);
    });

    it('picks none when the board is dragged, or a press held still pings', async () => {
      vi.useFakeTimers();
      try {
        const { callbacks, press, move, release } = await traveling();
        press(middle.x, middle.y);
        move(middle.x + 60, middle.y);
        release(middle.x + 60, middle.y);
        press(middle.x, middle.y);
        vi.advanceTimersByTime(600);
        release(middle.x, middle.y);
        expect(callbacks.ping).toHaveBeenCalledOnce();
        expect(callbacks.pickHex).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it('drags a site with the sites in hand, and paints nothing meanwhile', async () => {
      const { board, app, callbacks, press, move, release } = await traveling('land');
      const next = hexCenter('HEX_FLAT', grid.hex(19));
      board.setLandBrush({ ...FIRST_BRUSH, what: 'site' });
      move(middle.x, middle.y);
      expect(app.canvas.style.cursor).toBe('grab');
      press(middle.x, middle.y);
      expect(board.isBusy()).toBe(true);
      move(next.x, next.y);
      release(next.x, next.y);
      expect(callbacks.moveSite).toHaveBeenCalledExactlyOnceWith(travelSite().id, 19, 0);

      press(middle.x, middle.y);
      move(next.x, next.y);
      expect(board.cancelTokenDrag()).toBe(true); // Escape
      release(next.x, next.y);
      press(middle.x, middle.y);
      move(next.x, next.y);
      board.setTool('ruler');
      release(next.x, next.y);
      expect(callbacks.moveSite).toHaveBeenCalledOnce();
      expect(callbacks.paintLand).not.toHaveBeenCalled();
    });

    it('marks the hexes dragged over, and puts a site in the one clicked', async () => {
      const { board, callbacks, press, move, release, click } = await traveling('explore');
      const next = hexCenter('HEX_FLAT', grid.hex(19));
      press(middle.x, middle.y);
      move(next.x, next.y);
      release(next.x, next.y);
      expect(callbacks.exploreHexes).toHaveBeenCalledExactlyOnceWith('m1', [11, 19], true);
      board.setTool('site');
      click(next.x, next.y);
      expect(callbacks.placeSite).toHaveBeenCalledExactlyOnceWith(19, 0);
      expect(callbacks.pickHex).not.toHaveBeenCalled();
    });
  });

  describe('a locked object', () => {
    const crate = mapObject({ id: 'crate', x: 200, y: 200, width: 2, height: 2, locked: true });

    /** A press on the object, which Pixi then hands on to the board, as the object leaves it to the board. */
    function pressCrate(board: PixiBoard, app: { stage: Container }, x: number, y: number) {
      objectContainer(board, 'crate').emit('pointerdown', pointer(x, y));
      app.stage.emit('pointerdown', pointer(x, y));
    }

    it('pans the board when the GM drags it, moving nothing', async () => {
      const { board, app, callbacks, naturalSize } = await makeBoard();
      board.render(renderState({ objects: [crate] }));
      naturalSize();
      const before = board.getView();

      pressCrate(board, app, 200, 200);
      app.stage.emit('globalpointermove', pointer(260, 240));
      app.stage.emit('pointerup', pointer(260, 240));

      expect(callbacks.moveObject).not.toHaveBeenCalled();
      expect(callbacks.selectObject).not.toHaveBeenCalledWith('crate');
      expect(board.getView().centerX).toBeCloseTo(before.centerX - 60);
      expect(board.getView().centerY).toBeCloseTo(before.centerY - 40);
    });

    it('is selected by a click that does not move', async () => {
      const { board, app, callbacks, naturalSize } = await makeBoard();
      board.render(renderState({ objects: [crate] }));
      naturalSize();

      pressCrate(board, app, 200, 200);
      app.stage.emit('globalpointermove', pointer(201, 200));
      app.stage.emit('pointerup', pointer(201, 200));

      expect(callbacks.selectObject).toHaveBeenLastCalledWith('crate');
      expect(callbacks.moveObject).not.toHaveBeenCalled();
    });

    it('still opens its menu on a right click', async () => {
      const { board, app, callbacks, naturalSize } = await makeBoard();
      board.render(renderState({ objects: [crate] }));
      naturalSize();

      objectContainer(board, 'crate').emit('pointerdown', pointer(200, 200, { button: 2 }));
      app.stage.emit('pointerdown', pointer(200, 200, { button: 2 }));
      app.stage.emit('pointerup', pointer(200, 200, { button: 2 }));

      expect(callbacks.openObjectMenu).toHaveBeenCalledWith('crate', 200, 200);
    });
  });

  it('lays the names out again when the user changes how strongly partly covered ones show', async () => {
    const { board } = await makeBoard();
    const arrange = vi.spyOn(tokensOf(board), 'arrangeNames');

    board.setFadedNameOpacity(0.3); // as it is
    expect(arrange).not.toHaveBeenCalled();

    board.setFadedNameOpacity(0.6);
    expect(arrange).toHaveBeenCalledTimes(1);
  });

  describe('a right click on a PC/NPC', () => {
    /** A right press on the orc, which Pixi then hands on to the board, as the token leaves it to the board. */
    function rightPressOrc(board: PixiBoard, app: { stage: Container }) {
      tokensOf(board)
        .views.get('orc')!
        .container.emit('pointerdown', pointer(140, 210, { button: 2 }));
      app.stage.emit('pointerdown', pointer(140, 210, { button: 2 }));
    }

    it("opens the GM's menu for it where it was pressed, selecting nothing and moving nothing", async () => {
      const { board, app, callbacks, naturalSize } = await makeBoard();
      board.render(renderState({ tokens: [orc] }));
      naturalSize();

      rightPressOrc(board, app);
      app.stage.emit('pointerup', pointer(140, 210, { button: 2 }));

      expect(callbacks.openTokenMenu).toHaveBeenCalledWith('orc', 140, 210);
      expect(callbacks.openObjectMenu).not.toHaveBeenCalled();
      expect(callbacks.selectToken).not.toHaveBeenCalled();
      expect(callbacks.moveToken).not.toHaveBeenCalled();
    });

    it('pans the board instead when dragged', async () => {
      const { board, app, callbacks, naturalSize } = await makeBoard();
      board.render(renderState({ tokens: [orc] }));
      naturalSize();
      const before = board.getView();

      rightPressOrc(board, app);
      app.stage.emit('globalpointermove', pointer(200, 250, { button: 2 }));
      app.stage.emit('pointerup', pointer(200, 250, { button: 2 }));

      expect(callbacks.openTokenMenu).not.toHaveBeenCalled();
      expect(board.getView().centerX).toBeCloseTo(before.centerX - 60);
    });

    it('opens nothing for a player, nor once the PC/NPC is gone', async () => {
      const player = await makeBoard();
      player.board.render(renderState({ tokens: [orc], isGm: false }));
      player.naturalSize();
      rightPressOrc(player.board, player.app);
      player.app.stage.emit('pointerup', pointer(140, 210, { button: 2 }));
      expect(player.callbacks.openTokenMenu).not.toHaveBeenCalled();

      const gm = await makeBoard();
      gm.board.render(renderState({ tokens: [orc] }));
      gm.naturalSize();
      rightPressOrc(gm.board, gm.app);
      gm.board.render(renderState({ tokens: [] }));
      gm.app.stage.emit('pointerup', pointer(140, 210, { button: 2 }));
      expect(gm.callbacks.openTokenMenu).not.toHaveBeenCalled();
    });
  });

  describe('doors the GM clicks with Move', () => {
    const door = wall({ id: 'door', kind: 'DOOR', x1: 100, y1: 100, x2: 170, y2: 100 });
    const hidden = wall({ id: 'hidden', kind: 'SECRET_DOOR', x1: 100, y1: 300, x2: 170, y2: 300 });
    const found = wall({
      id: 'found',
      kind: 'SECRET_DOOR',
      revealed: true,
      x1: 100,
      y1: 500,
      x2: 170,
      y2: 500,
    });
    // A building, with a found secret door of its own over it.
    const building = mapObject({ id: 'building', x: 700, y: 300, width: 2, height: 2 });
    const inBuilding = wall({
      id: 'inBuilding',
      kind: 'SECRET_DOOR',
      revealed: true,
      x1: 665,
      y1: 300,
      x2: 735,
      y2: 300,
    });

    async function boardWithDoors() {
      const made = await makeBoard();
      made.board.render(
        renderState({ walls: [door, hidden, found, inBuilding], objects: [building] }),
      );
      made.naturalSize();
      const click = (x: number, y: number, keys = {}) => {
        made.app.stage.emit('pointerdown', pointer(x, y, keys));
        made.app.stage.emit('pointerup', pointer(x, y));
      };
      return { ...made, click };
    }

    it('opens a door, reveals a secret one, and with Ctrl/Cmd+click hides a found one again', async () => {
      const { callbacks, click } = await boardWithDoors();

      click(135, 100);
      click(135, 300);
      click(135, 500);
      click(135, 500, { ctrlKey: true });
      click(135, 500, { metaKey: true });
      // Ctrl/Cmd+click on a door or a secret door not found yet does what a click does.
      click(135, 100, { ctrlKey: true });
      click(135, 300, { metaKey: true });

      expect(callbacks.toggleDoor.mock.calls).toEqual([['door'], ['found'], ['door']]);
      expect(callbacks.revealSecretDoor.mock.calls).toEqual([['hidden'], ['hidden']]);
      expect(callbacks.hideSecretDoor.mock.calls).toEqual([['found'], ['found']]);
    });

    it('hides a found secret door drawn over an object with Ctrl/Cmd+click, rather than selecting the object', async () => {
      const { board, callbacks } = await boardWithDoors();
      const object = objectContainer(board, 'building');

      object.emit('pointerdown', pointer(700, 300, { ctrlKey: true }));
      expect(callbacks.hideSecretDoor).toHaveBeenCalledExactlyOnceWith('inBuilding');
      expect(callbacks.toggleObject).not.toHaveBeenCalled();

      // Away from the door, Ctrl/Cmd+click selects the object, as ever.
      object.emit('pointerdown', pointer(700, 340, { metaKey: true }));
      expect(callbacks.toggleObject).toHaveBeenCalledExactlyOnceWith('building');
      expect(callbacks.hideSecretDoor).toHaveBeenCalledOnce();
    });
  });

  describe('several objects', () => {
    const crate = mapObject({ id: 'crate', x: 200, y: 200 });
    const barrel = mapObject({ id: 'barrel', x: 300, y: 200 });
    const statue = mapObject({ id: 'statue', x: 600, y: 400, locked: true });

    async function boardWithObjects() {
      const made = await makeBoard();
      made.board.render(renderState({ objects: [crate, barrel, statue] }));
      made.naturalSize();
      return made;
    }

    it('adds an object to the selection, or takes it away, with Ctrl/Cmd+click, a locked one too', async () => {
      const { board, callbacks } = await boardWithObjects();
      objectContainer(board, 'crate').emit('pointerdown', pointer(200, 200, { ctrlKey: true }));
      objectContainer(board, 'statue').emit('pointerdown', pointer(600, 400, { metaKey: true }));
      expect(callbacks.toggleObject.mock.calls).toEqual([['crate'], ['statue']]);
      expect(callbacks.selectObject).not.toHaveBeenCalled();
    });

    it('selects the objects a Shift+drag box touches, and adds those a Ctrl/Cmd+drag box touches', async () => {
      const { board, app, callbacks } = await boardWithObjects();
      const before = board.getView();
      app.stage.emit('pointerdown', pointer(150, 150, { shiftKey: true }));
      app.stage.emit('globalpointermove', pointer(250, 250, { shiftKey: true }));
      app.stage.emit('globalpointermove', pointer(320, 260, { shiftKey: true }));
      app.stage.emit('pointerup', pointer(320, 260));
      expect(callbacks.selectObjects).toHaveBeenLastCalledWith(['crate', 'barrel'], false);

      for (const keys of [
        { ctrlKey: true },
        { metaKey: true },
        { shiftKey: true, ctrlKey: true },
      ]) {
        app.stage.emit('pointerdown', pointer(700, 500, keys));
        app.stage.emit('globalpointermove', pointer(590, 390, keys));
        app.stage.emit('pointerup', pointer(590, 390));
        expect(callbacks.selectObjects).toHaveBeenLastCalledWith(['statue'], true);
      }
      expect(callbacks.selectObjects).toHaveBeenCalledTimes(4);
      expect(board.getView().centerX).toBeCloseTo(before.centerX); // no pan
    });

    it('takes a Shift+click on the empty board for a click, which lets go of the selection', async () => {
      const { app, callbacks } = await boardWithObjects();
      app.stage.emit('pointerdown', pointer(50, 50, { shiftKey: true }));
      app.stage.emit('pointerup', pointer(50, 50));
      expect(callbacks.selectObjects).not.toHaveBeenCalled();
      expect(callbacks.selectToken).toHaveBeenCalledWith(null);
    });

    it('keeps the selection on a Ctrl/Cmd+click on the empty board, as one that missed an object', async () => {
      const { app, callbacks } = await boardWithObjects();
      for (const keys of [{ ctrlKey: true }, { metaKey: true }]) {
        app.stage.emit('pointerdown', pointer(50, 50, keys));
        app.stage.emit('pointerup', pointer(50, 50));
      }
      expect(callbacks.selectObjects).not.toHaveBeenCalled();
      expect(callbacks.selectToken).not.toHaveBeenCalled();
    });

    it("pans a player's Ctrl/Cmd+drag on the empty board, which has no objects to select", async () => {
      const { board, app, callbacks } = await boardWithObjects();
      board.render(renderState({ objects: [crate, barrel, statue], isGm: false }));
      const before = board.getView();
      app.stage.emit('pointerdown', pointer(700, 500, { ctrlKey: true }));
      app.stage.emit('globalpointermove', pointer(590, 390, { ctrlKey: true }));
      app.stage.emit('pointerup', pointer(590, 390));
      expect(callbacks.selectObjects).not.toHaveBeenCalled();
      expect(board.getView().centerX).not.toBeCloseTo(before.centerX);
    });

    it('drags the selected objects together, and a click on one of them selects just it', async () => {
      const { board, app, callbacks } = await boardWithObjects();
      board.setSelected('barrel', new Set(['crate', 'barrel']));

      objectContainer(board, 'crate').emit('pointerdown', pointer(200, 200));
      app.stage.emit('globalpointermove', pointer(250, 230));
      app.stage.emit('pointerup', pointer(250, 230));
      expect(callbacks.selectObject).not.toHaveBeenCalled();
      expect(callbacks.moveObjects).toHaveBeenLastCalledWith(
        [
          { id: 'crate', x: 250, y: 230, rotation: 0 },
          { id: 'barrel', x: 350, y: 230, rotation: 0 },
        ],
        true,
        'm1',
      );

      objectContainer(board, 'barrel').emit('pointerdown', pointer(350, 230));
      app.stage.emit('pointerup', pointer(350, 230));
      expect(callbacks.selectObject).toHaveBeenCalledWith('barrel');
    });
  });

  describe('another map shown during a drag', () => {
    const crate = mapObject({ id: 'crate', x: 200, y: 200 });
    const barrel = mapObject({ id: 'barrel', x: 300, y: 200 });
    const clue = note({ id: 'clue', x: 100, y: 100 });

    /** The board showing map m1 with these, at its natural size, and a clock past the first send's pause. */
    async function boardOnM1(fields: Parameters<typeof renderState>[0]) {
      vi.spyOn(performance, 'now').mockReturnValue(1000);
      const made = await makeBoard();
      made.board.render(renderState(fields));
      made.naturalSize();
      return made;
    }

    /** The calls of every move callback, to see that nothing more is sent. */
    function moves(callbacks: ReturnType<typeof mockCallbacks>): number {
      return (
        callbacks.moveToken.mock.calls.length +
        callbacks.moveObject.mock.calls.length +
        callbacks.moveObjects.mock.calls.length +
        callbacks.moveNote.mock.calls.length
      );
    }

    /** Map m2 is shown, and the pointer then goes on and is let go: nothing of the drag is left to send. */
    function showM2AndLetGo(
      board: PixiBoard,
      app: { stage: Container },
      callbacks: ReturnType<typeof mockCallbacks>,
    ) {
      board.render(renderState({ mapId: 'm2' }));
      const sent = moves(callbacks);
      app.stage.emit('globalpointermove', pointer(300, 300));
      app.stage.emit('pointerup', pointer(300, 300));
      expect(moves(callbacks)).toBe(sent);
    }

    it('settles a dragged token where it is, on the map it was dragged on', async () => {
      const { board, app, callbacks } = await boardOnM1({ tokens: [orc] });

      tokensOf(board).views.get('orc')!.container.emit('pointerdown', pointer(140, 210));
      app.stage.emit('globalpointermove', pointer(240, 260));
      expect(callbacks.moveToken).toHaveBeenLastCalledWith('orc', 240, 260, 0, false, 'm1');

      showM2AndLetGo(board, app, callbacks);
      expect(callbacks.moveToken).toHaveBeenLastCalledWith('orc', 240, 260, 0, true, 'm1');
      expect(callbacks.openStates).not.toHaveBeenCalled();
    });

    it('sends nothing for a token pressed but not moved yet, which the others never saw move', async () => {
      const { board, app, callbacks } = await boardOnM1({ tokens: [orc] });

      tokensOf(board)
        .views.get('orc')!
        .container.emit('pointerdown', pointer(140, 210, { shiftKey: true }));

      showM2AndLetGo(board, app, callbacks);
      expect(callbacks.moveToken).not.toHaveBeenCalled();
      expect(callbacks.openStates).not.toHaveBeenCalled();
    });

    it('settles objects dragged together where they are, selecting none of them', async () => {
      const { board, app, callbacks } = await boardOnM1({ objects: [crate, barrel] });
      board.setSelected('barrel', new Set(['crate', 'barrel']));

      objectContainer(board, 'crate').emit('pointerdown', pointer(200, 200));
      app.stage.emit('globalpointermove', pointer(250, 230));

      showM2AndLetGo(board, app, callbacks);
      expect(callbacks.moveObjects).toHaveBeenLastCalledWith(
        [
          { id: 'crate', x: 250, y: 230, rotation: 0 },
          { id: 'barrel', x: 350, y: 230, rotation: 0 },
        ],
        true,
        'm1',
      );
      expect(callbacks.selectObject).not.toHaveBeenCalled();
    });

    it('settles a dragged note where it is, without opening it', async () => {
      const { board, app, callbacks } = await boardOnM1({ notes: [clue] });

      noteContainer(board, 'clue').emit('pointerdown', pointer(100, 100));
      app.stage.emit('globalpointermove', pointer(200, 150));
      expect(callbacks.moveNote).toHaveBeenLastCalledWith('clue', 200, 150, false, 'm1');

      showM2AndLetGo(board, app, callbacks);
      expect(callbacks.moveNote).toHaveBeenLastCalledWith('clue', 200, 150, true, 'm1');
      expect(callbacks.openNote).not.toHaveBeenCalled();
    });

    it('settles a turn where it is, on the map it was turned on', async () => {
      const { board, app, callbacks } = await boardOnM1({ tokens: [orc] });
      board.setRotateHeld(true);

      // Grabbed straight above the token's center, then turned a quarter round to its right.
      tokensOf(board).views.get('orc')!.container.emit('pointerdown', pointer(140, 150));
      app.stage.emit('globalpointermove', pointer(200, 210));
      expect(callbacks.moveToken).toHaveBeenLastCalledWith('orc', 140, 210, 90, false, 'm1');

      showM2AndLetGo(board, app, callbacks);
      expect(callbacks.moveToken).toHaveBeenLastCalledWith('orc', 140, 210, 90, true, 'm1');
    });
  });

  describe('walls selected with the wall select tool', () => {
    beforeEach(() => vi.stubGlobal('fetch', () => new Promise(() => undefined)));
    afterEach(() => vi.unstubAllGlobals());

    it.each([
      ['Ctrl', { ctrlKey: true }],
      ['Cmd', { metaKey: true }],
    ])(
      'are picked by a click, the nearest within reach, with %s to add; a click beside them picks none',
      async (_, adds) => {
        const made = await makeBoard();
        made.board.render(
          renderState({
            walls: [
              wall({ id: 'w', x1: 70, y1: 140, x2: 280, y2: 140 }),
              wall({ id: 'd', x1: 70, y1: 280, x2: 140, y2: 280, kind: 'DOOR' }),
            ],
          }),
        );
        made.naturalSize();
        made.board.setTool('wall-select');
        const shift = { shiftKey: true };
        const click = (x: number, y: number, keys = {}) => {
          made.app.stage.emit('pointerdown', pointer(x, y, keys));
          made.app.stage.emit('pointerup', pointer(0, 0));
        };

        click(150, 143);
        click(100, 284, adds);
        click(100, 284, shift); // Shift no longer adds: it picks just the one
        click(400, 400, adds); // beside them all, keeping them
        click(400, 400);

        expect(made.callbacks.selectWall.mock.calls).toEqual([
          ['w', false],
          ['d', true],
          ['d', false],
          [null, true],
          [null, false],
        ]);

        // A box: the walls and doors it touches, with Ctrl/Cmd along with those selected.
        const drag = (from: [number, number], to: [number, number], keys = {}) => {
          made.app.stage.emit('pointerdown', pointer(...from, keys));
          made.app.stage.emit('globalpointermove', pointer(...to, keys));
          made.app.stage.emit('pointerup', pointer(...to));
        };
        drag([100, 100], [300, 300]);
        drag([120, 260], [130, 300], adds);
        drag([120, 260], [130, 300], shift);
        expect(made.callbacks.selectWalls.mock.calls).toEqual([
          [['w', 'd'], false],
          [['d'], true],
          [['d'], false],
        ]);
        expect(made.callbacks.selectWall).toHaveBeenCalledTimes(5);
      },
    );

    it('knows where the pointer is on the map while it is over the board, for pasting walls there', async () => {
      const made = await makeBoard();
      made.board.render(renderState({}));
      made.naturalSize();
      expect(made.board.pointerOnBoard()).toBeNull();
      made.app.stage.emit('globalpointermove', pointer(150, 142));
      expect(made.board.pointerOnBoard()).toEqual({ x: 150, y: 142 });
      made.host.dispatchEvent(new Event('pointerleave'));
      expect(made.board.pointerOnBoard()).toBeNull();
    });

    it('drag the walls selected by half squares (with Alt freely); a press on one held still is a click', async () => {
      const made = await makeBoard();
      made.board.render(
        renderState({
          walls: [
            wall({ id: 'w', x1: 70, y1: 140, x2: 280, y2: 140 }),
            wall({ id: 'd', x1: 70, y1: 280, x2: 140, y2: 280, kind: 'DOOR' }),
          ],
        }),
      );
      made.naturalSize();
      made.board.setTool('wall-select');
      made.board.setSelectedWalls(['w', 'd']);
      const drag = (from: [number, number], to: [number, number], fields = {}) => {
        made.app.stage.emit('pointerdown', pointer(...from, fields));
        made.app.stage.emit('globalpointermove', pointer(...to, fields));
        made.app.stage.emit('pointerup', pointer(...to));
      };

      // From a selected wall: both move, 40 and 60 rounded to whole half squares.
      drag([150, 142], [190, 202]);
      drag([150, 142], [161, 145], { altKey: true });
      expect(made.callbacks.moveWalls.mock.calls).toEqual([
        [['w', 'd'], 35, 70],
        [['w', 'd'], 11, 3],
      ]);
      // A press held still on one is a click on it (with Ctrl/Cmd, taking it away); from beside them, a box.
      for (const keys of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }]) {
        made.app.stage.emit('pointerdown', pointer(100, 282, keys));
        made.app.stage.emit('pointerup', pointer(100, 282));
      }
      expect(made.callbacks.selectWall.mock.calls).toEqual([
        ['d', true],
        ['d', true],
        ['d', false],
      ]);
      drag([400, 400], [500, 500]);
      expect(made.callbacks.moveWalls).toHaveBeenCalledTimes(2);
      expect(made.callbacks.selectWalls).toHaveBeenCalledOnce();
    });
  });

  describe('drawings with the line select tool', () => {
    beforeEach(() => vi.stubGlobal('fetch', () => new Promise(() => undefined)));
    afterEach(() => vi.unstubAllGlobals());

    it.each([
      ['Ctrl', { ctrlKey: true }],
      ['Cmd', { metaKey: true }],
    ])(
      'are picked by a click or a box, with %s to add, and the ones selected dragged by half squares',
      async (_, adds) => {
        const made = await makeBoard();
        made.board.render(
          renderState({
            strokes: [
              stroke({ id: 'a', points: [70, 140, 280, 140] }),
              stroke({ id: 'b', points: [70, 280, 140, 280] }),
            ],
          }),
        );
        made.naturalSize();
        made.board.setTool('line-select');
        const drag = (from: [number, number], to: [number, number], fields = {}) => {
          made.app.stage.emit('pointerdown', pointer(...from, fields));
          made.app.stage.emit('globalpointermove', pointer(...to, fields));
          made.app.stage.emit('pointerup', pointer(...to));
        };
        const click = (x: number, y: number, keys = {}) => {
          made.app.stage.emit('pointerdown', pointer(x, y, keys));
          made.app.stage.emit('pointerup', pointer(x, y));
        };

        click(150, 142);
        click(100, 282, adds);
        click(100, 282, { shiftKey: true }); // Shift no longer adds: it picks just the one
        click(400, 400);
        expect(made.callbacks.selectStroke.mock.calls).toEqual([
          ['a', false],
          ['b', true],
          ['b', false],
          [null, false],
        ]);
        drag([50, 100], [300, 300]);
        drag([50, 260], [300, 300], adds);
        drag([50, 260], [300, 300], { shiftKey: true });
        expect(made.callbacks.selectStrokes.mock.calls).toEqual([
          [['a', 'b'], false],
          [['b'], true],
          [['b'], false],
        ]);

        made.board.setSelectedStrokes(['a', 'b']);
        drag([150, 142], [190, 202]);
        expect(made.callbacks.moveStrokes).toHaveBeenCalledExactlyOnceWith(['a', 'b'], 35, 70);
        // Held still on a selected one with Ctrl/Cmd: it is taken away.
        click(150, 142, adds);
        expect(made.callbacks.selectStroke).toHaveBeenLastCalledWith('a', true);
      },
    );
  });

  describe('walls drawn across doors', () => {
    /** A door along y = 140 from 140 to 210. */
    const door = wall({ id: 'd', x1: 140, y1: 140, x2: 210, y2: 140, kind: 'DOOR' });

    async function withTool(tool: Tool) {
      const made = await makeBoard();
      made.board.render(renderState({ walls: [door] }));
      made.naturalSize();
      made.board.setTool(tool);
      const click = (x: number, y: number) => {
        made.app.stage.emit('pointerdown', pointer(x, y));
        made.app.stage.emit('pointerup', pointer(0, 0));
      };
      return { ...made, click };
    }

    beforeEach(() => vi.stubGlobal('fetch', () => new Promise(() => undefined)));
    afterEach(() => vi.unstubAllGlobals());

    it('leave the doors open: a room is placed around them', async () => {
      const { callbacks, click } = await withTool('room-wall');
      click(70, 140);
      click(280, 280);
      expect(callbacks.addWalls).toHaveBeenCalledExactlyOnceWith('WALL', [
        { x1: 70, y1: 140, x2: 140, y2: 140 },
        { x1: 210, y1: 140, x2: 280, y2: 140 },
        { x1: 280, y1: 140, x2: 280, y2: 280 },
        { x1: 280, y1: 280, x2: 70, y2: 280 },
        { x1: 70, y1: 280, x2: 70, y2: 140 },
      ]);
    });

    it('leave the doors open: a wall along one is placed in pieces, one elsewhere whole', async () => {
      const { callbacks, click } = await withTool('wall');
      click(70, 140);
      click(280, 140);
      expect(callbacks.addWalls).toHaveBeenCalledExactlyOnceWith('WALL', [
        { x1: 70, y1: 140, x2: 140, y2: 140 },
        { x1: 210, y1: 140, x2: 280, y2: 140 },
      ]);
      click(280, 280);
      expect(callbacks.addWall).toHaveBeenCalledExactlyOnceWith('WALL', 280, 140, 280, 280);
    });
  });

  describe('floors', () => {
    const planks = floor({ id: 'f1' });

    async function withTool(tool: Tool, state = renderState({ floors: [planks] })) {
      const made = await makeBoard();
      made.board.render(state);
      made.naturalSize();
      made.board.setTool(tool);
      const press = (x: number, y: number) =>
        made.app.stage.emit('pointerdown', pointer(x, y, { timeStamp: x * 1000 + y }));
      const move = (x: number, y: number) =>
        made.app.stage.emit('globalpointermove', pointer(x, y));
      const release = () => made.app.stage.emit('pointerup', pointer(0, 0));
      const click = (x: number, y: number) => (press(x, y), release());
      return { ...made, press, move, release, click };
    }

    beforeEach(() => vi.stubGlobal('fetch', () => new Promise(() => undefined)));
    afterEach(() => vi.unstubAllGlobals());

    describe('a freehand wall', () => {
      /** A board with the tool in hand, a press at (70, 70) and the line drawn on to (280, 140). */
      async function drawing() {
        const made = await makeBoard();
        made.board.render(renderState());
        made.naturalSize();
        made.board.setTool('freehand-wall');
        made.app.stage.emit('pointerdown', pointer(70, 70));
        for (let i = 1; i <= 20; i++) {
          made.app.stage.emit('globalpointermove', pointer(70 + 10.5 * i, 70 + 3.5 * i));
        }
        return made;
      }

      it('is made as it is let go of, the tool kept while it is drawn', async () => {
        const { board, app, callbacks } = await drawing();
        expect(board.isBusy()).toBe(true);
        expect(callbacks.addWalls).not.toHaveBeenCalled();
        app.stage.emit('pointerup', pointer(280, 140));
        expect(callbacks.addWalls).toHaveBeenCalledExactlyOnceWith('WALL', [
          { x1: 70, y1: 70, x2: 280, y2: 140 },
        ]);
        expect(board.isBusy()).toBe(false);
      });

      it('is dropped with Escape, or as another tool is taken', async () => {
        const { board, app, callbacks } = await drawing();
        expect(board.endWallChain()).toBe(true);
        expect(board.endWallChain()).toBe(false);
        expect(board.isBusy()).toBe(false);
        app.stage.emit('pointerup', pointer(280, 140));

        const other = await drawing();
        other.board.setTool('wall');
        other.app.stage.emit('pointerup', pointer(280, 140));
        expect(callbacks.addWalls).not.toHaveBeenCalled();
        expect(other.callbacks.addWalls).not.toHaveBeenCalled();
      });

      it('is kept as far as it got when a second finger starts a pinch', async () => {
        const { host, callbacks } = await drawing();
        for (const pointerId of [1, 2]) {
          host.dispatchEvent(
            new PointerEvent('pointerdown', { pointerId, pointerType: 'touch', bubbles: true }),
          );
        }
        expect(callbacks.addWalls).toHaveBeenCalledExactlyOnceWith('WALL', [
          { x1: 70, y1: 70, x2: 280, y2: 140 },
        ]);
      });
    });

    it('are drawn corner by corner, closed on request or dropped with Escape', async () => {
      const { board, callbacks, click, move } = await withTool('floor');
      click(210, 210);
      click(280, 210);
      move(280, 280);
      click(280, 280);
      expect(board.deleteFloorCorner()).toBe(true);
      click(280, 350);
      expect(board.finishFloor()).toBe(true);
      expect(callbacks.addFloor).toHaveBeenCalledExactlyOnceWith([210, 210, 280, 210, 280, 350]);
      click(210, 210);
      expect(board.endWallChain()).toBe(true);
      expect(board.endWallChain()).toBe(false);
      expect(board.deleteFloorCorner()).toBe(false);
    });

    it('are drawn as a rectangle by two clicks, with no press held in between', async () => {
      const { board, callbacks, click, move } = await withTool('floor-rect');
      click(210, 210);
      expect(board.isBusy()).toBe(false);
      move(350, 280);
      expect(callbacks.addFloor).not.toHaveBeenCalled();
      click(350, 280);
      expect(callbacks.addFloor).toHaveBeenCalledExactlyOnceWith([
        210, 210, 350, 210, 350, 280, 210, 280,
      ]);
      // Escape drops a rectangle under way.
      click(210, 210);
      expect(board.endWallChain()).toBe(true);
      click(350, 280);
      expect(callbacks.addFloor).toHaveBeenCalledTimes(1);
    });

    it('fill a room, or say why not', async () => {
      const { callbacks, click } = await withTool('floor-fill');
      click(300, 300);
      expect(callbacks.floorRefused).toHaveBeenCalledOnce();
    });

    it('are selected and dragged with the edit tool, and beside them the board pans', async () => {
      const { board, callbacks, press, move, release } = await withTool('floor-edit');
      board.setSelectedFloor('f1');
      press(140, 140);
      move(210, 210);
      release();
      expect(callbacks.changeFloor).toHaveBeenCalledExactlyOnceWith(
        'f1',
        [0, 0, 140, 0, 210, 210, 0, 140],
      );
      press(60, 60);
      release();
      expect(callbacks.selectFloor).toHaveBeenLastCalledWith('f1');
      const before = board.getView().centerX;
      press(600, 400);
      expect(callbacks.selectFloor).toHaveBeenLastCalledWith(null);
      move(500, 400);
      release();
      expect(board.getView().centerX).toBeCloseTo(before + 100);
    });

    it('are left alone by other tools, and by players', async () => {
      const { callbacks, click } = await withTool('select');
      click(60, 60);
      const player = await withTool('floor', renderState({ floors: [planks], isGm: false }));
      player.click(60, 60);
      player.click(140, 60);
      expect(player.board.finishFloor()).toBe(false);
      expect(callbacks.selectFloor).not.toHaveBeenCalled();
    });

    it('under way are dropped when another tool is taken or another map shown', async () => {
      const { board, callbacks, click, move } = await withTool('floor-rect');
      click(210, 210);
      move(350, 280);
      board.setTool('select');
      board.setTool('floor-rect');
      click(350, 280); // the first corner again, of a new rectangle
      board.render(renderState({ mapId: 'm2' }));
      click(490, 420);
      expect(callbacks.addFloor).not.toHaveBeenCalled();
    });

    it('lie on the picture, under the grid, and end at the edge of the board', async () => {
      const { app } = await withTool('select');
      const world = app.stage.children[0] as Container;
      const ground = world.children.find((c) => c.mask) as Container;
      expect(ground.children).toHaveLength(2);
      expect((ground.children[1] as Container).children).toHaveLength(1);
      expect(world.children.indexOf(ground)).toBe(2); // the grid comes next
    });
  });

  it('makes the tokens take the pointer only with the select tool', async () => {
    const { board } = await makeBoard();
    board.render(renderState({ tokens: [orc] }));
    const container = () => tokensOf(board).views.get('orc')!.container;
    expect(container().eventMode).toBe('static');

    board.setTool('pen');
    expect(container().eventMode).toBe('none');
    board.setTool('select');
    expect(container().eventMode).toBe('static');
  });

  it('outlines the selected token', async () => {
    const { board } = await makeBoard();
    board.render(renderState({ tokens: [orc] }));

    board.setSelected('orc');
    expect(tokensOf(board).views.get('orc')!.selection.visible).toBe(true);
    board.setSelected(null);
    expect(tokensOf(board).views.get('orc')!.selection.visible).toBe(false);
  });

  it("draws the map's hatching over the fog, as the walls are, and the templates' tint over it, under the tokens", async () => {
    const { board } = await makeBoard();
    const layers = board as unknown as {
      fog: { layer: Container };
      hatching: { layer: Container };
      templateLayer: { fill: Container };
      tokens: { layer: Container };
    };
    const world = layers.hatching.layer.parent!;
    expect(world.getChildIndex(layers.hatching.layer)).toBe(
      world.getChildIndex(layers.fog.layer) + 1,
    );
    expect(world.getChildIndex(layers.templateLayer.fill)).toBe(
      world.getChildIndex(layers.hatching.layer) + 1,
    );
    expect(world.getChildIndex(layers.tokens.layer)).toBe(
      world.getChildIndex(layers.templateLayer.fill) + 2, // the signs of stairs between them
    );
  });

  describe('a picture of the board', () => {
    /** The board drawing nothing, but able to take a picture: what the scene held when it was taken. */
    async function picturing() {
      const made = await makeBoard();
      const canvas = document.createElement('canvas');
      const layers = made.board as unknown as {
        map: { grid: Graphics };
        preview: Graphics;
        tokens: TokenLayer;
        walls: { layer: Graphics; highlight: Graphics };
        strokes: { highlight: Graphics };
        hatching: { layer: Container };
      };
      /** What was shown, and what lay just over the grid, when the picture was taken. */
      const seen: { frame: unknown; resolution: unknown; scene: Record<string, unknown> }[] = [];
      Object.assign(made.app.renderer, {
        resolution: 2,
        extract: {
          canvas: vi.fn((options: { frame: unknown; resolution: unknown }) => {
            const grid = layers.map.grid;
            const over = grid.parent!.children[grid.parent!.getChildIndex(grid) + 1];
            seen.push({
              frame: options.frame,
              resolution: options.resolution,
              scene: {
                gridShown: grid.visible,
                // The pencil grid's sheet: as many pixels as the picture's frame at its resolution.
                pencilGrid:
                  over instanceof Sprite ? [over.texture.width, over.texture.height] : null,
                previewShown: layers.preview.visible,
                wallsShown: layers.walls.layer.visible,
                // The pencil walls, a sheet per color, just under the walls as drawn.
                pencilWalls: (() => {
                  const walls = layers.walls.layer;
                  const under = walls.parent!.children[walls.parent!.getChildIndex(walls) - 1];
                  return under instanceof Sprite || under === layers.tokens.names
                    ? 0
                    : under.children.length;
                })(),
                selectionShown: layers.tokens.views.get('orc')?.selection.visible ?? null,
                wallGlowShown: layers.walls.highlight.visible,
                lineGlowShown: layers.strokes.highlight.visible,
                hatchingShown: layers.hatching.layer.visible,
                tokenShown: layers.tokens.views.get('orc')?.container.visible ?? null,
              },
            });
            return canvas;
          }),
        },
      });
      return { ...made, canvas, seen, layers };
    }

    it('is the part in sight between the panels, at the screen resolution, without the board work', async () => {
      const { board, canvas, seen, layers } = await picturing();
      board.render(
        renderState({
          tokens: [orc],
          showGrid: true,
          // Across the whole board, so in the part in sight too.
          walls: [
            wall({ id: 'w1', x2: 1400, y1: 140, y2: 140, color: '#333333' }),
            wall({ id: 'w2', x2: 1400, y1: 210, y2: 210 }),
          ],
          floors: [floor({ id: 'room' })],
        }),
      );
      board.setSelected('orc');
      board.setCovered({ left: 300, right: 0 });
      const sketchWalls = vi.spyOn(
        layers.walls as unknown as { sketch: (...args: unknown[]) => unknown },
        'sketch',
      );
      layers.preview.visible = true;
      const grid = layers.map.grid;
      const children = grid.parent!.children.length;

      expect(board.sketch()).toBe(canvas);

      expect(seen).toHaveLength(1);
      expect(seen[0].frame).toMatchObject({ x: 300, y: 0, width: 500, height: 600 });
      expect(seen[0].resolution).toBe(2);
      // The walls are sketched knowing the floors, for the hatching outside them; in pencil unless asked for pen.
      expect(sketchWalls).toHaveBeenCalledWith(
        expect.anything(),
        expect.any(Number),
        [expect.objectContaining({ id: 'room' })],
        'pencil',
        null,
      );
      expect(seen[0].scene).toEqual({
        gridShown: false,
        pencilGrid: [1000, 1200],
        previewShown: false,
        wallsShown: false,
        pencilWalls: 2,
        selectionShown: false,
        wallGlowShown: false,
        lineGlowShown: false,
        // The board's own hatching: the picture draws its own, when asked to.
        hatchingShown: false,
        tokenShown: true,
      });
      // All back as it was, the pencil grid and walls gone.
      expect(grid.visible).toBe(true);
      expect(layers.walls.layer.visible).toBe(true);
      expect(grid.parent!.children.length).toBe(children);
      expect(layers.preview.visible).toBe(true);
      expect(layers.tokens.views.get('orc')!.selection.visible).toBe(true);
      expect(layers.walls.highlight.visible).toBe(true);
      expect(layers.strokes.highlight.visible).toBe(true);
      expect(layers.hatching.layer.visible).toBe(true);
    });

    it('draws as the options say: the grid kept to the rooms, no hatching, in pen', async () => {
      const { board, layers } = await picturing();
      board.render(
        renderState({
          showGrid: true,
          walls: [wall({ id: 'w1', x2: 1400, y1: 140, y2: 140 })],
          floors: [floor({ id: 'room' })],
        }),
      );
      const sketchWalls = vi.spyOn(
        layers.walls as unknown as { sketch: (...args: unknown[]) => unknown },
        'sketch',
      );
      const sketchGrid = vi.spyOn(
        layers.map as unknown as { sketchGrid: (...args: unknown[]) => unknown },
        'sketchGrid',
      );

      board.sketch({ gridInRooms: true, hatching: false, drawnWith: 'pen' });

      expect(sketchGrid).toHaveBeenCalledWith(
        expect.anything(),
        expect.any(Number),
        [],
        [expect.objectContaining({ id: 'room' })],
        'pen',
      );
      expect(sketchWalls).toHaveBeenCalledWith(
        expect.anything(),
        expect.any(Number),
        [],
        'pen',
        null,
      );

      // Without the grid kept to the rooms, it is drawn everywhere; in pencil when so chosen.
      board.sketch({ gridInRooms: false, hatching: true, drawnWith: 'pencil' });
      expect(sketchGrid).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.any(Number),
        [],
        null,
        'pencil',
      );
      expect(sketchWalls).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.any(Number),
        [expect.objectContaining({ id: 'room' })],
        'pencil',
        null,
      );

      // The map's hatching color, when it has one, for the picture's hatching too.
      board.render(
        renderState({
          showGrid: true,
          hatchingColor: '#3a2f25',
          walls: [wall({ id: 'w1', x2: 1400, y1: 140, y2: 140 })],
          floors: [floor({ id: 'room' })],
        }),
      );
      board.sketch({ gridInRooms: false, hatching: true, drawnWith: 'pen' });
      expect(sketchWalls).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.any(Number),
        [expect.objectContaining({ id: 'room' })],
        'pen',
        '#3a2f25',
      );
    });

    it('draws no grid when the map shows none', async () => {
      const { board, seen, layers } = await picturing();
      board.render(renderState({ showGrid: false }));
      const children = layers.map.grid.parent!.children.length;

      board.sketch();

      expect(seen[0].scene).toMatchObject({ gridShown: false, pencilGrid: null, pencilWalls: 0 });
      expect(layers.map.grid.parent!.children.length).toBe(children);
      expect(layers.map.grid.visible).toBe(false);
    });
  });

  describe('pictures', () => {
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });

    /** Loads a picture as the layers do, through the board's own loader. */
    function loadTexture(board: PixiBoard, url: string): Promise<unknown> {
      return (board as unknown as { loadTexture(url: string): Promise<unknown> }).loadTexture(url);
    }

    it('asks again for a picture the server was too busy to send, until the board is gone', async () => {
      const { board } = await makeBoard();
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      vi.stubGlobal('createImageBitmap', vi.fn());
      const fetch = vi.fn(
        async () => new Response(null, { status: 429, headers: { 'Retry-After': '2' } }),
      );
      vi.stubGlobal('fetch', fetch);
      const loading = loadTexture(board, '/api/orc.png').catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(fetch).toHaveBeenCalledTimes(2);

      boards.splice(boards.indexOf(board), 1);
      board.destroy();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(await loading).toMatchObject({ name: 'AbortError' });
    });

    it('does not ask again for a picture that is not there', async () => {
      const { board } = await makeBoard();
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      vi.stubGlobal('createImageBitmap', vi.fn());
      const fetch = vi.fn(async () => new Response(null, { status: 404 }));
      vi.stubGlobal('fetch', fetch);
      await expect(loadTexture(board, '/api/orc.png')).rejects.toThrow('HTTP 404');
      await vi.advanceTimersByTimeAsync(60_000);
      expect(fetch).toHaveBeenCalledTimes(1);
    });
  });
  describe('measuring with the ruler', () => {
    /** The board's measures shown. */
    const measuresOf = (board: PixiBoard) =>
      (board as unknown as { measures: MeasureLayer }).measures;

    /** A press on the board, as Pixi hands it: to the stage's capture first, then to the stage. */
    const pressBoard = (app: { stage: Container }, at: FederatedPointerEvent) => {
      app.stage.emit('pointerdowncapture', { ...at, target: app.stage } as FederatedPointerEvent);
      app.stage.emit('pointerdown', at);
    };

    async function measuring() {
      const made = await makeBoard();
      made.board.render(renderState({ tokens: [orc] }));
      made.naturalSize();
      made.board.setTool('ruler');
      return made;
    }

    it('measures with a drag, square middle to square middle, and keeps it once let go of', async () => {
      const { board, app, callbacks } = await measuring();
      expect(app.canvas.style.cursor).toBe('crosshair');

      pressBoard(app, pointer(10, 20));
      expect(board.isBusy()).toBe(true);
      vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 1000);
      app.stage.emit('globalpointermove', pointer(500, 30));
      app.stage.emit('pointerup', pointer(500, 30));

      expect(callbacks.measure.mock.calls.map((call) => call.slice(1))).toEqual([
        [{ fromX: 35, fromY: 35, toX: 35, toY: 35 }, false, false],
        [{ fromX: 35, fromY: 35, toX: 525, toY: 35 }, false, false],
        [{ fromX: 35, fromY: 35, toX: 525, toY: 35 }, true, false],
      ]);
      expect(callbacks.measure.mock.calls.every((call) => call[0] === 'm1')).toBe(true);
      expect(measuresOf(board).get(MY_MEASURE)?.ended).toBe(true);
      expect(board.isBusy()).toBe(false);
      expect(board.measureStarts()).toBe(1);
    });

    it('shows a dot where a measure would start while the ruler is in hand, at once when it is taken', async () => {
      const { board, app, host } = await measuring();
      const aim = () => measuresOf(board).aimAt();

      app.stage.emit('globalpointermove', pointer(10, 20));
      expect(aim()).toEqual({ x: 35, y: 35 });
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Alt', altKey: true }));
      expect(aim()).toEqual({ x: 10, y: 20 });
      window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Alt' }));
      expect(aim()).toEqual({ x: 35, y: 35 });

      pressBoard(app, pointer(10, 20));
      expect(aim()).toBeNull(); // the measure's own end shows it now
      app.stage.emit('pointerup', pointer(10, 20));

      board.setTool('select');
      expect(aim()).toBeNull();
      app.stage.emit('globalpointermove', pointer(80, 20));
      expect(aim()).toBeNull();
      board.setTool('ruler');
      expect(aim()).toEqual({ x: 105, y: 35 });

      host.dispatchEvent(new Event('pointerleave'));
      expect(aim()).toBeNull();
    });

    it('measures freely with Alt rather than pinging, and snaps again when Alt is let go of', async () => {
      const { board, app, callbacks } = await measuring();

      pressBoard(app, pointer(12, 18, { altKey: true }));
      app.stage.emit('globalpointermove', pointer(333, 444, { altKey: true }));
      expect(measuresOf(board).get(MY_MEASURE)?.line).toEqual({
        fromX: 12,
        fromY: 18,
        toX: 333,
        toY: 444,
      });
      window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Alt' }));
      expect(measuresOf(board).get(MY_MEASURE)?.line).toMatchObject({ toX: 315, toY: 455 });
      expect(callbacks.ping).not.toHaveBeenCalled();
    });

    it('lets go of the measure with the next press of another tool, a new tool, or Escape', async () => {
      const { board, app, callbacks } = await measuring();
      const measure = () => {
        board.setTool('ruler');
        pressBoard(app, pointer(35, 35));
        app.stage.emit('pointerup', pointer(35, 35));
      };

      measure();
      board.setTool('select');
      expect(measuresOf(board).get(MY_MEASURE)).toBeUndefined();
      expect(callbacks.measure).toHaveBeenLastCalledWith('m1', null, true, false);

      measure();
      board.keepMeasureOnToolChange(); // the held ruler key gives the tool back
      board.setTool('select');
      expect(measuresOf(board).get(MY_MEASURE)?.ended).toBe(true);
      // A press on a token takes it away before the token takes the press.
      app.stage.emit('pointerdowncapture', {
        ...pointer(140, 210),
        target: tokensOf(board).views.get('orc')!.container,
      } as FederatedPointerEvent);
      expect(measuresOf(board).get(MY_MEASURE)).toBeUndefined();

      measure();
      expect(board.clearMeasure()).toBe(true);
      expect(board.clearMeasure()).toBe(false);
    });

    it('ends a measure under way when the tool changes, and takes it away with Escape mid-drag', async () => {
      const { board, app, callbacks } = await measuring();
      pressBoard(app, pointer(35, 35));
      board.keepMeasureOnToolChange();
      board.setTool('pen');
      expect(callbacks.measure).toHaveBeenLastCalledWith(
        'm1',
        { fromX: 35, fromY: 35, toX: 35, toY: 35 },
        true,
        false,
      );
      expect(board.isBusy()).toBe(false);

      board.setTool('ruler');
      pressBoard(app, pointer(35, 35));
      expect(board.clearMeasure()).toBe(true);
      expect(board.isBusy()).toBe(false);
      app.stage.emit('pointerup', pointer(35, 35));
      expect(callbacks.measure).toHaveBeenLastCalledWith('m1', null, true, false);
    });

    it("takes the viewer's measure from a map left, and the others' too; none without a map, unsaid", async () => {
      const { board, app, callbacks } = await measuring();
      pressBoard(app, pointer(35, 35));
      board.showMeasure('m1', other('p-bo'), '#00ff00', 'Bo');

      board.render(renderState({ mapId: 'm2' }));
      expect(callbacks.measure).toHaveBeenLastCalledWith('m1', null, true, false);
      expect(measuresOf(board).get(MY_MEASURE)).toBeUndefined();
      expect(measuresOf(board).get('p-bo')).toBeUndefined();

      pressBoard(app, pointer(35, 35));
      callbacks.measure.mockClear();
      board.clear();
      expect(measuresOf(board).get(MY_MEASURE)).toBeUndefined();
      expect(callbacks.measure).not.toHaveBeenCalled();
    });

    it("shows another's measure on the map shown, in their color with their name, until taken away", async () => {
      const { board } = await measuring();

      board.showMeasure('m2', other('p-bo'), '#00ff00', 'Bo');
      expect(measuresOf(board).get('p-bo')).toBeUndefined();
      board.showMeasure('m1', other('p-bo'), '#00ff00', 'Bo');
      expect(measuresOf(board).get('p-bo')).toEqual({
        mapId: 'm1',
        line: { fromX: 35, fromY: 35, toX: 245, toY: 35 },
        ended: false,
        shown: true,
        color: '#00ff00',
        name: 'Bo',
      });

      board.showMeasure(
        'm1',
        { ...other('p-bo'), fromX: null, fromY: null, toX: null, toY: null },
        '#00ff00',
        'Bo',
      );
      expect(measuresOf(board).get('p-bo')).toBeUndefined();
    });

    it('drops a measure when a second finger starts a pinch', async () => {
      const { board, app, host, callbacks } = await measuring();
      const touch = (pointerId: number) =>
        host.dispatchEvent(
          new PointerEvent('pointerdown', { pointerId, pointerType: 'touch', bubbles: true }),
        );
      touch(1);
      pressBoard(app, pointer(35, 35, { pointerType: 'touch' }));

      touch(2);

      expect(measuresOf(board).get(MY_MEASURE)).toBeUndefined();
      expect(callbacks.measure).toHaveBeenLastCalledWith('m1', null, true, false);
    });

    it('shows the distance a token is dragged above it, and the one another drags', async () => {
      const { board, app, naturalSize } = await makeBoard();
      const state = renderState({ tokens: [orc] });
      board.render(state);
      naturalSize();
      board.setMoveDistances('ALL');
      const moves = () =>
        (board as unknown as { measureContext: () => { moves: unknown[] } }).measureContext().moves;

      tokensOf(board).views.get('orc')!.container.emit('pointerdown', pointer(140, 210));
      app.stage.emit('globalpointermove', pointer(350, 210));
      expect(moves()).toEqual([
        {
          from: { x: 140, y: 210 },
          via: [],
          bends: [],
          at: { x: 350, y: 210 },
          lands: { x: 350, y: 210 },
          size: 1,
        },
      ]);
      app.stage.emit('pointerup', pointer(350, 210));
      expect(moves()).toEqual([]);

      board.render({ ...state, othersDrags: new Map([['orc', { x: 0, y: 0 }]]) });
      expect(moves()).toEqual([
        {
          from: { x: 0, y: 0 },
          via: [],
          at: { x: 140, y: 210 },
          lands: { x: 140, y: 210 },
          size: 1,
        },
      ]);
      // A player's drag shows the waypoints it goes by.
      const waypoints = [{ x: 70, y: 70 }];
      board.render({ ...state, othersDrags: new Map([['orc', { x: 0, y: 0, waypoints }]]) });
      expect(moves()).toEqual([
        {
          from: { x: 0, y: 0 },
          via: waypoints,
          at: { x: 140, y: 210 },
          lands: { x: 140, y: 210 },
          size: 1,
        },
      ]);
      board.render({ ...state, othersDrags: new Map([['gone', { x: 0, y: 0 }]]) });
      expect(moves()).toEqual([]);
    });

    it("shows none of the move distances until the viewer picks, then their own drag's, or every drag's", async () => {
      const { board, app, naturalSize } = await makeBoard();
      const goblin = token({ id: 'goblin', label: 'Goblin', x: 700, y: 210 });
      board.render(
        renderState({
          tokens: [orc, goblin],
          othersDrags: new Map([['goblin', { x: 560, y: 210 }]]),
        }),
      );
      naturalSize();
      const moves = () =>
        (board as unknown as { measureContext: () => { moves: { from: unknown }[] } })
          .measureContext()
          .moves.map((m) => m.from);
      tokensOf(board).views.get('orc')!.container.emit('pointerdown', pointer(140, 210));
      app.stage.emit('globalpointermove', pointer(350, 210));

      expect(moves()).toEqual([]);
      const render = vi.spyOn(board as unknown as { requestRender: () => void }, 'requestRender');
      board.setMoveDistances('OWN');
      expect(moves()).toEqual([{ x: 140, y: 210 }]);
      expect(render).toHaveBeenCalled();
      board.setMoveDistances('ALL');
      expect(moves()).toEqual([
        { x: 140, y: 210 },
        { x: 560, y: 210 },
      ]);
      render.mockClear();
      board.setMoveDistances('ALL'); // as it is: nothing to draw again
      expect(render).not.toHaveBeenCalled();
      board.setMoveDistances('NONE');
      expect(moves()).toEqual([]);
    });
  });

  describe('placing area templates', () => {
    /** The board's templates shown. */
    const templatesOf = (board: PixiBoard) =>
      (board as unknown as { templateLayer: TemplateLayer }).templateLayer;

    /** A press on the board, as Pixi hands it: to the stage's capture first, then to the stage. */
    const pressBoard = (app: { stage: Container }, at: FederatedPointerEvent) => {
      app.stage.emit('pointerdowncapture', { ...at, target: app.stage } as FederatedPointerEvent);
      app.stage.emit('pointerdown', at);
    };

    /** Bo's placed cone on a map, four squares long from the middle of a square's left side. */
    const bosCone = (fields: Partial<AreaTemplate> = {}): AreaTemplate => ({
      participantId: 'p-bo',
      shape: 'CONE',
      originX: 70,
      originY: 105,
      originSize: null,
      originTokenId: null,
      towardX: 490,
      towardY: 105,
      size: 4,
      ended: true,
      shown: true,
      ...fields,
    });

    async function placing(tool: Tool = 'cone-area') {
      const made = await makeBoard();
      const state = renderState({ tokens: [orc] });
      made.board.render(state);
      made.naturalSize();
      made.board.setTool(tool);
      /** Presses, drags and lets go of the board. */
      const drag = (from: [number, number], to: [number, number]) => {
        pressBoard(made.app, pointer(...from));
        vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 1000);
        made.app.stage.emit('globalpointermove', pointer(...to));
        made.app.stage.emit('pointerup', pointer(...to));
      };
      return { ...made, state, drag };
    }

    it('places the shape in hand with a drag, keeping it once let go of and when another tool is taken', async () => {
      const { board, app, callbacks, drag } = await placing();
      expect(app.canvas.style.cursor).toBe('crosshair');

      drag([72, 103], [350, 105]);

      expect(callbacks.template).toHaveBeenLastCalledWith(
        'm1',
        {
          shape: 'CONE',
          originX: 70,
          originY: 105,
          originSize: null,
          originTokenId: null,
          towardX: 350,
          towardY: 105,
          size: 4,
        },
        true,
        false,
      );
      expect(templatesOf(board).get(MY_TEMPLATE)?.ended).toBe(true);
      expect(board.isBusy()).toBe(false);
      expect(callbacks.measure).not.toHaveBeenCalled();

      board.setTool('ruler');
      expect(templatesOf(board).get(MY_TEMPLATE)).toBeDefined();
    });

    it('tints and counts by the squares only on a map where tokens go on the squares', async () => {
      const { board, state } = await placing();
      const context = () =>
        (board as unknown as { templateContext(): TemplateContext | null }).templateContext();
      expect(context()?.grid).toBe(false);
      board.render({ ...state, tokenSnap: 'HALF' });
      expect(context()?.grid).toBe(false);
      board.render({ ...state, tokenSnap: 'GRID' });
      expect(context()?.grid).toBe(true);
    });

    it('takes every template away when the turn changes in a fight on the map shown', async () => {
      const { board, callbacks, state, drag } = await placing('circle-area');
      drag([70, 70], [210, 70]);
      board.showTemplate('m1', bosCone(), '#00ff00', 'Bo');

      board.render({ ...state });
      expect(templatesOf(board).keys()).toHaveLength(2); // the same turn: nothing

      board.render({ ...state, turn: 'entry-1' });
      expect(callbacks.template).toHaveBeenLastCalledWith('m1', null, true, false);
      expect(templatesOf(board).keys()).toEqual([]);
    });

    it("takes the viewer's from a map left, and the others' too; none without a map, unsaid", async () => {
      const { board, callbacks, drag } = await placing();
      drag([70, 105], [350, 105]);
      board.showTemplate('m1', bosCone(), '#00ff00', 'Bo');

      board.render(renderState({ mapId: 'm2' }));
      expect(callbacks.template).toHaveBeenLastCalledWith('m1', null, true, false);
      expect(templatesOf(board).keys()).toEqual([]);

      drag([70, 105], [350, 105]);
      callbacks.template.mockClear();
      board.clear();
      expect(templatesOf(board).keys()).toEqual([]);
      expect(callbacks.template).not.toHaveBeenCalled();
    });

    it("shows another's on the map shown, until taken away; a GM's × takes it away for everybody", async () => {
      const { board, callbacks } = await placing();

      board.showTemplate('m2', bosCone(), '#00ff00', 'Bo');
      expect(templatesOf(board).get('p-bo')).toBeUndefined();
      board.showTemplate('m1', bosCone(), '#00ff00', 'Bo');
      expect(templatesOf(board).get('p-bo')).toEqual({
        mapId: 'm1',
        template: {
          shape: 'CONE',
          origin: { x: 70, y: 105 },
          toward: { x: 490, y: 105 },
          size: 4,
        },
        ended: true,
        shown: true,
        color: '#00ff00',
        name: 'Bo',
      });
      board.showTemplate('m1', bosCone({ shape: null, originX: null }), '#00ff00', 'Bo');
      expect(templatesOf(board).get('p-bo')).toBeUndefined();

      board.showTemplate('m1', bosCone({ originSize: 1, originTokenId: 'orc' }), '#00ff00', 'Bo');
      expect(templatesOf(board).get('p-bo')?.template.origin).toEqual({
        x: 70,
        y: 105,
        size: 1,
        tokenId: 'orc',
      });
      (templatesOf(board) as unknown as { actions: TemplateActions }).actions.clear('p-bo');
      expect(callbacks.clearTemplate).toHaveBeenCalledExactlyOnceWith('m1', 'p-bo', true);
      expect(templatesOf(board).get('p-bo')).toBeUndefined();
    });

    it("takes the viewer's away with Escape, mid-drag too, and forgets it unsaid when a GM took it", async () => {
      const { board, app, callbacks, drag } = await placing('square-area');
      expect(board.clearTemplate()).toBe(false);

      pressBoard(app, pointer(70, 70));
      expect(board.isBusy()).toBe(true);
      expect(board.clearTemplate()).toBe(true);
      expect(board.isBusy()).toBe(false);
      expect(callbacks.template).toHaveBeenLastCalledWith('m1', null, true, false);
      app.stage.emit('pointerup', pointer(70, 70));

      drag([70, 70], [210, 210]);
      callbacks.template.mockClear();
      board.dropMyTemplate();
      expect(templatesOf(board).get(MY_TEMPLATE)).toBeUndefined();
      expect(callbacks.template).not.toHaveBeenCalled();
    });

    it('shows no dot where the next would start over a plate’s ×, but a hand, and the × takes it away', async () => {
      const { board, app, callbacks, drag } = await placing('circle-area');
      const measures = (board as unknown as { measures: MeasureLayer }).measures;
      drag([70, 70], [210, 70]);
      const close = (
        templatesOf(board) as unknown as { templates: Map<string, { plate: Plate }> }
      ).templates.get(MY_TEMPLATE)!.plate.close;
      templatesOf(board).draw(); // as the board is drawn: the × is a button once it is placed
      const onClose = (x: number) => pointer(x, 300, { target: close });

      app.stage.emit('globalpointermove', pointer(400, 300));
      expect(measures.aimAt()).not.toBeNull();
      expect(app.canvas.style.cursor).toBe('crosshair');

      app.stage.emit('globalpointermove', onClose(401));
      expect(measures.aimAt()).toBeNull();
      expect(app.canvas.style.cursor).toBe('pointer');

      // A press on it is its own (Pixi stops it there): it places nothing, and its tap takes the template away.
      callbacks.template.mockClear();
      app.stage.emit('pointerdowncapture', onClose(401));
      app.stage.emit('globalpointermove', onClose(402));
      close.emit('pointertap', onClose(402));
      app.stage.emit('pointerup', onClose(402));
      expect(callbacks.template).toHaveBeenCalledExactlyOnceWith('m1', null, true, false);
      expect(templatesOf(board).get(MY_TEMPLATE)).toBeUndefined();
      expect(measures.aimAt()).toBeNull();
      expect(app.canvas.style.cursor).toBe('pointer');

      app.stage.emit('globalpointermove', pointer(300, 300));
      expect(measures.aimAt()).not.toBeNull();
      expect(app.canvas.style.cursor).toBe('crosshair');
    });

    it('shows no dot over the rest of a plate either, but an arrow: the plate takes the pointer', async () => {
      const { board, app, drag } = await placing('circle-area');
      const measures = (board as unknown as { measures: MeasureLayer }).measures;
      drag([70, 70], [210, 70]);
      const plate = (
        templatesOf(board) as unknown as { templates: Map<string, { plate: Plate }> }
      ).templates.get(MY_TEMPLATE)!.plate;
      const background = plate.container.children[0];

      app.stage.emit('globalpointermove', pointer(401, 300, { target: background }));
      expect(measures.aimAt()).toBeNull();
      expect(app.canvas.style.cursor).toBe('default');

      app.stage.emit('globalpointermove', pointer(300, 300));
      expect(measures.aimAt()).not.toBeNull();
      expect(app.canvas.style.cursor).toBe('crosshair');
    });

    it('shows no dot over a measure’s plate with the ruler in hand either', async () => {
      const { board, app } = await placing('ruler');
      const measures = (board as unknown as { measures: MeasureLayer }).measures;
      app.stage.emit('globalpointermove', pointer(400, 300));
      expect(measures.aimAt()).not.toBeNull();
      const eye = { eye: 'the eye' };
      const rest = { rest: 'the rest of the plate' };
      vi.spyOn(measures, 'plateUnder').mockImplementation((target) =>
        target === eye ? 'button' : target === rest ? 'plate' : null,
      );

      app.stage.emit('globalpointermove', pointer(401, 300, { target: eye as never }));
      expect(measures.aimAt()).toBeNull();
      expect(app.canvas.style.cursor).toBe('pointer');
      app.stage.emit('globalpointermove', pointer(420, 300, { target: rest as never }));
      expect(measures.aimAt()).toBeNull();
      expect(app.canvas.style.cursor).toBe('default');
    });
  });

  /** Another's measure on a map, from the middle of a square to that of the square three right of it. */
  const other = (participantId: string) => ({
    participantId,
    fromX: 35,
    fromY: 35,
    toX: 245,
    toY: 35,
    ended: false,
    shown: true,
  });
});
