import { beforeEach, describe, expect, it } from 'vitest';
import { PictureFile, TokenBatch, uniqueName } from './token-batch';

const picture = (name: string): PictureFile => ({
  name,
  blob: new Blob([name]),
  thumbnail: '',
  width: 400,
  height: 400,
});

let batch: TokenBatch;
const names = () => batch.tokens().map((t) => batch.nameOf(t));
/** Moves the picture so that the circle is at x, and presses Done. */
const keepAt = (x: number) => {
  batch.move({ x, y: 100, r: 50 });
  return batch.keep()!;
};

beforeEach(() => {
  batch = new TokenBatch();
});

describe('TokenBatch', () => {
  describe('with an example to start with', () => {
    const example = { ...picture('wizard'), start: { x: 150, y: 160, r: 40 } };

    it('shows it where it says the circle starts, also after starting over', () => {
      batch.startWith(example);
      expect(batch.onlyExample()).toBe(true);
      expect(batch.circle()).toEqual(example.start);
      batch.move({ x: 300, y: 100, r: 50 });
      batch.reset();
      expect(batch.circle()).toEqual(example.start);
    });

    it('gives its place, and that of its tokens, to the first pictures added', () => {
      batch.startWith(example);
      keepAt(100);
      keepAt(200);
      expect(names()).toEqual(['wizard 1', 'wizard 2']);
      expect(batch.dirty()).toBe(false); // nothing to lose
      batch.add([]);
      expect(batch.onlyExample()).toBe(true);
      expect(batch.hasOwn()).toBe(false);

      batch.add([picture('wizard'), picture('orc')]);
      expect(batch.pictures().map((p) => p.name)).toEqual(['wizard', 'orc']);
      expect(batch.picture()!.name).toBe('wizard');
      expect(batch.onlyExample()).toBe(false);
      expect(batch.hasOwn()).toBe(true);
      const undo = batch.pictures().map((p) => batch.removePicture(p.id));
      expect(batch.pictures()).toEqual([]);
      expect(batch.hasOwn()).toBe(true); // Undo can still bring them back
      undo.reverse().forEach((u) => u!());
      expect(batch.picture()!.name).toBe('wizard');
      expect(names()).toEqual([]);
      keepAt(100);
      expect(batch.dirty()).toBe(true);
      batch.add([picture('elf')]);
      expect(batch.pictures()).toHaveLength(3);
    });

    it('leaves it out once pictures were added, as it came too late', () => {
      batch.add([picture('orc')]);
      batch.startWith(example);
      expect(batch.pictures().map((p) => p.name)).toEqual(['orc']);
      expect(batch.onlyExample()).toBe(false);
    });
  });

  it('is empty until pictures are added', () => {
    expect(batch.picture()).toBeNull();
    expect(batch.circle()).toBeNull();
    expect(batch.name()).toBe('');
    expect(batch.canKeep()).toBe(false);
    expect(batch.keep()).toBeNull();
    expect(batch.nextPicture()).toBeNull();
    batch.rename('x');
    batch.move({ x: 1, y: 1, r: 1 });
    batch.reset();
    batch.openToken(7);
    expect(batch.dirty()).toBe(false);
  });

  it('keeps the first token of a picture as it starts, under the name of the picture', () => {
    batch.add([picture('elf')]);

    expect(batch.canKeep()).toBe(true);
    expect(batch.keep()).toMatchObject({ circle: { x: 200, y: 200, r: 200 }, number: 1 });
    expect(names()).toEqual(['elf']);
    expect(batch.dirty()).toBe(true);
  });

  it('keeps nothing twice: Done waits until the picture is moved, which starts another token', () => {
    batch.add([picture('goblins')]);
    const first = keepAt(100);
    expect(batch.canKeep()).toBe(false);
    expect(batch.keep()).toBeNull();
    batch.move(first.circle); // not moved at all
    expect(batch.canKeep()).toBe(false);

    batch.move({ ...first.circle, x: 300 });
    expect(batch.token()).toBeNull();
    expect(batch.others()).toEqual([first]);
    expect(batch.circle()!.r).toBe(50); // at the same zoom
    expect(batch.name()).toBe('goblins 2');
    batch.keep();

    expect(names()).toEqual(['goblins 1', 'goblins 2']);
    expect(batch.tokens().map((t) => t.circle.x)).toEqual([100, 300]);
  });

  it('goes on to the next picture without a token, from the last round to the first', () => {
    batch.add([picture('a'), picture('b'), picture('c')]);
    batch.openPicture(batch.pictures()[1].id);

    expect(batch.keepAndGoOn()).not.toBeNull();
    expect(batch.picture()!.name).toBe('c');
    expect(batch.position()).toBe(3);
    batch.keep();
    expect(batch.keepAndGoOn()).toBeNull(); // kept already: only goes on
    expect(batch.picture()!.name).toBe('a');
    expect(batch.nextPicture()).toBeNull();
    batch.keepAndGoOn();
    expect(batch.picture()!.name).toBe('a');
    expect(names()).toEqual(['a', 'b', 'c']);
  });

  it('opens a kept token again, and Done changes that one', () => {
    batch.add([picture('orcs')]);
    const first = keepAt(100);
    keepAt(200);
    batch.markSaved(batch.tokens().map((t) => t.id));

    batch.openToken(first.id);
    expect(batch.circle()).toEqual(first.circle);
    batch.move({ ...first.circle, x: 120 });
    expect(batch.token()!.id).toBe(first.id);
    batch.reset();
    expect(batch.circle()).toEqual(first.circle);
    batch.move({ ...first.circle, x: 130 });
    batch.keep();

    expect(batch.tokens().map((t) => t.circle.x)).toEqual([130, 200]);
    expect(batch.dirty()).toBe(true);
    expect(batch.canKeep()).toBe(false);
  });

  it('is not unsaved by opening a token and pressing Done without a change', () => {
    batch.add([picture('orc')]);
    const token = batch.keep()!;
    batch.markSaved([token.id]);

    batch.openToken(token.id);
    batch.keep();

    expect(batch.dirty()).toBe(false);
  });

  it('finds a picture as it was left', () => {
    batch.add([picture('a'), picture('b')]);
    batch.move({ x: 50, y: 60, r: 40 });
    batch.openPicture(batch.pictures()[1].id);
    expect(batch.circle()!.r).toBe(200);
    batch.openPicture(batch.pictures()[0].id);
    expect(batch.circle()).toEqual({ x: 50, y: 60, r: 40 });
    batch.reset();
    expect(batch.circle()).toEqual({ x: 200, y: 200, r: 200 });
  });

  describe('names', () => {
    it('typed ones stay whatever is made after, before Done and after it; an empty one is the picture’s again', () => {
      batch.add([picture('goblins')]);
      batch.rename('  Snaga ');
      expect(batch.name()).toBe('Snaga');
      batch.keep();
      keepAt(100);
      expect(names()).toEqual(['Snaga', 'goblins 2']);

      batch.rename('Chief');
      expect(names()).toEqual(['Snaga', 'Chief']);
      batch.rename(' ');
      expect(names()).toEqual(['Snaga', 'goblins 2']);
    });

    it('do not give a number again while the picture has tokens, and start over when it has none', () => {
      batch.add([picture('orc')]);
      const [first, second] = [keepAt(100), keepAt(200)];
      batch.removeToken(second.id);
      const third = keepAt(300);
      expect(names()).toEqual(['orc 1', 'orc 3']);

      batch.removeToken(third.id);
      batch.removeToken(first.id);
      keepAt(100);
      expect(names()).toEqual(['orc']);
    });

    it('of pictures are kept apart, in any case, and short', () => {
      batch.add([picture('orc'), picture('Orc'), picture('x'.repeat(200))]);
      batch.add([picture('ORC')]);
      expect(batch.pictures().map((p) => p.name)).toEqual([
        'orc',
        'Orc-2',
        'x'.repeat(80),
        'ORC-3',
      ]);
      expect(uniqueName('a', ['b'])).toBe('a');
    });
  });

  describe('removing', () => {
    it('a token leaves its circle to be done again, and Undo brings it back', () => {
      batch.add([picture('orc')]);
      const first = keepAt(100);
      const second = keepAt(200);

      const undo = batch.removeToken(second.id);
      expect(names()).toEqual(['orc 1']);
      expect(batch.canKeep()).toBe(true);
      expect(batch.circle()).toEqual(second.circle);

      undo();
      expect(names()).toEqual(['orc 1', 'orc 2']);
      expect(batch.token()!.id).toBe(second.id);
      batch.removeToken(first.id)();
      expect(names()).toEqual(['orc 1', 'orc 2']);
    });

    it('a token coming back gets another number when its own is taken', () => {
      batch.add([picture('orc')]);
      const undo = batch.removeToken(keepAt(100).id);
      keepAt(200);
      undo();
      expect(new Set(names())).toEqual(new Set(['orc 1', 'orc 2']));
    });

    it('a saved token leaves nothing unsaved, and comes back saved', () => {
      batch.add([picture('orc')]);
      const token = batch.keep()!;
      batch.markSaved([token.id]);
      batch.removeToken(token.id)();
      expect(batch.dirty()).toBe(false);
      batch.removeToken(999)();
      expect(names()).toEqual(['orc']);
    });

    it('a picture takes its tokens and opens the one after it; Undo brings all of it back', () => {
      batch.add([picture('a'), picture('b'), picture('c')]);
      const [a, b, c] = batch.pictures();
      batch.openPicture(b.id);
      keepAt(100);
      const kept = keepAt(200);

      const undo = batch.removePicture(b.id);
      expect(batch.picture()!.id).toBe(c.id);
      expect(batch.tokens()).toEqual([]);
      expect(batch.dirty()).toBe(false);

      undo();
      expect(batch.pictures().map((p) => p.name)).toEqual(['a', 'b', 'c']);
      expect(batch.token()!.id).toBe(kept.id);
      expect(names()).toEqual(['b 1', 'b 2']);
      expect(batch.dirty()).toBe(true);

      batch.removePicture(c.id);
      expect(batch.picture()!.id).toBe(b.id); // another one stays where it is
      const back = batch.removeToken(kept.id);
      batch.removePicture(b.id);
      back(); // its picture is gone
      expect(batch.tokens()).toEqual([]);
      batch.removePicture(a.id);
      expect(batch.picture()).toBeNull();
      batch.removePicture(a.id)();
      expect(batch.pictures()).toEqual([]);
    });
  });

  it('adding more leaves a token being placed in the frame, and opens the new ones when it is kept', () => {
    batch.add([picture('a')]);
    batch.add([picture('b')]);
    expect(batch.picture()!.name).toBe('a');
    batch.keep();
    batch.add([picture('c')]);
    expect(batch.picture()!.name).toBe('c');
  });

  describe('the color behind the picture', () => {
    const colors = () => batch.tokens().map((t) => t.behind);

    it('is kept with each token, and the next token starts with it, on any picture', () => {
      batch.add([picture('a'), picture('b'), picture('c')]);
      batch.setBehind('#111111');
      batch.keepAndGoOn();
      expect(batch.behind()).toBe('#111111');
      batch.setBehind('#222222');
      batch.keepAndGoOn();
      batch.setBehind(null);
      batch.keep();

      expect(colors()).toEqual(['#111111', '#222222', null]);
    });

    it('changed right after Done is the kept token’s, and the next one’s, but starts no other', () => {
      batch.add([picture('a')]);
      const token = keepAt(100);
      batch.setBehind('#111111');
      expect(batch.token()!.id).toBe(token.id);
      expect(batch.canKeep()).toBe(false);
      expect(colors()).toEqual(['#111111']);
      keepAt(200);
      expect(colors()).toEqual(['#111111', '#111111']);
    });

    it('of a token opened again changes at once and counts as unsaved, but not what new ones start with', () => {
      batch.add([picture('a')]);
      batch.setBehind('#111111');
      const first = keepAt(100);
      keepAt(200);
      batch.markSaved(batch.tokens().map((t) => t.id));

      batch.openToken(first.id);
      batch.setBehind('#111111'); // as it is
      expect(batch.dirty()).toBe(false);
      batch.setBehind('#333333');
      expect(colors()).toEqual(['#333333', '#111111']);
      expect(batch.dirty()).toBe(true);
      batch.keep();
      expect(colors()).toEqual(['#333333', '#111111']);
      keepAt(300);
      expect(colors()[2]).toBe('#111111');
    });

    it('stays on a picture left half-way, and on the circle of a removed token', () => {
      batch.add([picture('a'), picture('b')]);
      batch.setBehind('#111111');
      batch.openPicture(batch.pictures()[1].id);
      batch.setBehind('#222222');
      batch.openPicture(batch.pictures()[0].id);
      expect(batch.behind()).toBe('#111111');

      const undo = batch.removeToken(batch.keep()!.id);
      batch.openPicture(batch.pictures()[1].id);
      batch.setBehind('#333333');
      batch.openPicture(batch.pictures()[0].id);
      expect(batch.behind()).toBe('#111111');
      undo();
      expect(colors()).toEqual(['#111111']);
    });

    it('is given to all, and Undo gives each its own back, with whether it is saved', () => {
      batch.add([picture('a')]);
      expect(batch.behindDiffers()).toBe(false);
      batch.setBehind('#111111');
      const first = keepAt(100);
      batch.setBehind('#111111');
      const second = keepAt(200);
      batch.markSaved([first.id, second.id]);
      batch.move({ x: 300, y: 100, r: 50 });
      batch.setBehind(null);
      expect(batch.behindDiffers()).toBe(true);

      const undo = batch.useBehindForAll();
      expect(colors()).toEqual([null, null]);
      expect(batch.behindDiffers()).toBe(false);
      expect(batch.dirty()).toBe(true);
      undo();
      expect(colors()).toEqual(['#111111', '#111111']);
      expect(batch.dirty()).toBe(false);
    });

    it('Undo leaves alone a token changed since, and one saved since is unsaved again', () => {
      batch.add([picture('a')]);
      const [first, second] = [keepAt(100), keepAt(200)];
      batch.markSaved([first.id, second.id]);
      batch.openToken(second.id);
      batch.setBehind('#222222');
      const undo = batch.useBehindForAll();
      expect(colors()).toEqual(['#222222', '#222222']);
      batch.markSaved([first.id, second.id]);
      undo();
      expect(colors()).toEqual([null, '#222222']);
      expect(batch.dirty()).toBe(true);

      batch.openToken(second.id);
      const again = batch.useBehindForAll();
      batch.openToken(first.id);
      batch.setBehind('#444444');
      again();
      expect(colors()).toEqual(['#444444', '#222222']);
    });

    it('is nothing to set while there is no picture', () => {
      batch.setBehind('#111111');
      expect(batch.behind()).toBeNull();
    });
  });

  it.each(['renamed', 'moved'])(
    'still counts a token %s before the undo of the color for all as not saved',
    (how) => {
      batch.add([picture('a')]);
      const [first, second] = [keepAt(100), keepAt(200)];
      batch.openToken(second.id);
      batch.setBehind('#222222');
      batch.markSaved([first.id, second.id]);
      const undo = batch.useBehindForAll();
      batch.openToken(first.id);
      if (how === 'renamed') {
        batch.rename('Grishnak');
      } else {
        batch.move({ x: 150, y: 120, r: 60 });
        batch.keep();
      }
      undo();
      expect(batch.dirty()).toBe(true);
    },
  );
});
