import { Container, Graphics, Text } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { fakeBoard, press, renderState } from '../../../testing/pixi-board';
import { PlacementAreas } from '../placement-areas';
import { AreaEvents, AreaLayer } from './area-layer';

const areas: PlacementAreas = {
  pc: { x: 0, y: 0, width: 560, height: 140 },
  npc: { x: 0, y: 140, width: 280, height: 140 },
  object: { x: 280, y: 140, width: 280, height: 140 },
};

/** An area layer on the board of the tests (20 by 15 squares, at its natural size). */
function layer() {
  const made = fakeBoard({}, renderState({ worldWidth: 1400, worldHeight: 1050 }));
  made.board.view.setBoard(0, 0, 1400, 1050);
  made.board.view.applyView(400, 300, 1);
  const events: AreaEvents = { pointerDown: vi.fn() };
  return { ...made, events, areas: new AreaLayer(made.board, events) };
}

/** The pieces drawn for an area: its body, its label and its four corner handles. */
function piecesOf(areaLayer: AreaLayer, name: string) {
  const container = (areaLayer.layer.children as Container[]).find(
    (c) => (c.children[1] as Text).text === name,
  )!;
  const [body, label, ...handles] = container.children;
  return {
    container,
    body: body as Graphics,
    label: label as Text,
    handles: handles as Graphics[],
  };
}

describe('AreaLayer', () => {
  it('shows the areas only while they are edited', () => {
    const { areas: layerOf } = layer();
    expect(layerOf.layer.visible).toBe(false);
    expect(layerOf.editing).toBe(false);

    layerOf.sync(areas);
    expect(layerOf.layer.visible).toBe(true);
    expect(layerOf.editing).toBe(true);

    layerOf.sync(null);
    expect(layerOf.layer.visible).toBe(false);
  });

  it('draws each area with its name and a handle just inside each corner', () => {
    const { areas: layerOf } = layer();
    layerOf.sync(areas);

    const pcs = piecesOf(layerOf, 'PCs');
    expect(pcs.body.bounds.width).toBeGreaterThanOrEqual(560);
    expect(pcs.handles.map((h) => [h.x, h.y])).toEqual([
      [7, 7],
      [553, 7],
      [7, 133],
      [553, 133],
    ]);
    expect(piecesOf(layerOf, 'NPCs').label.x).toBeGreaterThan(0);
  });

  it('keeps the labels and handles their size on screen at any zoom', () => {
    const { areas: layerOf, board } = layer();
    layerOf.sync(areas);

    board.view.applyView(400, 300, 2);
    layerOf.fitToZoom();

    const pcs = piecesOf(layerOf, 'PCs');
    expect(pcs.handles[0].scale.x).toBe(0.5);
    expect(pcs.label.scale.x).toBe(0.25);
  });

  it('passes a press on an area, or on one of its corners, on to the board', () => {
    const { areas: layerOf, events } = layer();
    layerOf.sync(areas);
    const pcs = piecesOf(layerOf, 'PCs');

    pcs.body.emit('pointerdown', press(100, 50));
    pcs.handles[3].emit('pointerdown', press(553, 133));

    expect(events.pointerDown).toHaveBeenNthCalledWith(1, 'pc', 'move', expect.anything());
    expect(events.pointerDown).toHaveBeenNthCalledWith(2, 'pc', 'se', expect.anything());
  });

  it('moves an area with the pointer, in whole squares, and says where it ended', () => {
    const { areas: layerOf } = layer();
    layerOf.sync(areas);

    layerOf.startDrag('npc', 'move', press(100, 200));
    layerOf.dragTo(press(240, 270)); // two squares right, one down
    layerOf.sync(areas); // the server's areas meanwhile do not move it back

    expect(piecesOf(layerOf, 'NPCs').handles[0].position).toMatchObject({ x: 147, y: 217 });
    expect(layerOf.endDrag()).toEqual({
      kind: 'npc',
      area: { x: 140, y: 210, width: 280, height: 140 },
    });
  });

  it('resizes an area from a corner', () => {
    const { areas: layerOf } = layer();
    layerOf.sync(areas);

    layerOf.startDrag('pc', 'se', press(560, 140));
    layerOf.dragTo(press(700, 210));

    expect(layerOf.endDrag()).toEqual({
      kind: 'pc',
      area: { x: 0, y: 0, width: 700, height: 210 },
    });
  });

  it('says nothing of a drag that ended where it began, or was given up', () => {
    const { areas: layerOf } = layer();
    layerOf.sync(areas);

    layerOf.startDrag('pc', 'move', press(100, 50));
    layerOf.dragTo(press(110, 55)); // less than half a square
    expect(layerOf.endDrag()).toBeNull();

    layerOf.startDrag('pc', 'move', press(100, 50));
    layerOf.dragTo(press(400, 400));
    layerOf.cancel();
    expect(layerOf.endDrag()).toBeNull();
  });
});
