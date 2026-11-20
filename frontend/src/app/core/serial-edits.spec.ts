import { describe, expect, it } from 'vitest';
import { SerialEdits } from './serial-edits';

/** A save that finishes when told to. */
function deferred() {
  let finish!: () => void;
  let fail!: () => void;
  const promise = new Promise<void>((resolve, reject) => {
    finish = resolve;
    fail = () => reject(new Error('refused'));
  });
  return { promise, finish, fail };
}

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('SerialEdits', () => {
  it('shows a value at once and until its save is done', async () => {
    const edits = new SerialEdits<string, number>();
    const save = deferred();
    edits.set('sword', 2, () => save.promise);
    expect(edits.edits().get('sword')).toBe(2);

    save.finish();
    await settle();
    expect(edits.edits().has('sword')).toBe(false);
  });

  it('saves quick changes one at a time, in order', async () => {
    const edits = new SerialEdits<string, number>();
    const order: number[] = [];
    const first = deferred();
    edits.set('sword', 2, async () => {
      order.push(2);
      await first.promise;
    });
    edits.set('sword', 1, async () => {
      order.push(1);
    });
    await settle();
    expect(order).toEqual([2]); // the second waits for the first
    expect(edits.edits().get('sword')).toBe(1);

    first.finish();
    await edits.settled();
    await settle();
    expect(order).toEqual([2, 1]);
    expect(edits.edits().has('sword')).toBe(false);
  });

  it('keeps showing a later change of the same value until that one is saved', async () => {
    const edits = new SerialEdits<string, number>();
    const first = deferred();
    const third = deferred();
    edits.set('sword', 2, () => first.promise);
    edits.set('sword', 1, async () => undefined);
    edits.set('sword', 2, () => third.promise);
    first.finish();
    await settle();
    expect(edits.edits().get('sword')).toBe(2);
    third.finish();
    await settle();
    expect(edits.edits().has('sword')).toBe(false);
  });

  it('goes on with the next change after a failed save', async () => {
    const edits = new SerialEdits<string, number>();
    const first = deferred();
    let saved = false;
    edits.set('sword', 2, () => first.promise);
    edits.set('axe', 5, async () => {
      saved = true;
    });
    first.fail();
    await edits.settled();
    expect(saved).toBe(true);
    expect(edits.edits().size).toBe(0);
  });

  it('forgets what it shows when cleared', () => {
    const edits = new SerialEdits<string, number>();
    edits.set('sword', 2, () => new Promise(() => undefined));
    edits.clear();
    expect(edits.edits().size).toBe(0);
  });
});
