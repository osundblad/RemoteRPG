import { Text } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { fakeBoard, mapObject, renderState, token } from '../../../testing/pixi-board';
import type { MapObject } from '../../core/models';
import type { RenderState } from './board-api';
import {
  STAIRS_FOOT_LABEL,
  STAIRS_OUTLINE_LABEL,
  STAIRS_PLATE_LABEL,
  StairsLayer,
  UNMATCHED_COLOR,
} from './stairs-layer';

const foot = mapObject({ id: 'foot', x: 105, y: 105, stairs: { up: { tag: 'A' } } });
const top = mapObject({ id: 'top', x: 705, y: 105, stairs: { down: { tag: 'A' } } });
const lone = mapObject({ id: 'lone', x: 105, y: 505, stairs: { up: { tag: 'B' } } });
const bare = (object: MapObject): MapObject => ({ ...object, color: '#00000000' });

function layer(state: Partial<RenderState>) {
  const made = fakeBoard({}, renderState(state));
  const stairs = new StairsLayer(made.board);
  stairs.sync();
  const labels = () => stairs.layer.children.map((c) => c.label);
  const texts = () =>
    stairs.layer.children.flatMap((plate) =>
      plate.children.filter((c) => c instanceof Text).map((t) => t as Text),
    );
  return { ...made, stairs, labels, texts };
}

describe('StairsLayer', () => {
  it('lights up the stairs that work while a token is dragged, and only then', () => {
    const { stairs, labels, requestRender } = layer({ objects: [foot, top, lone] });
    expect(labels()).toEqual([]);

    stairs.setDragging(true);
    // an outline and its arrows, for each of the two that work
    expect(labels()).toEqual(Array(4).fill(STAIRS_OUTLINE_LABEL));
    const drawn = requestRender.mock.calls.length;
    stairs.setDragging(true);
    expect(requestRender).toHaveBeenCalledTimes(drawn);

    stairs.setDragging(false);
    expect(labels()).toEqual([]);
  });

  it('lights up those under the pointer, telling the page once, but none under a token', () => {
    const { stairs, labels, callbacks } = layer({
      objects: [foot, top, lone],
      tokens: [token({ id: 'v', x: 705, y: 105 })],
    });

    stairs.hover({ x: 110, y: 110 });
    stairs.hover({ x: 112, y: 110 });
    expect(labels()).toHaveLength(2);
    expect(callbacks.hoverStairs).toHaveBeenCalledExactlyOnceWith('foot');

    stairs.hover({ x: 705, y: 105 });
    expect(callbacks.hoverStairs).toHaveBeenLastCalledWith(null);
    stairs.hover({ x: 105, y: 505 }); // no match: nothing to use
    stairs.hover(null);
    expect(callbacks.hoverStairs).toHaveBeenCalledTimes(2);
    expect(labels()).toEqual([]);
  });

  it('shows every tag with the tool in hand, amber without a match, and the foot clicked', () => {
    const { stairs, labels, texts } = layer({ objects: [foot, top, lone] });

    stairs.setInHand({ foot: { x: 300, y: 300 } });
    expect(texts().map((t) => t.text)).toEqual(['\u2191A', '\u2193A', '\u2191B']);
    expect(texts()[2].style.fill).toBe(UNMATCHED_COLOR);
    expect(labels().at(-1)).toBe(STAIRS_FOOT_LABEL);

    stairs.setInHand(null);
    expect(labels()).toEqual([]);
  });

  it('always marks stairs that show nothing of themselves for the GM, never for a player', () => {
    const objects = [bare(foot), bare(top)];

    expect(layer({ objects }).labels()).toEqual([STAIRS_PLATE_LABEL, STAIRS_PLATE_LABEL]);
    expect(layer({ objects, isGm: false }).labels()).toEqual([]);
  });

  it('keeps the letters as large on the screen at any zoom', () => {
    const { stairs, board, world } = layer({ objects: [bare(foot), bare(top)] });
    world.scale.set(2);

    stairs.sync();

    expect(board.view.scale).toBe(2);
    expect(stairs.layer.children[0].scale.x).toBe(0.5);
  });
});
