import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBoard, renderState, token } from '../../../testing/pixi-board';
import { hexAt, hexCentre } from '../../core/hexes';
import { RenderScheduler } from '../render-scheduler';
import type { RenderState } from './board-api';
import { DRAG_SEND_INTERVAL_MS } from './board-context';
import { ENDED_MEASURE_MS, MeasureLayer, MY_MEASURE } from './measure-layer';
import { MEASURE_KEEP_ALIVE_MS, Ruler } from './ruler';

/** A ruler on map m1 of the board of the tests, with an orc standing at (140, 210), for a GM unless told otherwise. */
function setup(fields: Partial<RenderState> = {}) {
  let state = renderState({ tokens: [token({ id: 'orc', x: 140, y: 210 })], ...fields });
  const { board, callbacks } = fakeBoard({}, state);
  (board as { state: () => RenderState }).state = () => state;
  (board as { mapId: () => string }).mapId = () => state.mapId;
  const scheduler = { request: vi.fn(), animate: vi.fn() };
  const layer = new MeasureLayer(
    board.view,
    scheduler as unknown as RenderScheduler,
    () => state.mapId,
    () => null,
    () => undefined,
  );
  const measuring = new Ruler(board, layer);
  return {
    board,
    ruler: measuring,
    layer,
    sent: callbacks.measure,
    showMap: (mapId: string) => (state = { ...state, mapId }),
  };
}

describe('Ruler', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('measures from the middle of the square pressed to the middle of the one under the pointer', () => {
    const { ruler, layer, sent } = setup();

    ruler.start({ x: 10, y: 20 }, false);
    expect(sent).toHaveBeenLastCalledWith(
      'm1',
      { fromX: 35, fromY: 35, toX: 35, toY: 35 },
      false,
      false,
    );
    vi.advanceTimersByTime(DRAG_SEND_INTERVAL_MS);
    ruler.follow({ x: 500, y: 30 }, false);

    expect(sent).toHaveBeenLastCalledWith(
      'm1',
      { fromX: 35, fromY: 35, toX: 525, toY: 35 },
      false,
      false,
    );
    expect(layer.get(MY_MEASURE)).toMatchObject({
      mapId: 'm1',
      line: { fromX: 35, fromY: 35, toX: 525, toY: 35 },
      ended: false,
      shown: false,
      color: '#ff8800',
      name: '',
    });
    expect(ruler.measuring()).toBe(true);
    expect(ruler.starts()).toBe(1);
  });

  it('on a hex map measures from the middle of the hex pressed to the middle of the one under the pointer', () => {
    const { board, ruler, sent } = setup();
    board.viewer.gridShape = 'HEX_FLAT';
    const from = hexCentre('HEX_FLAT', hexAt('HEX_FLAT', 10, 20));
    const to = hexCentre('HEX_FLAT', hexAt('HEX_FLAT', 500, 30));

    ruler.start({ x: 10, y: 20 }, false);
    vi.advanceTimersByTime(DRAG_SEND_INTERVAL_MS);
    ruler.follow({ x: 500, y: 30 }, false);

    expect(sent).toHaveBeenLastCalledWith(
      'm1',
      { fromX: from.x, fromY: from.y, toX: to.x, toY: to.y },
      false,
      false,
    );
  });

  it('sends how high its ends are, from a PC/NPC off the ground, the ground elsewhere', () => {
    // A harpy 4 squares up at (385, 35), over a goblin on the ground in the same square; an ogre 2 squares tall.
    const { ruler, sent, layer } = setup({
      tokens: [
        token({ id: 'goblin', x: 385, y: 35 }),
        token({ id: 'harpy', x: 385, y: 35, elevation: 4 }),
        token({ id: 'ogre', x: 105, y: 105, size: 2, elevation: 0 }),
      ],
    });

    ruler.start({ x: 10, y: 20 }, false);
    ruler.follow({ x: 390, y: 30 }, false);
    expect(layer.get(MY_MEASURE)?.line).toEqual({
      fromX: 35,
      fromY: 35,
      toX: 385,
      toY: 35,
      fromElevation: 0,
      toElevation: 4,
    });

    // From the ogre's head (its second square up) to the harpy.
    ruler.end();
    ruler.start({ x: 105, y: 105 }, false);
    vi.advanceTimersByTime(DRAG_SEND_INTERVAL_MS);
    ruler.follow({ x: 390, y: 30 }, false);
    expect(sent).toHaveBeenLastCalledWith(
      'm1',
      expect.objectContaining({ fromElevation: 1, toElevation: 4 }),
      false,
      false,
    );
  });

  it("goes to a token's square, the one nearest the other end for a token on a corner, and anywhere with Alt", () => {
    // The orc stands on a corner (Half grid), between four squares.
    const { ruler, layer } = setup();

    ruler.start({ x: 150, y: 200 }, false);
    ruler.follow({ x: 333, y: 444 }, true);
    expect(layer.get(MY_MEASURE)?.line).toEqual({ fromX: 175, fromY: 245, toX: 333, toY: 444 });

    ruler.follow({ x: 20, y: 30 }, true);
    expect(layer.get(MY_MEASURE)?.line).toEqual({ fromX: 105, fromY: 175, toX: 20, toY: 30 });

    ruler.altChanged(false);
    expect(layer.get(MY_MEASURE)?.line).toEqual({ fromX: 105, fromY: 175, toX: 35, toY: 35 });
  });

  it('shows a dot where a measure pressed would start, until one starts, following Alt', () => {
    const { ruler, layer } = setup();

    ruler.aim({ x: 10, y: 20 }, false);
    expect(layer.aimAt()).toEqual({ x: 35, y: 35 });
    ruler.altChanged(true);
    expect(layer.aimAt()).toEqual({ x: 10, y: 20 });
    ruler.aim({ x: 150, y: 200 }, false); // on the orc
    expect(layer.aimAt()).toEqual({ x: 175, y: 245 });

    ruler.start({ x: 150, y: 200 }, false);
    expect(layer.aimAt()).toBeNull();
    ruler.aim({ x: 400, y: 400 }, false); // measuring: no dot
    expect(layer.aimAt()).toBeNull();
    ruler.end();

    ruler.aim({ x: 10, y: 20 }, false);
    ruler.stopAim();
    expect(layer.aimAt()).toBeNull();
    ruler.altChanged(true); // nothing to follow
    expect(layer.aimAt()).toBeNull();
  });

  it('rings a token of more than a square before a press, and measures from its square nearest the other end', () => {
    // A 2 by 2 ogre on the corner (140, 140): its squares' middles are 105 and 175 each way.
    const { ruler, layer } = setup({ tokens: [token({ id: 'ogre', x: 140, y: 140, size: 2 })] });
    const aimRadius = () => (layer as unknown as { aim: { radius: number } | null }).aim?.radius;

    ruler.aim({ x: 190, y: 120 }, false);
    expect(layer.aimAt()).toEqual({ x: 140, y: 140 });
    expect(aimRadius()).toBe(56);
    ruler.aim({ x: 10, y: 20 }, false);
    expect(aimRadius()).toBe(0);

    ruler.start({ x: 190, y: 120 }, false);
    ruler.follow({ x: 500, y: 150 }, false);
    expect(layer.get(MY_MEASURE)?.line).toEqual({ fromX: 175, fromY: 175, toX: 525, toY: 175 });
    ruler.follow({ x: 20, y: 400 }, false);
    expect(layer.get(MY_MEASURE)?.line).toEqual({ fromX: 105, fromY: 175, toX: 35, toY: 385 });
  });

  it('sends the end at most every 40 ms, and the latest one when the pointer stops', () => {
    const { ruler, sent } = setup();
    ruler.start({ x: 35, y: 35 }, false);
    sent.mockClear();

    ruler.follow({ x: 105, y: 35 }, false);
    ruler.follow({ x: 175, y: 35 }, false);
    ruler.follow({ x: 175, y: 40 }, false); // the same square: nothing new
    expect(sent).not.toHaveBeenCalled();

    vi.advanceTimersByTime(DRAG_SEND_INTERVAL_MS);
    expect(sent).toHaveBeenCalledTimes(1);
    expect(sent.mock.calls[0][1]).toMatchObject({ toX: 175 });
  });

  it('sends the measure again while the pointer holds still, so the others keep it', () => {
    const { ruler, sent } = setup();
    ruler.start({ x: 35, y: 35 }, false);
    sent.mockClear();

    vi.advanceTimersByTime(MEASURE_KEEP_ALIVE_MS * 3);
    expect(sent).toHaveBeenCalledTimes(3);

    ruler.end();
    sent.mockClear();
    vi.advanceTimersByTime(MEASURE_KEEP_ALIVE_MS * 3);
    expect(sent).not.toHaveBeenCalled();
  });

  it('ends where it got to when let go of, and stays a while', () => {
    const { ruler, layer, sent } = setup();
    ruler.start({ x: 35, y: 35 }, false);
    ruler.follow({ x: 245, y: 35 }, false);

    ruler.end();

    expect(sent).toHaveBeenLastCalledWith(
      'm1',
      { fromX: 35, fromY: 35, toX: 245, toY: 35 },
      true,
      false,
    );
    expect(layer.get(MY_MEASURE)).toMatchObject({ ended: true, shown: false });
    expect(ruler.measuring()).toBe(false);
    // The start, and the end in place of the step waiting to go out, which came too soon after it.
    expect(sent).toHaveBeenCalledTimes(2);
    ruler.end(); // nothing under way: nothing more
    expect(sent).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(ENDED_MEASURE_MS);
    expect(layer.get(MY_MEASURE)).toBeUndefined();
  });

  it("is shown to everybody when it is a player's", () => {
    const { ruler, layer } = setup({ measuresPrivate: false, isGm: false });
    ruler.start({ x: 35, y: 35 }, false);
    expect(layer.get(MY_MEASURE)?.shown).toBe(true);
  });

  it('is taken away, also from the others, for the map it is on', () => {
    const { ruler, layer, sent } = setup();
    expect(ruler.clear()).toBe(false);
    expect(sent).not.toHaveBeenCalled();

    ruler.start({ x: 35, y: 35 }, false);
    expect(ruler.clear()).toBe(true);

    expect(sent).toHaveBeenLastCalledWith('m1', null, true, false);
    expect(layer.get(MY_MEASURE)).toBeUndefined();
    expect(ruler.measuring()).toBe(false);
  });

  it('goes with a press of another tool once let go of, not while under way', () => {
    const { ruler, layer } = setup();
    ruler.dropEnded(); // none: nothing to do
    ruler.start({ x: 35, y: 35 }, false);
    ruler.dropEnded();
    expect(layer.get(MY_MEASURE)).toBeDefined();

    ruler.end();
    ruler.dropEnded();
    expect(layer.get(MY_MEASURE)).toBeUndefined();
  });

  it('is shown to the players by its GM once let go of, once, and taken away from them too then', () => {
    const { ruler, layer, sent } = setup();
    ruler.showToPlayers(); // none
    ruler.start({ x: 35, y: 35 }, false);
    ruler.follow({ x: 105, y: 35 }, false);
    ruler.showToPlayers(); // under way: not yet
    expect(layer.get(MY_MEASURE)?.shown).toBe(false);
    ruler.end();
    sent.mockClear();

    ruler.showToPlayers();
    ruler.showToPlayers();

    expect(sent).toHaveBeenCalledTimes(1);
    expect(sent).toHaveBeenCalledWith(
      'm1',
      { fromX: 35, fromY: 35, toX: 105, toY: 35 },
      true,
      true,
    );
    expect(layer.get(MY_MEASURE)?.shown).toBe(true);
    ruler.clear();
    expect(sent).toHaveBeenLastCalledWith('m1', null, true, true);
  });

  it('takes one left on another map away from there when a new one starts', () => {
    const { ruler, sent, showMap } = setup();
    ruler.start({ x: 35, y: 35 }, false);
    ruler.end();
    showMap('m2');

    ruler.start({ x: 35, y: 35 }, false);

    expect(sent.mock.calls.slice(-2)).toEqual([
      ['m1', null, true, false],
      ['m2', { fromX: 35, fromY: 35, toX: 35, toY: 35 }, false, false],
    ]);
    expect(ruler.starts()).toBe(2);
  });

  it('measures nothing without a map, and forgets its measure without a word', () => {
    const { ruler, layer, sent, showMap } = setup();
    ruler.start({ x: 35, y: 35 }, false);
    sent.mockClear();

    ruler.forget();
    expect(layer.get(MY_MEASURE)).toBeUndefined();
    vi.advanceTimersByTime(MEASURE_KEEP_ALIVE_MS);
    expect(sent).not.toHaveBeenCalled();

    showMap(null as unknown as string);
    ruler.start({ x: 35, y: 35 }, false);
    ruler.follow({ x: 105, y: 35 }, false);
    ruler.altChanged(true);
    expect(sent).not.toHaveBeenCalled();
    expect(ruler.starts()).toBe(1);
  });
});
