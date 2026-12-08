import { signal } from '@angular/core';
import { describe, expect, it } from 'vitest';
import { SheetLayout } from '../../core/models';
import { column, part, text } from '../../core/sheet-layout';
import { DesignHistory, MAX_UNDO } from './design-history';

describe('DesignHistory', () => {
  const start = column([part('stats', { id: 's' })], { id: 'sheet' });
  const withText = (layout: SheetLayout, words: string): SheetLayout => ({
    ...layout,
    children: [...layout.children, text(words, 'label', { id: words })],
  });

  it('undoes and redoes changes, and forgets what is ahead after a new change', () => {
    const draft = signal(start);
    const history = new DesignHistory(draft);
    expect(history.canUndo()).toBe(false);

    history.apply((l) => withText(l, 'a'));
    history.apply((l) => withText(l, 'b'));
    history.undo();
    expect(draft().children.map((n) => n.id)).toEqual(['s', 'a']);
    expect(history.canRedo()).toBe(true);
    history.redo();
    expect(draft().children.map((n) => n.id)).toEqual(['s', 'a', 'b']);

    history.undo();
    history.apply((l) => withText(l, 'c'));
    expect(history.canRedo()).toBe(false);
    history.undo();
    history.undo();
    expect(draft()).toEqual(start);
    expect(history.canUndo()).toBe(false);
  });

  it('remembers nothing for a change that changes nothing, completes each change, and clears', () => {
    const draft = signal(start);
    const history = new DesignHistory(draft, (l) => withText(l, 'completed'));
    history.apply((l) => l);
    expect(draft().children.map((n) => n.id)).toEqual(['s', 'completed']);
    history.apply((l) => ({ ...l, children: l.children.slice(0, 1) }));
    expect(history.canUndo()).toBe(true); // the first change was remembered
    history.clear();
    expect(history.canUndo()).toBe(false);
  });

  it('remembers a checkpoint for changes made bit by bit, and at most so many steps', () => {
    const draft = signal(start);
    const history = new DesignHistory(draft);
    history.checkpoint();
    draft.set(withText(start, 'dragged'));
    history.undo();
    expect(draft()).toEqual(start);

    for (let i = 0; i < MAX_UNDO + 5; i++) {
      history.apply((l) => withText(l, `t${i}`));
    }
    let steps = 0;
    while (history.canUndo()) {
      history.undo();
      steps++;
    }
    expect(steps).toBe(MAX_UNDO);
  });

  it('says which joint step it takes back or makes again, for the other draft to take the same', () => {
    const full = signal(start);
    const panel = signal<SheetLayout | null>(null);
    const fullHistory = new DesignHistory(full);
    const panelHistory = new DesignHistory<SheetLayout | null>(panel);
    fullHistory.apply((l) => withText(l, 'mine'));

    // Both drafts changed at once, as a template does.
    fullHistory.apply((l) => withText(l, 'template'), 7);
    panelHistory.apply(() => start, 7);

    const joint = fullHistory.undo();
    expect(joint).toBe(7);
    panelHistory.undoJoint(joint!);
    expect(full().children.map((c) => c.id)).toEqual(['s', 'mine']);
    expect(panel()).toBeNull();

    // Another joint step is not taken back: the panel's last step is not it.
    panelHistory.undoJoint(8);
    expect(panelHistory.canRedo()).toBe(true);
    expect(panelHistory.canUndo()).toBe(false);

    expect(fullHistory.redo()).toBe(7);
    panelHistory.redoJoint(7);
    expect(full().children.map((c) => c.id)).toEqual(['s', 'mine', 'template']);
    expect(panel()).toEqual(start);

    // A step of its own is no joint step.
    expect(fullHistory.undo()).toBe(7);
    expect(fullHistory.undo()).toBeUndefined();
    expect(fullHistory.undo()).toBeUndefined();
  });
});
