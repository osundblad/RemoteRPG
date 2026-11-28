import { FederatedPointerEvent, Graphics, Point } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { fakeBoard, floor, renderState, wall } from '../../../testing/pixi-board';
import type { Tool } from './tools';
import { FloorTool } from './floor-tool';

describe('FloorTool', () => {
  let now = 0;

  /** The tool on a board shown at its natural size. */
  function setup(tool: Tool = 'floor', state = renderState()) {
    const made = fakeBoard({ tool }, state);
    made.board.view.setBoard(0, 0, 1400, 1050);
    made.board.view.applyView(400, 300, 1);
    const preview = new Graphics();
    const floors = new FloorTool(made.board, preview);
    const at = (x: number, y: number, keys: Partial<FederatedPointerEvent> = {}, wait = 1000) =>
      ({
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        shiftKey: false,
        timeStamp: (now += wait),
        ...keys,
        global: new Point(x, y),
      }) as unknown as FederatedPointerEvent;
    const { addFloor, floorRefused } = made.callbacks;
    return { ...made, floors, preview, at, addFloor, floorRefused };
  }

  it('lays a floor where its outline meets itself, on the half-square grid', () => {
    const { floors, at, addFloor, preview } = setup();
    for (const [x, y] of [
      [2, 3],
      [71, 1],
      [69, 72],
      [1, 69],
    ]) {
      floors.click(at(x, y));
    }
    expect(floors.drawing).toBe(true);
    expect(addFloor).not.toHaveBeenCalled();
    floors.follow(at(10, 5));
    expect(preview.bounds.width).toBeGreaterThan(70);
    floors.click(at(0, 0));
    expect(addFloor.mock.calls).toEqual([[[0, 0, 70, 0, 70, 70, 0, 70]]]);
    expect(floors.drawing).toBe(false);
    expect(preview.bounds.width).toBe(0);
  });

  it('closes with a double click, but not with two slow clicks on the spot', () => {
    const { floors, at, addFloor } = setup();
    floors.click(at(0, 0));
    floors.click(at(70, 0));
    floors.click(at(70, 70));
    floors.click(at(70, 70, {}, 2000));
    expect(addFloor).not.toHaveBeenCalled();
    floors.click(at(71, 70, {}, 100));
    expect(addFloor).toHaveBeenCalledExactlyOnceWith([0, 0, 70, 0, 70, 70]);
  });

  it('closes on request, takes back corners, and is dropped', () => {
    const { floors, at, addFloor } = setup();
    expect(floors.finish()).toBe(false);
    expect(floors.undoCorner()).toBe(false);
    for (const [x, y] of [
      [0, 0],
      [70, 0],
      [70, 70],
      [700, 700],
    ]) {
      floors.click(at(x, y));
    }
    expect(floors.undoCorner()).toBe(true);
    expect(floors.finish()).toBe(true);
    expect(addFloor).toHaveBeenCalledExactlyOnceWith([0, 0, 70, 0, 70, 70]);

    floors.click(at(0, 0));
    floors.click(at(70, 0));
    expect(floors.finish()).toBe(false);
    expect(floors.cancel()).toBe(true);
    expect(floors.cancel()).toBe(false);
  });

  it('places freely with Alt, and on the corner of a floor or the end of a wall with Ctrl', () => {
    const state = renderState({
      walls: [wall({ id: 'w', x1: 303, y1: 7, x2: 500, y2: 7 })],
      floors: [floor({ id: 'f', points: [211, 99, 400, 99, 400, 300] })],
    });
    const { floors, at, addFloor } = setup('floor', state);
    floors.click(at(11, 13, { altKey: true }));
    floors.click(at(306, 9, { ctrlKey: true }));
    floors.click(at(215, 95, { metaKey: true }));
    floors.finish();
    expect(addFloor).toHaveBeenCalledExactlyOnceWith([11, 13, 303, 7, 211, 99]);
  });

  it('lays a rectangle by a click on one corner and one on the other, showing it in between', () => {
    const { floors, at, addFloor, preview } = setup('floor-rect');
    floors.clickRectangle(at(140, 140));
    expect(floors.drawing).toBe(true);
    expect(addFloor).not.toHaveBeenCalled();
    floors.follow(at(1, 2));
    expect(preview.bounds.width).toBeGreaterThanOrEqual(140);
    floors.clickRectangle(at(1, 2));
    expect(addFloor).toHaveBeenCalledExactlyOnceWith([140, 140, 0, 140, 0, 0, 140, 0]);
    expect(floors.drawing).toBe(false);
    expect(preview.bounds.width).toBe(0);
  });

  it('keeps the first corner when the second click makes no rectangle, and drops it on cancel', () => {
    const { floors, at, addFloor } = setup('floor-rect');
    floors.clickRectangle(at(140, 140));
    // On the same spot, and in line with it: no rectangle, the first corner kept.
    floors.clickRectangle(at(140, 140));
    floors.clickRectangle(at(280, 140));
    expect(addFloor).not.toHaveBeenCalled();
    expect(floors.drawing).toBe(true);
    floors.clickRectangle(at(280, 280));
    expect(addFloor).toHaveBeenCalledExactlyOnceWith([140, 140, 280, 140, 280, 280, 140, 280]);

    floors.clickRectangle(at(0, 0));
    expect(floors.cancel()).toBe(true);
    floors.clickRectangle(at(140, 140));
    expect(addFloor).toHaveBeenCalledTimes(1);
  });

  it('fills the room clicked, or says it is not closed', () => {
    const corners = [
      [0, 0],
      [350, 0],
      [350, 210],
      [0, 210],
    ];
    const walls = corners.map(([x1, y1], i) => {
      const [x2, y2] = corners[(i + 1) % 4];
      return wall({ id: `${i}`, x1, y1, x2, y2 });
    });
    const { floors, at, addFloor, floorRefused } = setup('floor-fill', renderState({ walls }));
    floors.fillRoom(at(100, 100));
    expect(addFloor).toHaveBeenCalledOnce();
    expect(addFloor.mock.calls[0][0]).toHaveLength(8);
    floors.fillRoom(at(600, 100));
    expect(floorRefused).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('not closed'));
    setup('floor-fill', null as never).floors.fillRoom(at(1, 1)); // no map shown: nothing
  });
});
