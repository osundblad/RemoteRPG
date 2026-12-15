import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBoard, renderState, token } from '../../../testing/pixi-board';
import { RenderScheduler } from '../render-scheduler';
import type { RenderState } from './board-api';
import { DRAG_SEND_INTERVAL_MS, tokenRadius } from './board-context';
import { MeasureLayer } from './measure-layer';
import { MEASURE_KEEP_ALIVE_MS } from './ruler';
import { MY_TEMPLATE, TemplateLayer } from './template-layer';
import { placedOf, TEMPLATE_KEEP_ALIVE_MS, TemplateTool } from './template-tool';

/** Templates on map m1 of the board of the tests, with an orc in the middle of square (2, 3), for a GM unless told. */
function setup(fields: Partial<RenderState> = {}) {
  const state = renderState({ tokens: [token({ id: 'orc', x: 175, y: 245 })], ...fields });
  const { board, callbacks } = fakeBoard({}, state);
  (board as { state: () => RenderState }).state = () => state;
  (board as { mapId: () => string }).mapId = () => state.mapId;
  const scheduler = { request: vi.fn(), animate: vi.fn() } as unknown as RenderScheduler;
  const measures = new MeasureLayer(
    board.view,
    scheduler,
    () => state.mapId,
    () => null,
    () => undefined,
  );
  const layer = new TemplateLayer(
    board.view,
    scheduler,
    () => state.mapId,
    () => null,
    { showMine: vi.fn(), clear: vi.fn() },
  );
  const tool = new TemplateTool(board, layer, measures);
  const aimRadius = () =>
    (measures as unknown as { aim: { radius: number } | null }).aim?.radius ?? null;
  return { tool, layer, measures, aimRadius, sent: callbacks.template, viewer: board.viewer };
}

describe('TemplateTool', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('places a cone from the middle of a side, as far as the pointer is in whole squares', () => {
    const { tool, layer, sent } = setup();

    tool.start('CONE', { x: 72, y: 103 }, false);
    expect(sent).toHaveBeenLastCalledWith(
      'm1',
      {
        shape: 'CONE',
        originX: 70,
        originY: 105,
        originSize: null,
        originTokenId: null,
        towardX: 72,
        towardY: 103,
        size: 1,
      },
      false,
      false,
    );
    vi.advanceTimersByTime(DRAG_SEND_INTERVAL_MS);
    tool.follow({ x: 360, y: 110 }, false);

    // 4.1 squares away.
    expect(sent.mock.lastCall?.[1]).toMatchObject({ towardX: 360, towardY: 110, size: 4 });
    expect(layer.get(MY_TEMPLATE)).toMatchObject({
      mapId: 'm1',
      template: { shape: 'CONE', origin: { x: 70, y: 105 }, size: 4 },
      ended: false,
      shown: false,
      color: '#ff8800',
      name: '',
    });
    expect(tool.isPlacing()).toBe(true);
  });

  it('starts a circle or cone from the PC or NPC pressed on, a square from a corner whatever is there', () => {
    const { tool, layer } = setup();

    tool.start('CIRCLE', { x: 180, y: 240 }, false);
    expect(layer.get(MY_TEMPLATE)?.template.origin).toEqual({
      x: 175,
      y: 245,
      size: 1,
      tokenId: 'orc',
    });
    tool.follow({ x: 330, y: 245 }, false);
    // Two squares out from the orc's square: to the square under the pointer, (4, 3).
    expect(layer.get(MY_TEMPLATE)?.template.size).toBe(2);

    tool.start('SQUARE', { x: 180, y: 240 }, false);
    expect(layer.get(MY_TEMPLATE)?.template.origin).toEqual({ x: 210, y: 210 });
  });

  it('gives a circle no direction, and a square its far corner the way it was dragged', () => {
    const { tool, layer, sent } = setup();

    tool.start('CIRCLE', { x: 70, y: 70 }, false);
    tool.follow({ x: 200, y: 60 }, false);
    expect(layer.get(MY_TEMPLATE)?.template).toMatchObject({
      toward: { x: 70, y: 70 },
      size: 2,
    });
    vi.advanceTimersByTime(DRAG_SEND_INTERVAL_MS);
    sent.mockClear();
    tool.follow({ x: 205, y: 80 }, false); // the same circle: nothing new
    vi.advanceTimersByTime(DRAG_SEND_INTERVAL_MS);
    expect(sent).not.toHaveBeenCalled();

    tool.start('SQUARE', { x: 70, y: 70 }, false);
    tool.follow({ x: 200, y: 20 }, false);
    expect(layer.get(MY_TEMPLATE)?.template).toMatchObject({
      toward: { x: 210, y: -70 },
      size: 2,
    });
  });

  it('keeps a cone or line to eight directions with Shift, and sizes it freely with Alt', () => {
    const { tool, layer, viewer } = setup();
    viewer.shiftHeld = true;

    tool.start('LINE', { x: 70, y: 105 }, false);
    tool.follow({ x: 350, y: 150 }, false);
    expect(layer.get(MY_TEMPLATE)?.template.toward.y).toBe(105);

    viewer.shiftHeld = false;
    tool.modifiersChanged();
    expect(layer.get(MY_TEMPLATE)?.template.toward).toEqual({ x: 350, y: 150 });

    tool.start('CIRCLE', { x: 70, y: 70 }, false);
    tool.follow({ x: 175, y: 70 }, false);
    expect(layer.get(MY_TEMPLATE)?.template.size).toBe(2);
    tool.modifiersChanged(true);
    expect(layer.get(MY_TEMPLATE)?.template.size).toBe(1.5);
  });

  it('sends the template at most every 40 ms while placing, and again while the pointer holds still', () => {
    const { tool, sent } = setup();
    tool.start('CONE', { x: 70, y: 105 }, false);
    sent.mockClear();

    tool.follow({ x: 210, y: 105 }, false);
    tool.follow({ x: 280, y: 105 }, false);
    expect(sent).not.toHaveBeenCalled();
    vi.advanceTimersByTime(DRAG_SEND_INTERVAL_MS);
    expect(sent).toHaveBeenCalledTimes(1);
    expect(sent.mock.lastCall?.[1]).toMatchObject({ towardX: 280 });

    sent.mockClear();
    vi.advanceTimersByTime(MEASURE_KEEP_ALIVE_MS * 2);
    expect(sent).toHaveBeenCalledTimes(2);
  });

  it('sends how high the PC/NPC it starts from and a line of fire’s target are, when off the ground', () => {
    const { tool, sent } = setup({
      tokens: [
        token({ id: 'orc', x: 175, y: 245, elevation: 2 }),
        token({ id: 'harpy', x: 455, y: 245, elevation: 6 }),
      ],
    });

    tool.start('CIRCLE', { x: 175, y: 245 }, false);
    expect(sent.mock.lastCall?.[1]).toMatchObject({ originTokenId: 'orc', originElevation: 2 });
    expect(sent.mock.lastCall?.[1]).not.toHaveProperty('towardElevation');
    tool.end();

    tool.start('LINE_OF_FIRE', { x: 175, y: 245 }, false);
    vi.advanceTimersByTime(DRAG_SEND_INTERVAL_MS);
    tool.follow({ x: 460, y: 240 }, false);
    // Four squares across and four up: four as each diagonal counts 1.
    expect(sent.mock.lastCall?.[1]).toMatchObject({
      originElevation: 2,
      towardX: 455,
      towardElevation: 6,
      size: 4,
    });
  });

  it('stays once let go of, said again every few seconds, until the next one takes its place', () => {
    const { tool, layer, sent } = setup();
    tool.start('CONE', { x: 70, y: 105 }, false);
    tool.follow({ x: 350, y: 105 }, false);

    tool.end();
    const placed = placedOf(layer.get(MY_TEMPLATE)!.template);
    expect(sent).toHaveBeenLastCalledWith('m1', placed, true, false);
    expect(layer.get(MY_TEMPLATE)?.ended).toBe(true);
    expect(tool.isPlacing()).toBe(false);

    sent.mockClear();
    vi.advanceTimersByTime(TEMPLATE_KEEP_ALIVE_MS * 3);
    expect(sent.mock.calls).toEqual([
      ['m1', placed, true, false],
      ['m1', placed, true, false],
      ['m1', placed, true, false],
    ]);

    sent.mockClear();
    tool.start('CIRCLE', { x: 70, y: 70 }, false);
    // The last goes from the others first, then the new one comes.
    expect(sent.mock.calls[0]).toEqual(['m1', null, true, false]);
    expect(sent.mock.calls[1][1]).toMatchObject({ shape: 'CIRCLE' });
  });

  it('is taken away, also from the others, and is no longer said again', () => {
    const { tool, layer, sent } = setup();
    expect(tool.clear()).toBe(false);
    expect(sent).not.toHaveBeenCalled();
    tool.start('SQUARE', { x: 70, y: 70 }, false);
    tool.end();

    expect(tool.clear()).toBe(true);
    expect(sent).toHaveBeenLastCalledWith('m1', null, true, false);
    expect(layer.get(MY_TEMPLATE)).toBeUndefined();
    sent.mockClear();
    vi.advanceTimersByTime(TEMPLATE_KEEP_ALIVE_MS * 2);
    expect(sent).not.toHaveBeenCalled();
  });

  it("is shown to the players when a GM asks, from then on, and taken away from them too; a player's always", () => {
    const { tool, layer, sent } = setup();
    tool.start('CIRCLE', { x: 70, y: 70 }, false);
    tool.showToPlayers(); // still being placed: not yet
    expect(layer.get(MY_TEMPLATE)?.shown).toBe(false);
    tool.end();

    tool.showToPlayers();
    expect(layer.get(MY_TEMPLATE)?.shown).toBe(true);
    expect(sent.mock.lastCall?.[3]).toBe(true);
    vi.advanceTimersByTime(TEMPLATE_KEEP_ALIVE_MS);
    expect(sent.mock.lastCall?.slice(2)).toEqual([true, true]);
    tool.clear();
    expect(sent).toHaveBeenLastCalledWith('m1', null, true, true);

    const player = setup({ measuresPrivate: false, isGm: false });
    player.tool.start('CIRCLE', { x: 70, y: 70 }, false);
    expect(player.layer.get(MY_TEMPLATE)?.shown).toBe(true);
  });

  it('is forgotten without a word when a game master took it away', () => {
    const { tool, layer, sent } = setup();
    tool.start('CONE', { x: 70, y: 105 }, false);
    sent.mockClear();

    tool.forget();

    expect(layer.get(MY_TEMPLATE)).toBeUndefined();
    vi.advanceTimersByTime(TEMPLATE_KEEP_ALIVE_MS);
    expect(sent).not.toHaveBeenCalled();
  });

  it('places a line of fire from the PC or NPC pressed on to the one aimed at, as long as the ruler measures, Shift or not', () => {
    const archer = token({ id: 'archer', type: 'PC', x: 35, y: 35 });
    const { tool, sent, viewer } = setup({
      tokens: [archer, token({ id: 'orc', x: 175, y: 245 })],
    });

    tool.start('LINE_OF_FIRE', { x: 40, y: 30 }, false);
    vi.advanceTimersByTime(DRAG_SEND_INTERVAL_MS);
    viewer.shiftHeld = true; // keeps cones and lines to eight ways, not a line of fire
    tool.follow({ x: 182, y: 250 }, false);
    tool.end();

    // From square (0, 0) to square (2, 3): 3 squares, each diagonal counting 1.
    expect(sent).toHaveBeenLastCalledWith(
      'm1',
      {
        shape: 'LINE_OF_FIRE',
        originX: 35,
        originY: 35,
        originSize: 1,
        originTokenId: 'archer',
        towardX: 175,
        towardY: 245,
        size: 3,
      },
      true,
      false,
    );
  });

  it('starts and ends a line of fire on the middles of squares where there is no PC or NPC', () => {
    const { tool, layer } = setup();

    tool.start('LINE_OF_FIRE', { x: 300, y: 330 }, false);
    tool.follow({ x: 590, y: 300 }, false);

    expect(layer.get(MY_TEMPLATE)?.template).toEqual({
      shape: 'LINE_OF_FIRE',
      origin: { x: 315, y: 315 },
      toward: { x: 595, y: 315 },
      size: 4,
    });
  });

  it('shows the dot where a template pressed would start, ringing the PC or NPC it would start from', () => {
    const { tool, measures, aimRadius } = setup();

    tool.aim('CONE', { x: 72, y: 103 }, false);
    expect(measures.aimAt()).toEqual({ x: 70, y: 105 });
    expect(aimRadius()).toBe(0);
    tool.modifiersChanged(true);
    expect(measures.aimAt()).toEqual({ x: 72, y: 103 });

    tool.aim('CIRCLE', { x: 180, y: 240 }, false);
    expect(measures.aimAt()).toEqual({ x: 175, y: 245 });
    expect(aimRadius()).toBe(tokenRadius(1));

    tool.start('CIRCLE', { x: 180, y: 240 }, false);
    expect(measures.aimAt()).toBeNull();
    tool.aim('CIRCLE', { x: 10, y: 10 }, false); // placing: no dot
    expect(measures.aimAt()).toBeNull();
    tool.end();
    tool.aim('CIRCLE', { x: 10, y: 10 }, false);
    tool.stopAim();
    expect(measures.aimAt()).toBeNull();
  });
});
