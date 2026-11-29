import { describe, expect, it } from 'vitest';
import { BackgroundDesign, designOf } from './design';
import { DesignHistory, MOST_STEPS } from './design-history';

const design = (seed: number): BackgroundDesign =>
  designOf({
    material: 'grass',
    patch: null,
    patchAmount: 0.3,
    widthSquares: 30,
    heightSquares: 20,
    seed,
  });

describe('DesignHistory', () => {
  it('undoes and redoes the changes, a new change ending what could be redone', () => {
    const history = new DesignHistory(design(1));
    expect(history.canUndo()).toBe(false);
    history.change(design(2));
    history.change(design(3));
    expect(history.design().base.seed).toBe(3);

    history.undo();
    expect(history.design().base.seed).toBe(2);
    expect(history.canRedo()).toBe(true);
    history.redo();
    expect(history.design().base.seed).toBe(3);
    expect(history.canRedo()).toBe(false);

    history.undo();
    history.change(design(9));
    expect(history.canRedo()).toBe(false);
    history.undo();
    history.undo();
    expect(history.design().base.seed).toBe(1);
    expect(history.canUndo()).toBe(false);
    // Nothing more to undo, or to redo past the last.
    history.undo();
    expect(history.design().base.seed).toBe(1);
  });

  it('makes no step of a change to the same design', () => {
    const history = new DesignHistory(design(1));
    history.change(design(1));
    expect(history.canUndo()).toBe(false);
  });

  it('makes one step of a drag: its first change recorded, the rest followed', () => {
    const history = new DesignHistory(design(1));
    history.change(design(2));
    history.change(design(3), false);
    history.change(design(4), false);
    history.undo();
    expect(history.design().base.seed).toBe(1);
  });

  it('goes back no more than its most steps, and starts afresh from a design opened', () => {
    const history = new DesignHistory(design(0));
    for (let i = 1; i <= MOST_STEPS + 20; i++) {
      history.change(design(i));
    }
    while (history.canUndo()) {
      history.undo();
    }
    expect(history.design().base.seed).toBe(20);

    history.reset(design(500));
    expect(history.design().base.seed).toBe(500);
    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(false);
  });
});
