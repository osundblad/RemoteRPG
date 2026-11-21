import { Container } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeBoard, note, press, renderState } from '../../../testing/pixi-board';
import type { Viewer } from './board-context';
import { NoteEvents, NoteLayer } from './note-layer';

function layer(viewer: Partial<Viewer> = {}) {
  const made = fakeBoard(viewer);
  const events: NoteEvents = { pointerDown: vi.fn() };
  return { ...made, events, notes: new NoteLayer(made.board, events) };
}

/** The booklets on the board, in the order they are drawn. */
function booklets(notes: NoteLayer): Container[] {
  return notes.layer.children as Container[];
}

const clue = note({ id: 'clue', x: 140, y: 70 });

describe('NoteLayer', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows each booklet where it is, the GM seeing the hidden ones dimmed, and lets go of those that are gone', () => {
    const { notes } = layer();
    const secret = note({ id: 'secret', revealed: false });

    notes.sync(renderState({ notes: [clue, secret] }));
    expect(booklets(notes)).toHaveLength(2);
    expect(booklets(notes)[0].position).toMatchObject({ x: 140, y: 70 });
    expect(booklets(notes)[0].alpha).toBe(1);
    expect(booklets(notes)[1].alpha).toBe(0.5);

    notes.sync(renderState({ notes: [secret] }));
    expect(booklets(notes)).toHaveLength(1);
  });

  it('opens a booklet pressed and let go without really moving it', () => {
    const { notes, callbacks } = layer();
    notes.sync(renderState({ notes: [clue] }));

    notes.startDrag('clue', booklets(notes)[0], press(140, 70));
    notes.dragTo(press(142, 71)); // a twitch, not a drag
    notes.endDrag();

    expect(callbacks.openNote).toHaveBeenCalledWith('clue');
    expect(callbacks.moveNote).not.toHaveBeenCalled();
  });

  it('drags a booklet, sending where it is at most every 40 ms, and where it ends', () => {
    const { notes, callbacks } = layer();
    notes.sync(renderState({ notes: [clue] }));
    const booklet = booklets(notes)[0];

    vi.spyOn(performance, 'now').mockReturnValue(1000);
    notes.startDrag('clue', booklet, press(150, 80)); // 10 right of and below its centre
    notes.dragTo(press(250, 180));
    notes.dragTo(press(260, 180)); // too soon to send
    notes.endDrag();

    expect(booklet.position).toMatchObject({ x: 250, y: 170 });
    expect(callbacks.moveNote.mock.calls).toEqual([
      ['clue', 240, 170, false, 'm1'],
      ['clue', 250, 170, true, 'm1'],
    ]);
    expect(callbacks.openNote).not.toHaveBeenCalled();
  });

  it('opens a booklet a player pressed when they let go, unless the press was forgotten', () => {
    const { notes, callbacks } = layer({ isGm: false });

    notes.press('clue');
    notes.endPress();
    expect(callbacks.openNote).toHaveBeenCalledWith('clue');

    notes.press('clue');
    notes.cancel();
    notes.endPress();
    expect(callbacks.openNote).toHaveBeenCalledTimes(1);
  });

  it('takes the pointer only with the select tool, and tells where the pointer is over one', () => {
    const { notes, callbacks, events, board } = layer();
    notes.sync(renderState({ notes: [clue] }));
    const booklet = booklets(notes)[0];
    expect(booklet.eventMode).toBe('static');
    expect(booklet.cursor).toBe('pointer');

    booklet.emit('pointerover', press(300, 200));
    expect(callbacks.hoverNote).toHaveBeenCalledWith('clue', 300, 200);
    booklet.emit('pointerout', press(300, 200));
    expect(callbacks.hoverNote).toHaveBeenLastCalledWith(null, 0, 0);
    booklet.emit('pointerdown', press(140, 70));
    expect(events.pointerDown).toHaveBeenCalledWith('clue', booklet, expect.anything());

    board.viewer.tool = 'note'; // for placing new ones
    notes.applyAllInteractivity();
    expect(booklet.eventMode).toBe('none');
  });

  it('keeps a dragged booklet where the pointer put it, whatever the server says meanwhile', () => {
    const { notes } = layer();
    notes.sync(renderState({ notes: [clue] }));
    const booklet = booklets(notes)[0];
    notes.startDrag('clue', booklet, press(140, 70));
    notes.dragTo(press(300, 300));

    notes.sync(renderState({ notes: [{ ...clue, x: 0, y: 0 }] }));

    expect(booklet.position).toMatchObject({ x: 300, y: 300 });
  });
});
