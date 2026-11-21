import { Container, Point } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeBoard, mapObject, press, renderState } from '../../../testing/pixi-board';
import { FogMask } from '../fog-mask';
import { OVERHEAD_FADED_ALPHA } from '../object-alpha';
import type { Viewer } from './board-context';
import { LOCK_BADGE_LABEL, ObjectEvents, ObjectLayer } from './object-layer';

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
    container.emit('pointerout', press(0, 0));
    expect(badge()!.visible).toBe(false);

    board.viewer.selectedId = 'crate';
    objects.setSelected('crate');
    expect(badge()!.visible).toBe(true);
    // Never on an object that is not locked.
    drawn(objects, 'table').emit('pointerover', press(0, 0));
    expect(drawn(objects, 'table').getChildByLabel(LOCK_BADGE_LABEL)).toBeNull();
  });

  it('shows players no lock badge', () => {
    const crate = mapObject({ id: 'crate', locked: true });
    const { objects } = layer({ isGm: false, selectedId: 'crate' });
    objects.sync(renderState({ objects: [crate], isGm: false }), null, null, null);
    expect(drawn(objects, 'crate').getChildByLabel(LOCK_BADGE_LABEL)).toBeNull();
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
      ['chest', 520, 240, 45, false],
      ['chest', 530, 240, 45, true],
    ]);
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
});
