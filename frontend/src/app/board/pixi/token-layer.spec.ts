import { Point } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeBoard, press, renderState, token } from '../../../testing/pixi-board';
import { Token } from '../../core/models';
import { FogMask } from '../fog-mask';
import type { Viewer } from './board-context';
import { TokenEvents, TokenLayer } from './token-layer';

/** A token layer on a board where the screen shows the board at its natural size from its top left corner. */
function layer(viewer: Partial<Viewer> = {}) {
  const made = fakeBoard(viewer);
  const events: TokenEvents = { pointerDown: vi.fn(), pointerOver: vi.fn(), lost: vi.fn() };
  return { ...made, events, tokens: new TokenLayer(made.board, events) };
}

/** Pretends the clock is at {@code ms}, for the pause between the positions a drag sends. */
function clockAt(ms: number) {
  vi.spyOn(performance, 'now').mockReturnValue(ms);
}

const orc = token({ id: 'orc', label: 'Orc', x: 140, y: 210 });
const alice = token({
  id: 'alice',
  type: 'PC',
  label: 'Alice',
  ownerParticipantId: 'p1',
  x: 70,
  y: 70,
});

describe('TokenLayer', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows each token where it is, with its name, and lets go of the ones that are gone', () => {
    const { tokens, callbacks } = layer({ selectedId: 'orc' });

    tokens.sync(renderState({ tokens: [orc, alice] }), null, null);
    expect([...tokens.views.keys()]).toEqual(['orc', 'alice']);
    expect(tokens.views.get('orc')!.container.position).toMatchObject({ x: 140, y: 210 });
    expect(tokens.views.get('alice')!.name.text).toBe('Alice');
    expect(tokens.layer.children).toHaveLength(2);

    tokens.sync(renderState({ tokens: [alice] }), null, null);
    expect([...tokens.views.keys()]).toEqual(['alice']);
    expect(tokens.layer.children).toHaveLength(1);
    expect(callbacks.selectToken).toHaveBeenCalledWith(null); // the selected one went
  });

  it('draws a token anew when it looks different, and only moves it when it just moved', () => {
    const { tokens } = layer();
    tokens.sync(renderState({ tokens: [orc] }), null, null);
    const drawn = tokens.views.get('orc')!.container;

    tokens.sync(renderState({ tokens: [{ ...orc, x: 280 }] }), null, null);
    expect(tokens.views.get('orc')!.container).toBe(drawn);
    expect(drawn.x).toBe(280);

    tokens.sync(renderState({ tokens: [{ ...orc, color: '#0000ff' }] }), null, null);
    expect(tokens.views.get('orc')!.container).not.toBe(drawn);
    expect(drawn.destroyed).toBe(true);
  });

  it('shows the GM which NPCs the players cannot see, dimmed', () => {
    const { tokens } = layer();
    const hidden = token({ id: 'hidden', revealed: false });
    const inTheDark = token({ id: 'dark', x: 700, y: 700 });
    const fog = { isVisibleAt: (x: number) => x < 500 } as unknown as FogMask;

    tokens.sync(renderState({ tokens: [orc, hidden, inTheDark, alice] }), fog, null);

    const alpha = (id: string) => tokens.views.get(id)!.container.alpha;
    expect(alpha('orc')).toBe(1);
    expect(alpha('hidden')).toBe(0.45);
    expect(alpha('dark')).toBe(0.45);
    expect(alpha('alice')).toBe(1); // PCs are always known
  });

  it('marks a token that has acted, only while turns are tracked', () => {
    const { tokens } = layer();
    const acted = { ...orc, acted: true };

    tokens.sync(renderState({ tokens: [acted], turnsEnabled: false }), null, null);
    expect(tokens.views.get('orc')!.actedBadge.visible).toBe(false);

    tokens.sync(renderState({ tokens: [acted], turnsEnabled: true }), null, null);
    const view = tokens.views.get('orc')!;
    expect(view.actedBadge.visible).toBe(true);
    expect(view.face.alpha).toBeLessThan(1);
  });

  it('lets the GM move any token, and a player their own PCs, or every PC when the GM allows it', () => {
    const asGm = layer().tokens;
    const asPlayer = layer({ isGm: false, canMoveAnyToken: false, myParticipantId: 'p1' }).tokens;
    const otherPc = token({ id: 'bob', type: 'PC', ownerParticipantId: 'p2' });

    expect(asGm.canDrag(orc)).toBe(true);
    expect(asPlayer.canDrag(alice)).toBe(true);
    expect(asPlayer.canDrag(otherPc)).toBe(false);
    expect(asPlayer.canDrag(orc)).toBe(false);

    const anyPc = layer({
      isGm: false,
      canMoveAnyToken: false,
      playersMoveAnyPc: true,
      myParticipantId: 'p1',
    });
    expect(anyPc.tokens.canDrag(otherPc)).toBe(true);
    expect(anyPc.tokens.canDrag(orc)).toBe(false); // NPCs stay the GM's
  });

  it('takes the pointer only with the select tool, showing whether a token may be grabbed or turned', () => {
    const { tokens, board } = layer({ isGm: false, canMoveAnyToken: false, myParticipantId: 'p1' });
    tokens.sync(renderState({ tokens: [orc, alice] }), null, null);
    const view = (id: string) => tokens.views.get(id)!.container;

    expect(view('alice').eventMode).toBe('static');
    expect(view('alice').cursor).toBe('grab');
    expect(view('orc').eventMode).toBe('static'); // hovered for its states, not grabbed
    expect(view('orc').cursor).toBe('default');

    board.viewer.rotateHeld = true;
    tokens.applyAllInteractivity();
    expect(view('alice').cursor).toBe('crosshair');

    board.viewer.tool = 'pen';
    tokens.applyAllInteractivity();
    expect(view('alice').eventMode).toBe('none');
  });

  it('drags a token from where it was grabbed, sending where it is at most every 40 ms, and where it ends', () => {
    const { tokens, callbacks } = layer();
    tokens.sync(renderState({ tokens: [orc] }), null, null);
    const view = tokens.views.get('orc')!;

    clockAt(1000);
    tokens.startDrag('orc', view.container, press(150, 200)); // 10 right of and 10 above its centre
    tokens.dragTo(new Point(250, 300), false);
    expect(view.container.position).toMatchObject({ x: 240, y: 310 });
    clockAt(1020);
    tokens.dragTo(new Point(260, 300), false); // too soon to send
    clockAt(1050);
    tokens.dragTo(new Point(270, 300), false);
    tokens.endDrag();

    expect(callbacks.moveToken.mock.calls).toEqual([
      ['orc', 240, 310, 0, false, 'm1'],
      ['orc', 260, 310, 0, false, 'm1'],
      ['orc', 260, 310, 0, true, 'm1'],
    ]);
  });

  it('snaps a dragged token to the nearest half square, and keeps it on the board', () => {
    const { tokens, board } = layer();
    tokens.sync(renderState({ tokens: [orc] }), null, null);
    const view = tokens.views.get('orc')!;

    tokens.startDrag('orc', view.container, press(140, 210));
    tokens.dragTo(new Point(150, 228), true);
    expect(view.container.position).toMatchObject({ x: 140, y: 245 });

    tokens.dragTo(new Point(99_999, -500), false);
    expect(view.container.x).toBe(board.view.board.width);
    expect(view.container.y).toBe(0);
  });

  it('drops a dragged token where the GM lets tokens go, Alt or not', () => {
    const { tokens } = layer({ tokenSnap: 'GRID' });
    tokens.sync(renderState({ tokens: [orc] }), null, null);
    const view = tokens.views.get('orc')!;

    tokens.startDrag('orc', view.container, press(140, 210));
    tokens.dragTo(new Point(150, 228), false);
    expect(view.container.position).toMatchObject({ x: 175, y: 245 });
    tokens.dragTo(new Point(150, 228), true);
    expect(view.container.position).toMatchObject({ x: 175, y: 245 });
  });

  it('opens the states of a token pressed with Shift and let go without moving it', () => {
    const { tokens, callbacks } = layer();
    tokens.sync(renderState({ tokens: [orc] }), null, null);

    tokens.startDrag('orc', tokens.views.get('orc')!.container, press(140, 210, true));
    tokens.endDrag();

    expect(callbacks.openStates).toHaveBeenCalledWith('orc', 140, 210);
    expect(callbacks.moveToken).not.toHaveBeenCalled();
  });

  it('ends a drag when its token is gone from the board', () => {
    const { tokens, events, callbacks } = layer();
    tokens.sync(renderState({ tokens: [orc] }), null, null);
    tokens.startDrag('orc', tokens.views.get('orc')!.container, press(140, 210));

    tokens.sync(renderState({ tokens: [] }), null, null);
    tokens.endDrag();

    expect(events.lost).toHaveBeenCalled();
    expect(callbacks.moveToken).not.toHaveBeenCalled();
  });

  it('keeps a dragged token where the pointer put it, whatever the server says meanwhile', () => {
    const { tokens } = layer();
    tokens.sync(renderState({ tokens: [orc] }), null, null);
    const view = tokens.views.get('orc')!;
    tokens.startDrag('orc', view.container, press(140, 210));
    tokens.dragTo(new Point(300, 300), false);

    tokens.sync(renderState({ tokens: [{ ...orc, x: 0, y: 0 }] }), null, null);

    expect(view.container.position).toMatchObject({ x: 300, y: 300 });
  });

  it('draws a token made anew during its drag where the pointer put it, in front', () => {
    const { tokens } = layer();
    tokens.sync(renderState({ tokens: [orc, alice] }), null, null);
    tokens.startDrag('orc', tokens.views.get('orc')!.container, press(140, 210));
    tokens.dragTo(new Point(300, 300), false);

    // The GM renames it while it is held still: its view is drawn anew.
    tokens.sync(renderState({ tokens: [{ ...orc, label: 'Orc chief' }, alice] }), null, null);

    const redrawn = tokens.views.get('orc')!.container;
    expect(redrawn.position).toMatchObject({ x: 300, y: 300 });
    expect(tokens.layer.children.at(-1)).toBe(redrawn);
  });

  it('outlines the selected token only', () => {
    const { tokens } = layer();
    tokens.sync(renderState({ tokens: [orc, alice] }), null, null);

    tokens.setSelected('alice');

    expect(tokens.views.get('alice')!.selection.visible).toBe(true);
    expect(tokens.views.get('orc')!.selection.visible).toBe(false);
  });

  it('turns a token’s face the way it faces, with a pointer once it does not face up', () => {
    const { tokens } = layer();
    const turned: Token = { ...orc, rotation: 90 };

    tokens.sync(renderState({ tokens: [orc] }), null, null);
    expect(tokens.views.get('orc')!.pointer.visible).toBe(false);
    tokens.sync(renderState({ tokens: [turned] }), null, null);

    const view = tokens.views.get('orc')!;
    expect(view.face.angle).toBe(90);
    expect(view.pointer.visible).toBe(true);
    expect(view.name.angle).toBe(0); // the name stays upright
    expect(tokens.turnable('orc')).toMatchObject({
      kind: 'token',
      id: 'orc',
      rotation: 90,
      movable: true,
    });
    expect(tokens.turnable('nobody')).toBeNull();
  });
});
