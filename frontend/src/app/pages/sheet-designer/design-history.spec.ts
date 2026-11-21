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
});
