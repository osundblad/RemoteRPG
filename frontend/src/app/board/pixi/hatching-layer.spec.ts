import { Graphics } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Floor, Wall } from '../../core/models';
import { fakeBoard, floor, renderState, wall } from '../../../testing/pixi-board';
import { Hatching, hatchingInCells } from './hatching';
import { HatchCells, HatchingLayer } from './hatching-layer';

/** A room of 4 by 3 squares at (x, y): its floor, and thin walls along its edges. */
function room(
  id: string,
  x: number,
  y: number,
  fields: Partial<Wall> = {},
): { walls: Wall[]; floor: Floor } {
  const [r, b] = [x + 280, y + 210];
  const edges = [
    [x, y, r, y],
    [r, y, r, b],
    [r, b, x, b],
    [x, b, x, y],
  ];
  return {
    walls: edges.map(([x1, y1, x2, y2], k) => wall({ id: `${id}${k}`, x1, y1, x2, y2, ...fields })),
    floor: floor({ id, points: [x, y, r, y, r, b, x, b] }),
  };
}

/** A hatching layer on a board of 40 by 20 squares, its hatch counted and its strokes kept, and a clock to step. */
function layer() {
  const made = fakeBoard();
  made.board.view.setBoard(0, 0, 2800, 1400);
  made.board.view.applyView(1400, 700, 1);
  const drawn: Hatching[] = [];
  const hatch = vi.fn<HatchCells>((walls, floors, cells, colorOf) => {
    const result = hatchingInCells(walls, floors, cells, colorOf);
    drawn.push(...result);
    return result;
  });
  let time = 0;
  const clock = { step: 0 };
  const hatching = new HatchingLayer(made.board, hatch, () => (time += clock.step));
  return { ...made, hatching, hatch, drawn, clock };
}

/** Every stroke drawn so far, of whatever color. */
const strokes = (drawn: Hatching[]) => drawn.flatMap((h) => h.strokes);
/** Whether a stroke's middle lies in the box. */
const middleIn =
  (left: number, top: number, right: number, bottom: number) =>
  ([x1, y1, x2, y2]: number[]) => {
    const [x, y] = [(x1 + x2) / 2, (y1 + y2) / 2];
    return x > left && x < right && y > top && y < bottom;
  };

describe('HatchingLayer', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const cellar = room('cellar', 140, 140);
  const hall = room('hall', 1400, 700, { color: '#aa0000' });
  const map = (fields = {}) =>
    renderState({
      hatching: true,
      walls: [...cellar.walls, ...hall.walls],
      floors: [cellar.floor, hall.floor],
      ...fields,
    });

  it('draws nothing while the map is not hatched, nor on a map without floors', () => {
    const { hatching, hatch } = layer();
    hatching.sync(map({ hatching: false }));
    hatching.sync(map({ floors: [] }));
    vi.runAllTimers();
    expect(hatch).not.toHaveBeenCalled();
    expect(hatching.layer.children).toHaveLength(0);
  });

  it('hatches the rock round the rooms, never on their floors, in the colors of their walls', () => {
    const { hatching, drawn, requestRender } = layer();
    hatching.sync(map());
    expect(hatching.layer.eventMode).toBe('none');
    vi.runAllTimers();

    expect(strokes(drawn).length).toBeGreaterThan(100);
    expect(strokes(drawn).filter(middleIn(150, 150, 410, 340))).toEqual([]);
    expect(drawn.map((h) => h.color)).toEqual(expect.arrayContaining([0xaa0000]));
    const colors = hatching.layer.children.flatMap((g) =>
      (g as Graphics).context.instructions
        .filter((i) => i.action === 'stroke')
        .map((i) => (i.data as { style: { color: number } }).style.color),
    );
    expect(colors).toEqual(expect.arrayContaining([0xaa0000]));
    expect(requestRender).toHaveBeenCalled();
  });

  it('draws a slice of the parts at a time, the browser drawing in between', () => {
    const { hatching, hatch, clock } = layer();
    // Each part takes 5 ms: two fit in a slice of 8.
    clock.step = 5;
    hatching.sync(map());
    const parts = hatching.layer.children.length;
    expect(parts).toBeGreaterThanOrEqual(3);

    vi.advanceTimersToNextTimer();
    expect(hatch).toHaveBeenCalledTimes(2);
    vi.runAllTimers();
    expect(hatch).toHaveBeenCalledTimes(parts);
  });

  it('draws a part again only when the thin walls or floors near it change', () => {
    const { hatching, hatch } = layer();
    const door = wall({ id: 'door', kind: 'DOOR', x1: 150, y1: 140, x2: 200, y2: 140 });
    hatching.sync(map({ walls: [...cellar.walls, ...hall.walls, door] }));
    vi.runAllTimers();
    const parts = hatch.mock.calls.length;
    hatch.mockClear();

    // The same walls and floors in new lists (as the player view hands them), a door opened, a token moved: nothing.
    hatching.sync(
      map({
        walls: [...cellar.walls.map((w) => ({ ...w })), ...hall.walls, { ...door, doorOpen: true }],
        floors: [{ ...cellar.floor }, hall.floor],
        tokens: [],
      }),
    );
    vi.runAllTimers();
    expect(hatch).not.toHaveBeenCalled();

    // One wall of the hall moved: only the parts near the hall.
    const moved = hall.walls.map((w, k) => (k === 0 ? { ...w, y1: w.y1 + 35, y2: w.y2 + 35 } : w));
    hatching.sync(map({ walls: [...cellar.walls, ...moved] }));
    vi.runAllTimers();
    expect(hatch.mock.calls.length).toBeGreaterThan(0);
    expect(hatch.mock.calls.length).toBeLessThan(parts);
    expect(hatch.mock.calls.every(([walls]) => walls.every((w) => w.id.startsWith('hall')))).toBe(
      true,
    );
  });

  it('shows a player nothing of a secret room: what they know of the map has no floor there, so it is rock', () => {
    // The cellar with a secret room east of it, through a secret door in their shared wall.
    const secret = room('secret', 420, 140);
    const shared = { x1: 420, y1: 140, x2: 420, y2: 350 };
    const gmWalls = [
      ...cellar.walls,
      ...secret.walls.filter((w) => w.id !== 'secret3'),
      wall({ id: 'door', kind: 'SECRET_DOOR', ...shared }),
    ];
    const between = middleIn(425, 150, 690, 340);

    const gm = layer();
    gm.hatching.sync(
      renderState({ hatching: true, walls: gmWalls, floors: [cellar.floor, secret.floor] }),
    );
    vi.runAllTimers();
    expect(strokes(gm.drawn).filter(between)).toEqual([]);

    // The player knows the cellar, its walls, and the secret door as a plain wall: the rock beyond it is hatched.
    const player = layer();
    player.hatching.sync(
      renderState({
        hatching: true,
        isGm: false,
        walls: [...cellar.walls, wall({ id: 'door', kind: 'WALL', ...shared })],
        floors: [cellar.floor],
      }),
    );
    vi.runAllTimers();
    expect(strokes(player.drawn).filter(between).length).toBeGreaterThan(10);
  });

  it('lets go of everything at once on another map, or when the hatching is turned off', () => {
    const { hatching, hatch } = layer();
    hatching.sync(map());
    vi.runAllTimers();
    expect(hatching.layer.children.length).toBeGreaterThan(0);

    hatching.sync(map({ hatching: false }));
    expect(hatching.layer.children).toHaveLength(0);

    hatching.sync(map());
    hatching.sync(map({ mapId: 'm2', walls: [...cellar.walls], floors: [cellar.floor] }));
    hatch.mockClear();
    vi.runAllTimers();
    // Only the second map's parts, near the cellar, are drawn: those of the first were let go before any was drawn.
    expect(hatch.mock.calls.every(([walls]) => walls.every((w) => w.id.startsWith('cellar')))).toBe(
      true,
    );

    hatching.sync(null);
    expect(hatching.layer.children).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("draws in the map's hatching color when it has one, every part again when it changes", () => {
    const { hatching, hatch, drawn } = layer();
    hatching.sync(map({ hatchingColor: '#3a2f25' }));
    vi.runAllTimers();
    const parts = hatch.mock.calls.length;
    // Every cluster is told the chosen color, whatever wall it lies along (the hall's is red).
    expect(
      hatch.mock.calls.every(([walls, , , colorOf]) => walls.every((w) => colorOf(w) === 0x3a2f25)),
    ).toBe(true);
    expect(new Set(drawn.map((h) => h.color))).toEqual(new Set([0x3a2f25]));

    hatch.mockClear();
    hatching.sync(map({ hatchingColor: null }));
    vi.runAllTimers();
    expect(hatch).toHaveBeenCalledTimes(parts);
    expect(
      hatch.mock.calls.some(([walls, , , colorOf]) => walls.some((w) => colorOf(w) === 0xaa0000)),
    ).toBe(true);
  });

  it('lets go of the parts no thin wall is near any more', () => {
    const { hatching } = layer();
    hatching.sync(map());
    vi.runAllTimers();
    const both = hatching.layer.children.length;

    hatching.sync(map({ walls: [...cellar.walls] }));
    vi.runAllTimers();

    expect(hatching.layer.children.length).toBeGreaterThan(0);
    expect(hatching.layer.children.length).toBeLessThan(both);
  });

  it('fades away as the squares get small on the screen, as the grid does', () => {
    const { hatching, board } = layer();
    expect(hatching.layer.alpha).toBe(1);
    board.view.applyView(1400, 700, 0.1); // squares of 7 pixels
    hatching.fitToZoom();
    expect(hatching.layer.alpha).toBeCloseTo(1 / 26);
  });

  it('stops its work when destroyed', () => {
    const { hatching, hatch } = layer();
    hatching.sync(map());
    hatching.destroy();
    vi.runAllTimers();
    expect(hatch).not.toHaveBeenCalled();
    expect(hatching.layer.destroyed).toBe(true);
  });
});
