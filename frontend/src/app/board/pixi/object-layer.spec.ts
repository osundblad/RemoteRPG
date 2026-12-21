import { Container, Point } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeBoard, mapObject, press, renderState } from '../../../testing/pixi-board';
import { hexCenter, hexCorners } from '../../core/hexes';
import { FogMask } from '../fog-mask';
import { OVERHEAD_FADED_ALPHA } from '../object-alpha';
import type { Viewer } from './board-context';
import {
  LAMP_MARK_LABEL,
  LOCK_BADGE_LABEL,
  lockBadgeAlpha,
  ObjectEvents,
  ObjectLayer,
  SELECTION_LABEL,
} from './object-layer';
import { hideExpectedErrors, JSDOM_PICTURE_ERRORS } from '../../../testing/expected-errors';

/** An object layer on a board where the screen shows the board at its natural size from its top left corner. */
function layer(viewer: Partial<Viewer> = {}) {
  const made = fakeBoard(viewer);
  const events: ObjectEvents = { pointerDown: vi.fn(), moved: vi.fn(), lost: vi.fn() };
  return { ...made, events, objects: new ObjectLayer(made.board, events) };
}

/** The container the object is drawn in, beneath the tokens. */
function drawn(objects: ObjectLayer, id: string): Container {
  return objects.turnable(id)!.container;
}

const table = mapObject({ id: 'table', x: 210, y: 140, width: 2, height: 1 });
const chest = mapObject({ id: 'chest', x: 420, y: 140, rotation: 45 });
const tree = mapObject({
  id: 'tree',
  x: 700,
  y: 700,
  width: 3,
  height: 3,
  overheadImageId: 'crown',
});

// jsdom loads no pictures: the board logs that it could not, as it should, which is kept out of the output.
hideExpectedErrors(JSDOM_PICTURE_ERRORS);

describe('ObjectLayer', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows each object where it is, turned, stacked in the order given, and lets go of those that are gone', () => {
    const { objects, callbacks } = layer({ selectedId: 'table' });

    objects.sync(renderState({ objects: [table, chest] }), null, null, null);
    expect(drawn(objects, 'chest').position).toMatchObject({ x: 420, y: 140 });
    expect(drawn(objects, 'chest').angle).toBe(45);
    expect(objects.layer.children).toEqual([drawn(objects, 'table'), drawn(objects, 'chest')]);

    objects.sync(renderState({ objects: [chest, table] }), null, null, null);
    expect(objects.layer.children).toEqual([drawn(objects, 'chest'), drawn(objects, 'table')]);

    objects.sync(renderState({ objects: [chest] }), null, null, null);
    expect(objects.has('table')).toBe(false);
    expect(objects.layer.children).toHaveLength(1);
    expect(callbacks.selectObject).toHaveBeenCalledWith(null); // the selected one went
  });

  it('shows the GM what the players cannot see half see-through', () => {
    const { objects } = layer();
    const hidden = mapObject({ id: 'hidden', revealed: false });
    const unexplored = mapObject({ id: 'unexplored', x: 900, y: 900 });
    const fog = { isExploredAt: (x: number) => x < 500 } as unknown as FogMask;

    objects.sync(renderState({ objects: [table, hidden, unexplored] }), fog, null, null);

    expect(drawn(objects, 'table').alpha).toBe(1);
    expect(drawn(objects, 'hidden').alpha).toBe(0.5);
    expect(drawn(objects, 'unexplored').alpha).toBe(0.5);
  });

  it('lets the GM move any object, and players only those the GM lets them move', () => {
    const asPlayer = layer({ isGm: false, canMoveAnyToken: false });
    const movable = mapObject({ id: 'crate', playersCanMove: true });
    asPlayer.objects.sync(
      renderState({ objects: [table, movable], isGm: false }),
      null,
      null,
      null,
    );

    expect(drawn(asPlayer.objects, 'table').eventMode).toBe('none');
    expect(drawn(asPlayer.objects, 'crate').eventMode).toBe('static');
    expect(asPlayer.objects.turnable('table')!.movable).toBe(false);
    expect(asPlayer.objects.turnable('crate')!.movable).toBe(true);

    const asGm = layer();
    asGm.objects.sync(renderState({ objects: [table] }), null, null, null);
    expect(drawn(asGm.objects, 'table').cursor).toBe('grab');
    asGm.board.viewer.tool = 'pen';
    asGm.objects.applyAllInteractivity();
    expect(drawn(asGm.objects, 'table').eventMode).toBe('none');
  });

  it('lets players move no object while the GM has paused their moves, and the GM every one', () => {
    const crate = mapObject({ id: 'crate', playersCanMove: true });
    const asPlayer = layer({ isGm: false, canMoveAnyToken: false, playersFrozen: true });
    asPlayer.objects.sync(renderState({ objects: [crate], isGm: false }), null, null, null);
    expect(drawn(asPlayer.objects, 'crate').eventMode).toBe('none');
    expect(asPlayer.objects.turnable('crate')!.movable).toBe(false);

    asPlayer.board.viewer.playersFrozen = false;
    asPlayer.objects.applyAllInteractivity();
    expect(drawn(asPlayer.objects, 'crate').eventMode).toBe('static');
  });

  it('lets nobody move or turn a locked object, though the GM can still press it', () => {
    const crate = mapObject({ id: 'crate', playersCanMove: true, locked: true });
    const asPlayer = layer({ isGm: false, canMoveAnyToken: false });
    asPlayer.objects.sync(renderState({ objects: [crate], isGm: false }), null, null, null);
    expect(drawn(asPlayer.objects, 'crate').eventMode).toBe('none');
    expect(asPlayer.objects.turnable('crate')!.movable).toBe(false);

    const asGm = layer();
    asGm.objects.sync(renderState({ objects: [crate, table] }), null, null, null);
    expect(drawn(asGm.objects, 'crate').eventMode).toBe('static');
    expect(drawn(asGm.objects, 'crate').cursor).toBe('default');
    expect(asGm.objects.turnable('crate')!.movable).toBe(false);
    expect(asGm.objects.isLocked('crate')).toBe(true);
    expect(asGm.objects.isLocked('table')).toBe(false);
    expect(asGm.objects.isLocked('gone')).toBe(false);

    // Unlocked, it moves again as it did before.
    asGm.objects.sync(renderState({ objects: [{ ...crate, locked: false }] }), null, null, null);
    expect(drawn(asGm.objects, 'crate').cursor).toBe('grab');
    expect(asGm.objects.turnable('crate')!.movable).toBe(true);
  });

  it('shows the GM a lock badge, upright, on a locked object while it is hovered or selected', () => {
    const crate = mapObject({ id: 'crate', width: 2, height: 1, rotation: 30, locked: true });
    // jsdom draws no SVG pictures, so the padlock on the badge is not drawn.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { objects, board } = layer();
    objects.sync(renderState({ objects: [crate, table] }), null, null, null);
    const container = drawn(objects, 'crate');
    const badge = () => container.getChildByLabel(LOCK_BADGE_LABEL);
    expect(badge()?.visible ?? false).toBe(false);

    container.emit('pointerover', press(0, 0));
    expect(badge()!.visible).toBe(true);
    expect(badge()!.position).toMatchObject({ x: 70, y: -35 }); // the top right corner
    expect(badge()!.angle).toBeCloseTo(-30);
    // The same size on screen at any zoom.
    expect(badge()!.scale.x).toBeCloseTo(1 / board.view.scale);
    board.view.applyView(0, 0, 2);
    objects.fitToZoom();
    expect(badge()!.scale.x).toBeCloseTo(0.5);
    expect(badge()!.alpha).toBe(1);
    // Zoomed out until it would be half a square across, it is gone; zoomed back in, it shows again.
    board.view.applyView(0, 0, 0.5);
    objects.fitToZoom();
    expect(badge()!.visible).toBe(false);
    board.view.applyView(0, 0, 1);
    objects.fitToZoom();
    expect(badge()!.visible).toBe(true);
    expect(badge()!.alpha).toBeCloseTo(lockBadgeAlpha(1));
    container.emit('pointerout', press(0, 0));
    expect(badge()!.visible).toBe(false);

    board.viewer.selectedId = 'crate';
    objects.setSelected();
    expect(badge()!.visible).toBe(true);
    // Never on an object that is not locked.
    drawn(objects, 'table').emit('pointerover', press(0, 0));
    expect(drawn(objects, 'table').getChildByLabel(LOCK_BADGE_LABEL)).toBeNull();
  });

  it('fades the lock badge as the view zooms out, gone when it is half a square across', () => {
    // The badge is 20 pixels across on screen, a square 70 board pixels.
    const at = (across: number) => lockBadgeAlpha(20 / (70 * across));
    expect(at(0.1)).toBe(1);
    expect(at(0.25)).toBeCloseTo(1);
    expect(at(0.375)).toBeCloseTo(0.5);
    expect(at(0.5)).toBeCloseTo(0);
    expect(at(0.8)).toBe(0);
    // At the usual zoom, a little faded already.
    expect(lockBadgeAlpha(1)).toBeGreaterThan(0.8);
    expect(lockBadgeAlpha(1)).toBeLessThan(1);
    // The further out, the fainter.
    expect(lockBadgeAlpha(0.7)).toBeLessThan(lockBadgeAlpha(0.8));
  });

  it('shows players no lock badge', () => {
    const crate = mapObject({ id: 'crate', locked: true });
    const { objects } = layer({ isGm: false, selectedId: 'crate' });
    objects.sync(renderState({ objects: [crate], isGm: false }), null, null, null);
    expect(drawn(objects, 'crate').getChildByLabel(LOCK_BADGE_LABEL)).toBeNull();
  });

  it('lands an object snapped on a hex map in the middle of a hex, on a corner or on a side middle', () => {
    const { objects, callbacks } = layer({ gridShape: 'HEX_POINTY' });
    objects.sync(renderState({ objects: [chest] }), null, null, null);
    const container = drawn(objects, 'chest');
    const middle = hexCenter('HEX_POINTY', { q: 4, r: 3 });
    const corner = hexCorners('HEX_POINTY', { q: 4, r: 3 })[0];

    objects.startDrag('chest', container, press(420, 140));
    objects.dragTo(new Point(middle.x + 4, middle.y - 3), true);
    expect(container.position).toMatchObject({ x: Math.round(middle.x), y: Math.round(middle.y) });
    objects.dragTo(new Point(corner.x - 3, corner.y + 2), true);
    objects.endDrag();
    expect(callbacks.moveObject).toHaveBeenLastCalledWith(
      'chest',
      Math.round(corner.x),
      Math.round(corner.y),
      45,
      true,
      'm1',
    );
  });

  it('drags an object from where it was grabbed, sending where it is at most every 40 ms, and where it ends', () => {
    const { objects, callbacks, events } = layer();
    objects.sync(renderState({ objects: [chest] }), null, null, null);
    const container = drawn(objects, 'chest');

    vi.spyOn(performance, 'now').mockReturnValue(1000);
    objects.startDrag('chest', container, press(430, 140));
    objects.dragTo(new Point(530, 240), false);
    expect(container.position).toMatchObject({ x: 520, y: 240 });
    expect(events.moved).toHaveBeenCalled(); // its rotate handle follows
    objects.dragTo(new Point(540, 240), false); // too soon to send
    objects.endDrag();

    expect(callbacks.moveObject.mock.calls).toEqual([
      ['chest', 520, 240, 45, false, 'm1'],
      ['chest', 530, 240, 45, true, 'm1'],
    ]);
  });

  it('settles a drag that came back where it began, as the others were shown it elsewhere', () => {
    const { objects, callbacks } = layer();
    objects.sync(renderState({ objects: [chest] }), null, null, null);

    vi.spyOn(performance, 'now').mockReturnValue(1000);
    objects.startDrag('chest', drawn(objects, 'chest'), press(430, 140));
    objects.dragTo(new Point(530, 240), false);
    objects.dragTo(new Point(430, 140), false); // back, too soon to send

    expect(objects.endDrag()).toBe(false); // not moved: a click
    expect(callbacks.moveObject.mock.calls).toEqual([
      ['chest', 520, 240, 45, false, 'm1'],
      ['chest', 420, 140, 45, true, 'm1'],
    ]);
  });

  describe('several selected', () => {
    const crate = mapObject({ id: 'crate', x: 100, y: 100 });
    const barrel = mapObject({ id: 'barrel', x: 200, y: 140 });
    const statue = mapObject({ id: 'statue', x: 300, y: 100, locked: true });

    function group() {
      const made = layer({
        selectedId: 'crate',
        selectedObjectIds: new Set(['crate', 'barrel', 'statue']),
      });
      made.objects.sync(renderState({ objects: [crate, barrel, statue, chest] }), null, null, null);
      return made;
    }

    it('outlines every selected object', () => {
      const { objects } = group();
      const outlined = (id: string) => drawn(objects, id).getChildByLabel(SELECTION_LABEL)!.visible;
      expect(['crate', 'barrel', 'statue', 'chest'].map(outlined)).toEqual([
        true,
        true,
        true,
        false,
      ]);
    });

    it('drags the others along, keeping their places around the one pressed, but not a locked one', () => {
      const { objects, callbacks } = group();
      vi.spyOn(performance, 'now').mockReturnValue(1000);
      objects.startDrag('crate', drawn(objects, 'crate'), press(100, 100));
      objects.dragTo(new Point(150, 120), false);
      expect(drawn(objects, 'barrel').position).toMatchObject({ x: 250, y: 160 });
      expect(drawn(objects, 'statue').position).toMatchObject({ x: 300, y: 100 });
      expect(objects.endDrag()).toBe(true);

      expect(callbacks.moveObject).not.toHaveBeenCalled();
      expect(callbacks.moveObjects.mock.calls).toEqual([
        [
          [
            { id: 'crate', x: 150, y: 120, rotation: 0 },
            { id: 'barrel', x: 250, y: 160, rotation: 0 },
          ],
          false,
          'm1',
        ],
        [
          [
            { id: 'crate', x: 150, y: 120, rotation: 0 },
            { id: 'barrel', x: 250, y: 160, rotation: 0 },
          ],
          true,
          'm1',
        ],
      ]);
    });

    it('keeps the others where the drag put them while the board is drawn again', () => {
      const { objects } = group();
      objects.startDrag('crate', drawn(objects, 'crate'), press(100, 100));
      objects.dragTo(new Point(150, 120), false);
      objects.sync(renderState({ objects: [crate, barrel, statue] }), null, null, null);
      expect(drawn(objects, 'barrel').position).toMatchObject({ x: 250, y: 160 });
    });

    it('lets go of one of several when it is gone, keeping the others selected', () => {
      const { objects, callbacks } = group();
      objects.sync(renderState({ objects: [crate, statue] }), null, null, null);
      expect(callbacks.toggleObject).toHaveBeenCalledWith('barrel');
      expect(callbacks.selectObject).not.toHaveBeenCalled();
    });

    it('finds the objects a box touches, bottom first', () => {
      const { objects } = group();
      expect(objects.idsTouching({ left: 120, top: 90, right: 290, bottom: 110 })).toEqual([
        'crate',
        'barrel',
        'statue',
      ]);
      expect(objects.idsTouching({ left: 500, top: 500, right: 600, bottom: 600 })).toEqual([]);
    });
  });

  it('sends nothing for an object pressed and let go where it was', () => {
    const { objects, callbacks } = layer();
    objects.sync(renderState({ objects: [chest] }), null, null, null);

    objects.startDrag('chest', drawn(objects, 'chest'), press(420, 140));
    objects.endDrag();

    expect(callbacks.moveObject).not.toHaveBeenCalled();
  });

  it('ends a drag when its object is gone from the board', () => {
    const { objects, events, callbacks } = layer();
    objects.sync(renderState({ objects: [chest] }), null, null, null);
    objects.startDrag('chest', drawn(objects, 'chest'), press(420, 140));

    objects.sync(renderState({ objects: [] }), null, null, null);
    objects.endDrag();

    expect(events.lost).toHaveBeenCalled();
    expect(callbacks.moveObject).not.toHaveBeenCalled();
  });

  it('keeps a picture over the tokens above them, see-through while a token is under it', () => {
    const { objects } = layer();
    objects.sync(renderState({ objects: [table, tree] }), null, null, null);
    expect(objects.overheadLayer.children).toHaveLength(1); // only the tree has a crown
    const crown = objects.overheadLayer.children[0];

    objects.updateOverhead([{ x: 100, y: 100 }]);
    expect(crown.alpha).toBe(1);

    objects.updateOverhead([
      { x: 100, y: 100 },
      { x: 720, y: 690 },
    ]); // a token under the crown
    expect(crown.alpha).toBeCloseTo(OVERHEAD_FADED_ALPHA);

    objects.sync(renderState({ objects: [table] }), null, null, null);
    expect(objects.overheadLayer.children).toHaveLength(0);
  });

  it('turns an object as a whole, from where it faces', () => {
    const { objects } = layer();
    objects.sync(renderState({ objects: [chest] }), null, null, null);

    expect(objects.turnable('chest')).toMatchObject({
      kind: 'object',
      id: 'chest',
      rotation: 45,
      movable: true,
    });
    expect(objects.turnable('chest')!.turned).toBe(drawn(objects, 'chest'));
    expect(objects.turnable(null)).toBeNull();
  });

  it('shows nothing of a light without a picture, but for a lamp for the GM, hollow when it is out', () => {
    const torch = { range: 4, color: '#ffcc88', intensity: 1, shadows: true, lit: true };
    const lamp = mapObject({ id: 'lamp', imageId: null, color: '#ffffff00', light: torch });
    const mark = (objects: ObjectLayer) =>
      drawn(objects, 'lamp').children.find((c) => c.label === LAMP_MARK_LABEL);
    const shown = (objects: ObjectLayer) =>
      drawn(objects, 'lamp').children.filter((c) => c.visible && c.label !== SELECTION_LABEL);

    const gm = layer({ isGm: true });
    gm.objects.sync(renderState({ objects: [lamp] }), null, null, null);
    const lit = mark(gm.objects);
    expect(lit).toBeDefined();
    expect(shown(gm.objects)).toEqual([lit]);
    const out = { ...lamp, light: { ...torch, lit: false } };
    gm.objects.sync(renderState({ objects: [out] }), null, null, null);
    expect(mark(gm.objects)).not.toBe(lit);

    const player = layer({ isGm: false });
    player.objects.sync(renderState({ objects: [lamp], isGm: false }), null, null, null);
    expect(shown(player.objects)).toEqual([]);

    // A plain colored shape that shines is drawn as ever.
    const crystal = mapObject({ id: 'lamp', imageId: null, color: '#00ffff', light: torch });
    player.objects.sync(renderState({ objects: [crystal], isGm: false }), null, null, null);
    expect(shown(player.objects)).toHaveLength(1);
  });
});
