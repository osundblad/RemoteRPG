import { Point } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeBoard, mapObject, renderState, token } from '../../../testing/pixi-board';
import type { Viewer } from './board-context';
import { ObjectLayer } from './object-layer';
import { TokenLayer } from './token-layer';
import { Turning } from './turning';

const orc = token({ id: 'orc', x: 200, y: 200 });
const chest = mapObject({ id: 'chest', x: 400, y: 200, rotation: 30 });

/** Turning on a board with an orc and a chest, shown at its natural size from the top left corner. */
function turning(viewer: Partial<Viewer> = {}) {
  const made = fakeBoard(viewer);
  made.board.view.applyView(400, 300, 1);
  const tokens = new TokenLayer(made.board, {
    pointerDown: vi.fn(),
    pointerOver: vi.fn(),
    lost: vi.fn(),
  });
  const objects = new ObjectLayer(made.board, {
    pointerDown: vi.fn(),
    moved: vi.fn(),
    lost: vi.fn(),
  });
  const state = renderState({ tokens: [orc], objects: [chest] });
  tokens.sync(state, null, null);
  objects.sync(state, null, null, null);
  return { ...made, tokens, turn: new Turning(made.board, tokens, objects) };
}

describe('Turning', () => {
  afterEach(() => vi.restoreAllMocks());

  it('turns a token as far as the pointer goes round its centre, sending at most every 40 ms and where it ends', () => {
    const { turn, callbacks, tokens } = turning();
    vi.spyOn(performance, 'now').mockReturnValue(1000);

    turn.start(turn.turnable('orc')!, new Point(200, 150)); // grabbed above its centre
    expect(turn.id).toBe('orc');
    turn.turnTo(new Point(250, 200), false); // to its right: a quarter turn clockwise
    turn.turnTo(new Point(200, 250), false); // below it: too soon to send
    turn.end();

    expect(tokens.views.get('orc')!.face.angle).toBeCloseTo(180);
    expect(
      callbacks.moveToken.mock.calls.map(([id, x, y, rotation, done]) => [
        id,
        x,
        y,
        Math.round(rotation),
        done,
      ]),
    ).toEqual([
      ['orc', 200, 200, 90, false],
      ['orc', 200, 200, 180, true],
    ]);
    expect(turn.id).toBeNull();
  });

  it('turns in steps while Alt is held', () => {
    const { turn, callbacks } = turning();

    turn.start(turn.turnable('orc')!, new Point(200, 150));
    turn.turnTo(new Point(240, 190), true); // about 45 degrees
    turn.end();

    const rotation = callbacks.moveToken.mock.calls.at(-1)![3] as number;
    expect(rotation % 15).toBe(0);
  });

  it('turns an object from the way it faced, and settles a turn that came back where it began', () => {
    const { turn, callbacks } = turning();

    turn.start(turn.turnable('chest')!, new Point(400, 150));
    turn.turnTo(new Point(450, 200), false);
    turn.turnTo(new Point(400, 150), false); // back where it was grabbed, too soon to send
    turn.end();

    // The others were shown it turned to 120 degrees: they are told it is back at 30.
    expect(callbacks.moveObject.mock.calls).toEqual([
      ['chest', 400, 200, 120, false, 'm1'],
      ['chest', 400, 200, 30, true, 'm1'],
    ]);
  });

  it('sends nothing for a turn that never turned', () => {
    const { turn, callbacks } = turning();

    turn.start(turn.turnable('chest')!, new Point(400, 150));
    turn.end();

    expect(callbacks.moveObject).not.toHaveBeenCalled();
  });

  it('shows the rotate handle over the selected token or object while the turn key is held', () => {
    const { turn, board } = turning({ selectedId: 'chest' });

    turn.updateHandle();
    expect(turn.handle.visible).toBe(false);

    board.viewer.rotateHeld = true;
    turn.updateHandle();
    expect(turn.handle.visible).toBe(true);
    expect(turn.handle.eventMode).toBe('static');
    expect(turn.handle.position).toMatchObject({ x: 400, y: 200 });
    expect(turn.handle.angle).toBeCloseTo(30);

    board.viewer.tool = 'pen';
    turn.updateHandle();
    expect(turn.handle.visible).toBe(false);
  });

  it('shows no handle on what the viewer may not turn', () => {
    const { turn } = turning({
      selectedId: 'chest',
      rotateHeld: true,
      isGm: false,
      canMoveAnyToken: false,
    });

    turn.updateHandle();

    expect(turn.handle.visible).toBe(false);
  });

  it('forgets a turn given up, sending nothing', () => {
    const { turn, callbacks } = turning();

    turn.start(turn.turnable('orc')!, new Point(200, 150));
    turn.cancel();
    turn.end();

    expect(callbacks.moveToken).not.toHaveBeenCalled();
    expect(turn.turnable('nobody')).toBeNull();
  });
});
