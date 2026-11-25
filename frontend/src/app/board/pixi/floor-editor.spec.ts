import { FederatedPointerEvent, Point } from 'pixi.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBoard, floor, renderState } from '../../../testing/pixi-board';
import { Floor } from '../../core/models';
import type { Viewer } from './board-context';
import { FloorEditor } from './floor-editor';
import { FloorLayer } from './floor-layer';

describe('FloorEditor', () => {
  const planks = floor({ id: 'f1', points: [0, 0, 140, 0, 140, 140, 0, 140] });
  const grass = floor({ id: 'f2', points: [280, 0, 420, 0, 420, 140] });

  function setup(floors: Floor[] = [planks, grass], viewer: Partial<Viewer> = {}) {
    const made = fakeBoard({ tool: 'floor-edit', ...viewer }, renderState({ floors }));
    made.board.view.setBoard(0, 0, 1400, 1050);
    made.board.view.applyView(400, 300, 1);
    const layer = { preview: vi.fn() };
    const editor = new FloorEditor(made.board, layer as unknown as FloorLayer);
    const at = (x: number, y: number, keys: Partial<FederatedPointerEvent> = {}) =>
      ({
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        shiftKey: false,
        ...keys,
        global: new Point(x, y),
      }) as unknown as FederatedPointerEvent;
    const drag = (from: [number, number], to: [number, number], keys = {}) => {
      editor.press(at(...from));
      editor.dragTo(at(...to, keys));
      editor.endDrag();
    };
    return { ...made, layer, editor, at, drag };
  }

  let t: ReturnType<typeof setup>;
  beforeEach(() => {
    t = setup();
    t.editor.setSelected('f1');
  });

  it('selects the floor pressed, or none beside them', () => {
    expect(t.editor.press(t.at(400, 50))).toBe(true);
    expect(t.callbacks.selectFloor).toHaveBeenLastCalledWith('f2');
    t.editor.endDrag();
    expect(t.editor.press(t.at(700, 700))).toBe(false);
    expect(t.callbacks.selectFloor).toHaveBeenLastCalledWith(null);
    expect(t.callbacks.changeFloor).not.toHaveBeenCalled(); // pressed, not dragged
  });

  it('moves a corner, shown on the way, onto the grid unless Alt is held', () => {
    t.drag([138, 141], [212, 211]);
    expect(t.layer.preview.mock.calls[0]).toEqual(['f1', [0, 0, 140, 0, 210, 210, 0, 140]]);
    expect(t.layer.preview).toHaveBeenLastCalledWith('f1', null);
    expect(t.callbacks.changeFloor).toHaveBeenLastCalledWith(
      'f1',
      [0, 0, 140, 0, 210, 210, 0, 140],
    );
    t.drag([140, 140], [212, 211], { altKey: true });
    expect(t.callbacks.changeFloor).toHaveBeenLastCalledWith(
      'f1',
      [0, 0, 140, 0, 212, 211, 0, 140],
    );
  });

  it('makes a corner of the middle of a side', () => {
    t.drag([70, 140], [70, 210]);
    expect(t.callbacks.changeFloor).toHaveBeenLastCalledWith(
      'f1',
      [0, 0, 140, 0, 140, 140, 70, 210, 0, 140],
    );
  });

  it('moves the whole floor by half squares, or freely with Alt', () => {
    t.drag([60, 60], [101, 130]);
    expect(t.callbacks.changeFloor).toHaveBeenLastCalledWith(
      'f1',
      [35, 70, 175, 70, 175, 210, 35, 210],
    );
    t.drag([60, 60], [101, 130], { altKey: true });
    expect(t.callbacks.changeFloor).toHaveBeenLastCalledWith(
      'f1',
      [41, 70, 181, 70, 181, 210, 41, 210],
    );
  });

  it('loses a corner put on the line between its neighbours', () => {
    t.drag([140, 140], [70, 70]);
    expect(t.callbacks.changeFloor).toHaveBeenLastCalledWith('f1', [0, 0, 140, 0, 0, 140]);
  });

  it('refuses sides that cross, and puts the floor back', () => {
    t = setup([floor({ id: 'f1', points: [140, 140, 280, 140, 280, 280, 140, 280] })]);
    t.editor.setSelected('f1');
    t.drag([280, 280], [70, 210]);
    expect(t.callbacks.changeFloor).not.toHaveBeenCalled();
    expect(t.callbacks.floorRefused).toHaveBeenCalledOnce();
    expect(t.layer.preview).toHaveBeenLastCalledWith('f1', null);
  });

  it('takes away the corner pressed last, but not one a floor needs', () => {
    expect(t.editor.deleteCorner()).toBe(false);
    t.editor.press(t.at(140, 140));
    expect(t.editor.deleteCorner()).toBe(false); // while it is held
    t.editor.endDrag();
    expect(t.editor.deleteCorner()).toBe(true);
    expect(t.callbacks.changeFloor).toHaveBeenLastCalledWith('f1', [0, 0, 140, 0, 0, 140]);
    expect(t.editor.deleteCorner()).toBe(false); // once

    t.editor.setSelected('f2');
    t.editor.press(t.at(420, 140));
    t.editor.endDrag();
    expect(t.editor.deleteCorner()).toBe(true);
    expect(t.callbacks.floorRefused).toHaveBeenCalledOnce();
    expect(t.callbacks.changeFloor).toHaveBeenCalledOnce();
  });

  it('marks no corner of another floor, or once the floor has fewer', () => {
    t.editor.press(t.at(140, 140));
    t.editor.endDrag();
    t.editor.setSelected('f2');
    expect(t.editor.deleteCorner()).toBe(false);
  });

  it('shows its handles only for the GM with the edit tool in hand, and a floor that is there', () => {
    expect(t.editor.layer.bounds.width).toBeGreaterThan(140);
    t.board.viewer.tool = 'select';
    t.editor.draw();
    expect(t.editor.layer.bounds.width).toBe(0);
    t.board.viewer.tool = 'floor-edit';
    t.editor.setSelected('gone');
    expect(t.editor.layer.bounds.width).toBe(0);
    const player = setup([planks], { isGm: false });
    player.editor.setSelected('f1');
    expect(player.editor.layer.bounds.width).toBe(0);
  });

  it('shows by the cursor what a press would take hold of', () => {
    expect(t.editor.cursorAt({ x: 140, y: 140 })).toBe('grab');
    expect(t.editor.cursorAt({ x: 60, y: 60 })).toBe('move');
    expect(t.editor.cursorAt({ x: 700, y: 700 })).toBeNull();
  });

  it('puts a floor back when a drag is dropped, and follows nothing then', () => {
    t.editor.press(t.at(140, 140));
    t.editor.dragTo(t.at(300, 300));
    t.editor.cancel();
    expect(t.layer.preview).toHaveBeenLastCalledWith('f1', null);
    t.editor.dragTo(t.at(350, 350));
    t.editor.endDrag();
    expect(t.callbacks.changeFloor).not.toHaveBeenCalled();
  });

  it('gives a floor of 200 corners no more', () => {
    const points = Array.from({ length: 200 }, (_, i) => [
      700 + Math.cos((i * Math.PI) / 100) * 5000,
      500 + Math.sin((i * Math.PI) / 100) * 5000,
    ]).flat();
    const round = setup([floor({ id: 'r', points })]);
    round.editor.setSelected('r');
    const middle = { x: (points[0] + points[2]) / 2, y: (points[1] + points[3]) / 2 };
    expect(round.editor.cursorAt(middle)).not.toBe('grab');
  });
});
