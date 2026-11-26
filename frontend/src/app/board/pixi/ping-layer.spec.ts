import { Text } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBoard } from '../../../testing/pixi-board';
import { PING_DURATION_MS } from '../ping-look';
import { RenderScheduler } from '../render-scheduler';
import { PingLayer } from './ping-layer';

/** A ping layer over the board of the tests, at its natural size from the top left corner, showing map m1. */
function layer() {
  const { board } = fakeBoard();
  board.view.setBoard(0, 0, 1400, 1050);
  board.view.applyView(400, 300, 1);
  const scheduler = { request: vi.fn(), animate: vi.fn() };
  let shown: string | null = 'm1';
  const pings = new PingLayer(board.view, scheduler as unknown as RenderScheduler, () => shown);
  return {
    pings,
    scheduler,
    view: board.view,
    showMap: (mapId: string | null) => (shown = mapId),
  };
}

/** The labels of the pings shown, by name. */
function labels(pings: PingLayer): Text[] {
  return pings.layer.children.filter((child): child is Text => child instanceof Text);
}

/** The viewer asks for less motion, or not. */
function reducedMotion(reduced: boolean) {
  vi.stubGlobal('matchMedia', () => ({ matches: reduced }));
}

describe('PingLayer', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    reducedMotion(false);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('shows a ping with the pinger’s name under its point, and takes no presses', () => {
    const { pings } = layer();

    pings.show('m1', 200, 100, '#ff0000', 'Alice');
    pings.draw();

    const [label] = labels(pings);
    expect(label.text).toBe('Alice');
    expect(label.position).toMatchObject({ x: 200, y: 112 });
    expect(label.visible).toBe(true);
    expect(pings.layer.eventMode).toBe('none');
  });

  it('points at a ping outside the view with an arrow at the edge of the window', () => {
    const { pings } = layer();

    pings.show('m1', 1300, 100, '#ff0000', 'Bob');
    pings.draw();

    const [label] = labels(pings);
    expect(label.x).toBeLessThan(800);
    expect(label.x).toBeGreaterThan(700); // near the right edge
    expect(label.anchor.y).toBe(0.5);
  });

  it('points at a ping under a panel with an arrow at the edge of the part in sight', () => {
    const { pings, view } = layer();
    view.setCovered({ left: 0, right: 300 }); // the side panel lies over the canvas from x = 500

    pings.show('m1', 600, 300, '#ff0000', 'Bob');
    pings.draw();

    const [label] = labels(pings);
    expect(label.x).toBeLessThan(500);
    expect(label.x).toBeGreaterThan(400); // near the panel's edge
    expect(label.y).toBeCloseTo(300);
    expect(label.anchor.y).toBe(0.5);
  });

  it('shows the pings of the map shown only, and drops those of other maps when asked', () => {
    const { pings, showMap } = layer();
    pings.show('m1', 100, 100, '#ff0000', 'Alice');
    pings.show('m2', 100, 100, '#00ff00', 'Bob');

    pings.draw();
    expect(labels(pings).map((l) => [l.text, l.visible])).toEqual([
      ['Alice', true],
      ['Bob', false],
    ]);

    showMap('m2');
    pings.dropOtherMaps('m2');
    expect(labels(pings).map((l) => l.text)).toEqual(['Bob']);
    pings.dropAll();
    expect(pings.layer.children).toHaveLength(0);
  });

  it('keeps at most twelve pings, dropping the oldest', () => {
    const { pings } = layer();

    for (let i = 1; i <= 14; i++) {
      pings.show('m1', 100, 100, '#ff0000', `P${i}`);
    }

    expect(labels(pings).map((l) => l.text)).toEqual(
      Array.from({ length: 12 }, (_, i) => `P${i + 3}`),
    );
  });

  it('animates a moving ping frame after frame, until its time is up', () => {
    const { pings, scheduler } = layer();
    vi.spyOn(performance, 'now').mockReturnValue(1000);

    pings.show('m1', 100, 100, '#ff0000', 'Alice');
    const step = scheduler.animate.mock.calls[0][0] as () => boolean;
    expect(step()).toBe(true);

    vi.spyOn(performance, 'now').mockReturnValue(1000 + PING_DURATION_MS);
    expect(step()).toBe(false);
    expect(pings.layer.children).toHaveLength(0);
  });

  it('shows a still ping for a viewer who asked for less motion, taken away when its time is up', () => {
    reducedMotion(true);
    const { pings, scheduler } = layer();

    pings.show('m1', 100, 100, '#ff0000', 'Alice');
    expect(scheduler.animate).not.toHaveBeenCalled();
    expect(scheduler.request).toHaveBeenCalled();

    vi.advanceTimersByTime(PING_DURATION_MS);
    expect(pings.layer.children).toHaveLength(0);
  });

  it('stops the timers of still pings as the board is destroyed', () => {
    reducedMotion(true);
    const { pings } = layer();
    pings.show('m1', 100, 100, '#ff0000', 'Alice');

    pings.destroy();
    vi.advanceTimersByTime(PING_DURATION_MS);

    expect(labels(pings)).toHaveLength(1); // left to the board's destruction
  });
});
