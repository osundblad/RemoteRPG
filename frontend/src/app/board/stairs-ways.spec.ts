import { describe, expect, it } from 'vitest';
import { mapObject } from '../../testing/pixi-board';
import { hexCenter } from '../core/hexes';
import type { MapObject, Stairs } from '../core/models';
import {
  besideToken,
  freeTag,
  isOnlyStairs,
  stairsAt,
  stairsSpot,
  stairsTip,
  stairsName,
  standsOn,
  waysFrom,
  waysOf,
  withTag,
} from './stairs-ways';

/** Stairs one square large at (x, 35). */
function stairs(id: string, ways: Stairs, fields: Partial<MapObject> = {}): MapObject {
  return mapObject({ id, x: 35, y: 35, stairs: ways, ...fields });
}

const foot = stairs('foot', { up: { tag: 'A' } });
const top = stairs('top', { down: { tag: 'a ' } }, { x: 735 });

describe('the ways of stairs', () => {
  it('lead to the other object with the tag, whatever its case and whichever way it goes', () => {
    expect(withTag([foot, top], 'a', 'foot')).toBe(top);
    expect(withTag([foot, stairs('cave', { up: { tag: 'A' } })], 'A', 'foot')?.id).toBe('cave');
    expect(withTag([foot], 'A', 'foot')).toBeUndefined();
    expect(withTag([foot, top], ' ', '')).toBeUndefined();
  });

  it('are up and down for a middle floor, up first', () => {
    const middle = stairs('middle', { down: { tag: 'A' }, up: { tag: 'B' } });
    const roof = stairs('roof', { down: { tag: 'B' } });

    expect(waysOf(middle, [foot, middle, roof], true)).toEqual([
      { objectId: 'middle', way: 'UP', works: true, tag: 'B' },
      { objectId: 'middle', way: 'DOWN', works: true, tag: 'A' },
    ]);
  });

  it('without a match are told to the GM alone, as not working', () => {
    expect(waysOf(foot, [foot], true)).toEqual([
      { objectId: 'foot', way: 'UP', works: false, tag: 'A' },
    ]);
    expect(waysOf(foot, [foot], false)).toEqual([]);
  });

  it('that the server tells a player of work, with no tag to look up', () => {
    const told = stairs('foot', { up: {} });

    expect(waysOf(told, [told], false)).toEqual([
      { objectId: 'foot', way: 'UP', works: true, tag: '' },
    ]);
  });

  it('are none in the player view while the stairs are hidden', () => {
    const hidden = { ...foot, revealed: false };

    expect(waysOf(hidden, [hidden, top], false)).toEqual([]);
    expect(waysOf(hidden, [hidden, top], true)).toHaveLength(1);
  });
});

describe('standing on stairs', () => {
  it('counts a token with its center on them, and a large one that covers their middle', () => {
    expect(standsOn({ x: 60, y: 60, size: 1 }, foot)).toBe(true);
    expect(standsOn({ x: 80, y: 35, size: 1 }, foot)).toBe(false);
    expect(standsOn({ x: 70, y: 70, size: 2 }, foot)).toBe(true);
    expect(standsOn({ x: 140, y: 70, size: 2 }, foot)).toBe(false);
  });

  it('offers the ways of the topmost stairs under it, those that work before those that do not', () => {
    const over = stairs('over', { up: { tag: 'X' } });
    const at = { x: 35, y: 35, size: 1 };

    expect(waysFrom(at, [foot, top, over], true)[0].objectId).toBe('foot');
    expect(waysFrom(at, [foot, over], true)[0].objectId).toBe('over');
    expect(waysFrom({ x: 350, y: 350, size: 1 }, [foot, top], true)).toEqual([]);
  });
});

describe('the next free tag', () => {
  it('is the first letter no stairs have, and two letters after Z', () => {
    expect(freeTag([])).toBe('A');
    expect(freeTag([foot, top], ['b'])).toBe('C');
    const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
    expect(freeTag([], letters)).toBe('AA');
    expect(freeTag([], [...letters, 'AA'])).toBe('AB');
  });
});

describe('a click with + Stairs', () => {
  const at = { x: 35, y: 35 };

  it('takes the topmost object there, or stairs beneath it', () => {
    const flight = mapObject({ id: 'flight', x: 35, y: 35 });
    const rug = mapObject({ id: 'rug', x: 35, y: 35 });

    expect(stairsAt([flight, rug], at)?.id).toBe('rug');
    expect(stairsAt([foot, rug], at)?.id).toBe('foot');
    expect(stairsAt([flight], { x: 350, y: 35 })).toBeNull();
  });

  it.each([
    ['darkness', { visionLimit: 2 }],
    ['a roof over the tokens', { overheadImageId: 'roof' }],
    ['a house', { width: 14, height: 10 }],
    ['a floor', { width: 8, height: 8 }],
  ])('goes past %s', (_what, fields) => {
    expect(stairsAt([mapObject({ id: 'o', x: 35, y: 35, ...fields })], at)).toBeNull();
  });

  it('on the bare map is the middle of its square, or of its hex', () => {
    expect(stairsSpot('SQUARES', { x: 80, y: 139 })).toEqual({ x: 105, y: 105 });
    const hex = hexCenter('HEX_POINTY', { q: 2, r: 1 });
    expect(stairsSpot('HEX_POINTY', { x: hex.x + 9, y: hex.y - 9 })).toEqual({
      x: hex.x,
      y: hex.y,
    });
  });
});

describe('stairs that show nothing', () => {
  it('are see-through ones without a picture or a light', () => {
    const bare = { ...foot, color: '#00000000' };

    expect(isOnlyStairs(bare)).toBe(true);
    expect(isOnlyStairs(foot)).toBe(false);
    expect(isOnlyStairs({ ...bare, imageId: 'flight' })).toBe(false);
    expect(isOnlyStairs({ ...bare, stairs: null })).toBe(false);
  });
});

describe("stairs' name for the GM", () => {
  it('says where they go, unless the name does already', () => {
    const named = (name: string, ways: Stairs) => stairsName(stairs('o', ways, { name }));

    expect(named('Stairs', { up: { tag: 'A' } })).toBe('Stairs up A');
    expect(named('Ladder', { up: { tag: 'B' }, down: { tag: 'A' } })).toBe(
      'Ladder up B and down A',
    );
    expect(named('Stairs down A', { down: { tag: 'A' } })).toBe('Stairs down A');
    expect(named('Stairs', { up: {} })).toBe('Stairs');
    expect(stairsName(mapObject({ id: 'o', name: 'Crate' }))).toBe('Crate');
  });
});

describe('the tip', () => {
  it('says which ways the stairs go, and who can use them', () => {
    const ways = waysOf(foot, [foot, top], true);

    expect(stairsTip(ways, false)).toBe('Stairs up. Put your PC here to use them.');
    expect(stairsTip([...ways, { ...ways[0], way: 'DOWN' }], true)).toBe(
      'Stairs up and down. Put a PC or NPC here to use them.',
    );
  });
});

describe('the place beside a token', () => {
  const area = { x: 100, y: 0, width: 600, height: 400 };
  const size = { width: 100, height: 40 };

  it('is to its right, else to its left', () => {
    expect(besideToken({ x: 300, y: 200 }, 30, size, area)).toEqual({ x: 338, y: 180 });
    expect(besideToken({ x: 650, y: 200 }, 30, size, area)).toEqual({ x: 512, y: 180 });
  });

  it('is above it, else below, where neither side has room', () => {
    const narrow = { ...area, width: 160 };

    expect(besideToken({ x: 180, y: 200 }, 30, size, narrow)).toEqual({ x: 130, y: 122 });
    expect(besideToken({ x: 180, y: 50 }, 30, size, narrow)).toEqual({ x: 130, y: 88 });
  });

  it('stays in sight at the edges, and is nowhere with the token out of sight', () => {
    expect(besideToken({ x: 300, y: 5 }, 30, size, area)?.y).toBe(0);
    expect(besideToken({ x: 300, y: 399 }, 30, size, area)?.y).toBe(360);
    expect(besideToken({ x: 90, y: 200 }, 30, size, area)).toBeNull();
    expect(besideToken({ x: 300, y: 401 }, 30, size, area)).toBeNull();
  });
});
