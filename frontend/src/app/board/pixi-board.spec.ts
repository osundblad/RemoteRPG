import { Container, FederatedPointerEvent, Point } from 'pixi.js';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  drawlessApp,
  mapObject,
  mockCallbacks,
  renderState,
  token,
} from '../../testing/pixi-board';
import type { BoardCallbacks } from './pixi/board-api';
import type { ObjectLayer } from './pixi/object-layer';
import type { TokenLayer } from './pixi/token-layer';
import { PixiBoard } from './pixi-board';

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

/** A whole board on the screen of the tests, drawing nothing, and the mocks of its callbacks. */
async function makeBoard() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const callbacks = mockCallbacks();
  const app = drawlessApp();
  const board = await PixiBoard.create(host, callbacks as unknown as BoardCallbacks, app);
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

const orc = token({ id: 'orc', label: 'Orc', x: 140, y: 210 });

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
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('puts its canvas in the host, and fits a new map in the window', async () => {
    const { board, app, host } = await makeBoard();
    expect(host.contains(app.canvas)).toBe(true);

    board.render(renderState({ worldWidth: 1400, worldHeight: 1050 }));

    expect(board.getView().scale).toBeCloseTo(Math.min(800 / 1400, 600 / 1050) * 0.95);
    expect(board.getView().centerX).toBeCloseTo(700);
    expect(board.getView().centerY).toBeCloseTo(525);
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

  it('drags a pressed token, selecting it, and sends where it was let go', async () => {
    const { board, app, callbacks, naturalSize } = await makeBoard();
    board.render(renderState({ tokens: [orc] }));
    naturalSize();
    const container = tokensOf(board).views.get('orc')!.container;

    container.emit('pointerdown', pointer(140, 210));
    app.stage.emit('globalpointermove', pointer(240, 260));
    app.stage.emit('pointerup', pointer(240, 260));

    expect(callbacks.selectToken).toHaveBeenCalledWith('orc');
    expect(callbacks.moveToken).toHaveBeenLastCalledWith('orc', 240, 260, 0, true);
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
});
