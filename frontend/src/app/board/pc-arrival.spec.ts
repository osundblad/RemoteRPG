import { describe, expect, it } from 'vitest';
import { token, wall } from '../../testing/pixi-board';
import { hexAt, hexCenter, hexSteps } from '../core/hexes';
import { Fog, MapState, Token } from '../core/models';
import {
  arrivals,
  besideParty,
  inDefaultCorner,
  namesText,
  partyOf,
  visionPlace,
  visionPlan,
} from './pc-arrival';

const COLS = 30;
const ROWS = 20;
/** The middle of a square. */
const at = (col: number, row: number) => ({ x: col * 70 + 35, y: row * 70 + 35 });

/** The players' view: the squares for which {@code seen} says so. */
function fogOf(seen: (col: number, row: number) => boolean): Fog {
  const bytes = new Uint8Array(Math.ceil((COLS * ROWS) / 8));
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      if (seen(col, row)) {
        const i = row * COLS + col;
        bytes[i >> 3] |= 1 << (i & 7);
      }
    }
  }
  const visible = btoa(String.fromCharCode(...bytes));
  return {
    originX: 0,
    originY: 0,
    cellSize: 70,
    cols: COLS,
    rows: ROWS,
    visible,
    explored: visible,
    sight: '',
  };
}

const pc = (id: string, fields: Partial<Token>) =>
  token({ id, type: 'PC', visionRadius: 6, ...fields });

/** A fogged board of 30 by 20 squares, all in the players' view. */
function map(tokens: Token[], fields: Partial<MapState> = {}): MapState {
  return {
    id: 'm1',
    originX: 0,
    originY: 0,
    worldWidth: COLS * 70,
    worldHeight: ROWS * 70,
    fogEnabled: true,
    fog: fogOf(() => true),
    tokens,
    walls: [],
    ...fields,
  } as unknown as MapState;
}

const ari = pc('ari', at(15, 10));

describe('besideParty', () => {
  it('puts a new PC on the free square nearest a PC that sees, in its own row first', () => {
    expect(besideParty(map([ari]), {})).toEqual(at(16, 10));
    expect(besideParty(map([ari, token({ id: 'orc', ...at(16, 10) })]), {})).toEqual(at(14, 10));
  });

  it('gives no place without fog of war, before the fog is worked out, and where the GM set the area', () => {
    expect(besideParty(map([ari], { fogEnabled: false }), {})).toBeNull();
    expect(besideParty(map([ari], { fog: null }), {})).toBeNull();
    const pcArea = { x: 700, y: 700, width: 140, height: 140 };
    expect(besideParty(map([ari], { pcArea }), {})).toBeNull();
  });

  it('gives no place while no PC sees, or only one in the corner', () => {
    expect(besideParty(map([{ ...ari, visionRadius: 0 }]), {})).toBeNull();
    expect(besideParty(map([pc('ari', at(2, 1))]), {})).toBeNull();
    // An NPC's vision makes no party.
    expect(besideParty(map([{ ...ari, type: 'NPC' }]), {})).toBeNull();
  });

  it('stays in what the players see now', () => {
    const fog = fogOf((col, row) => col === 13 && row === 10);
    expect(besideParty(map([ari], { fog }), {})).toEqual(at(13, 10));
    // Seen, but more than three squares away.
    const far = fogOf((col, row) => col === 11 && row === 10);
    expect(besideParty(map([ari], { fog: far }), {})).toBeNull();
  });

  it('puts no PC past a wall or a closed door, but through an open one', () => {
    // A wall right of Ari, from top to bottom.
    const side = { x1: 16 * 70, y1: 0, x2: 16 * 70, y2: ROWS * 70 };
    expect(besideParty(map([ari], { walls: [wall({ id: 'w', ...side })] }), {})).toEqual(
      at(14, 10),
    );
    const door = { id: 'd', ...side, kind: 'DOOR' as const };
    expect(besideParty(map([ari], { walls: [wall(door)] }), {})).toEqual(at(14, 10));
    expect(besideParty(map([ari], { walls: [wall({ ...door, doorOpen: true })] }), {})).toEqual(
      at(16, 10),
    );
  });

  it('goes by what the players know: neither an NPC not revealed nor a wall not seen changes the place', () => {
    const orc = token({ id: 'orc', ...at(16, 10), revealed: false });
    const bo = pc('bo', { ...at(0, 0), visionRadius: 0 });
    expect(besideParty(map([ari, orc]), {})).toEqual(at(16, 10));
    expect(arrivals(map([ari, orc]), 'PC', [{}])).toEqual([{ ...at(16, 10), beside: true }]);
    expect(visionPlan(map([ari, orc, bo]), ['bo']).join[0].spot).toEqual(at(16, 10));

    // A wall right of Ari, of which the players know nothing, only the part far below, or the part beside Ari.
    const walls = [wall({ id: 'w', x1: 16 * 70, y1: 0, x2: 16 * 70, y2: ROWS * 70 })];
    const knowing = (knownWalls: Fog['knownWalls']) =>
      besideParty(map([ari], { walls, fog: { ...fogOf(() => true), knownWalls } }), {});
    expect(knowing([])).toEqual(at(16, 10));
    expect(knowing([{ id: 'w', from: 0.8, to: 1 }])).toEqual(at(16, 10));
    expect(knowing([{ id: 'w', from: 0.4, to: 0.7 }])).toEqual(at(14, 10));
  });

  it('takes no account of an NPC that reaches into view from where the players do not see it', () => {
    // The players see up to the right edge of the square right of Ari; an orc off the grid stands across it.
    const fog = fogOf((col) => col <= 16);
    const orcAt = (x: number) => token({ id: 'orc', x, y: at(16, 10).y, revealed: true });
    const beyond = orcAt(17 * 70 + 25);
    expect(besideParty(map([ari, beyond], { fog }), {})).toEqual(at(16, 10));
    const bo = pc('bo', { ...at(0, 0), visionRadius: 0 });
    expect(visionPlan(map([ari, beyond, bo], { fog }), ['bo']).join[0].spot).toEqual(at(16, 10));
    // With its middle in view the players see it, and it takes up room.
    expect(besideParty(map([ari, orcAt(17 * 70 - 25)], { fog }), {})).toEqual(at(14, 10));
  });

  it("goes beside a PC of the same player, else beside the one in the most company, else the next's", () => {
    const bo = pc('bo', { ...at(5, 15), ownerParticipantId: 'p-bo' });
    const cy = pc('cy', at(14, 10));
    const tokens = [bo, ari, cy];
    expect(besideParty(map(tokens), { ownerParticipantId: 'p-bo' })).toEqual(at(6, 15));
    expect(besideParty(map(tokens), { ownerParticipantId: 'p-new' })).toEqual(at(16, 10));
    // No room in view beside Ari and Cy.
    const fog = fogOf((_, row) => row > 13);
    expect(besideParty(map(tokens, { fog }), {})).toEqual(at(6, 15));
  });

  it('finds room for a big PC, all of it in view, free and on the board', () => {
    // 2 by 2 squares: its middle is where four squares meet.
    const spot = besideParty(map([ari]), { size: 2 })!;
    expect(spot.x % 70).toBe(0);
    expect(spot.y % 70).toBe(0);
    expect(Math.abs(spot.x - ari.x) >= 105 || Math.abs(spot.y - ari.y) >= 105).toBe(true);
    // Only one row in view: no room for two.
    expect(besideParty(map([ari], { fog: fogOf((_, row) => row === 10) }), { size: 2 })).toBeNull();
    // In the board's corner nothing goes over its edges.
    const edge = besideParty(map([pc('ari', at(29, 19))]), { size: 2 })!;
    expect(edge.x).toBeLessThanOrEqual(29 * 70);
    expect(edge.y).toBeLessThanOrEqual(19 * 70);
  });

  it('puts it in the middle of a free hex on a hex map, a size 2 where three meet', () => {
    const shape = 'HEX_FLAT';
    const center = hexCenter(shape, hexAt(shape, 1000, 700));
    const host = pc('ari', { x: center.x, y: center.y });
    const hexes = map([host], { gridShape: shape });
    const spot = besideParty(hexes, {})!;
    const hex = hexAt(shape, spot.x, spot.y);
    expect(hexCenter(shape, hex)).toEqual(spot);
    expect(hexSteps(hex, hexAt(shape, host.x, host.y))).toBe(1);
    const orc = token({ id: 'orc', ...spot });
    const hidden = map([host, { ...orc, revealed: false }], { gridShape: shape });
    expect(besideParty(hidden, {})).toEqual(spot);
    expect(besideParty(map([host, orc], { gridShape: shape }), {})).not.toEqual(spot);

    const big = besideParty(hexes, { size: 2 })!;
    expect(hexCenter(shape, hexAt(shape, big.x, big.y))).not.toEqual(big);
  });
});

describe('arrivals', () => {
  it('keeps new PCs in the placement area off every NPC there, revealed or not', () => {
    const orc = token({ id: 'orc', ...at(0, 0), revealed: false });
    expect(arrivals(map([orc]), 'PC', [{}])).toEqual([{ ...at(1, 0), beside: false }]);
  });

  it('puts several PCs beside the party, none on another, and the rest in the corner', () => {
    const fog = fogOf((col, row) => row === 10 && (col === 14 || col === 16));
    expect(arrivals(map([ari], { fog }), 'PC', [{}, {}, {}])).toEqual([
      { ...at(16, 10), beside: true },
      { ...at(14, 10), beside: true },
      { ...at(0, 0), beside: false },
    ]);
  });

  it('puts NPCs in their area, also with a party', () => {
    expect(arrivals(map([ari]), 'NPC', [{}])).toEqual([{ ...at(0, 18), beside: false }]);
  });

  it('puts PCs in the middles of different hexes of the area on a hex map', () => {
    const shape = 'HEX_POINTY';
    const spots = arrivals(map([], { gridShape: shape }), 'PC', [{}, {}, {}]);
    const hexes = spots.map((s) => hexAt(shape, s.x, s.y));
    expect(hexes.map((h) => hexCenter(shape, h))).toEqual(spots.map(({ x, y }) => ({ x, y })));
    expect(new Set(hexes.map((h) => `${h.q},${h.r}`)).size).toBe(3);
  });
});

describe('visionPlan', () => {
  const blind = (id: string, col: number, row: number) =>
    pc(id, { ...at(col, row), visionRadius: 0 });
  const ids = (tokens: Token[]) => tokens.map((t) => t.id);

  it('turns the vision on where they stand while nobody sees yet and all wait in the corner', () => {
    const plan = visionPlan(map([blind('bo', 0, 0), blind('cy', 1, 0)]), ['bo', 'cy']);
    expect(ids(plan.here)).toEqual(['bo', 'cy']);
    expect(plan.join).toEqual([]);
    expect(plan.wait).toEqual([]);
  });

  it('brings those in the corner to the party, each to a place of its own', () => {
    const plan = visionPlan(map([ari, blind('bo', 0, 0), blind('cy', 1, 0), blind('di', 20, 10)]), [
      'bo',
      'cy',
      'di',
    ]);
    expect(ids(plan.here)).toEqual(['di']);
    expect(plan.join.map(({ token: t, spot }) => [t.id, spot])).toEqual([
      ['bo', at(16, 10)],
      ['cy', at(14, 10)],
    ]);
  });

  it('leaves them blind in the corner without a place beside the party', () => {
    const nothing = fogOf(() => false);
    expect(ids(visionPlan(map([ari, blind('bo', 0, 0)], { fog: nothing }), ['bo']).wait)).toEqual([
      'bo',
    ]);
    // Di sees as of now, but what is not known yet.
    const plan = visionPlan(map([blind('di', 20, 10), blind('bo', 0, 0)]), ['di', 'bo']);
    expect(ids(plan.here)).toEqual(['di']);
    expect(ids(plan.wait)).toEqual(['bo']);
  });

  it("leaves the PCs of a map with the GM's own area where they are", () => {
    const pcArea = { x: 0, y: 0, width: 560, height: 140 };
    const plan = visionPlan(map([ari, blind('bo', 0, 0)], { pcArea }), ['bo']);
    expect(ids(plan.here)).toEqual(['bo']);
  });

  it('says beforehand what it means where the PC stands', () => {
    const bo = blind('bo', 0, 0);
    expect(visionPlace(map([bo]), 'bo')).toBe('CORNER');
    expect(visionPlace(map([bo, ari]), 'bo')).toBe('PARTY');
    expect(visionPlace(map([bo, ari]), 'ari')).toBeNull();
    expect(visionPlace(map([bo], { fogEnabled: false }), 'bo')).toBeNull();
    expect(visionPlace(null, 'bo')).toBeNull();
  });

  it('counts a PC that sees from the corner as no party', () => {
    const inCorner = pc('eve', at(3, 0));
    expect(inDefaultCorner(map([]), inCorner)).toBe(true);
    expect(partyOf(map([inCorner, ari])).map((t) => t.id)).toEqual(['ari']);
  });
});

describe('namesText', () => {
  it('names one, two and more', () => {
    expect(namesText(['Ari'])).toBe('Ari');
    expect(namesText(['Ari', 'Bo'])).toBe('Ari and Bo');
    expect(namesText(['Ari', 'Bo', 'Cy'])).toBe('Ari, Bo and Cy');
  });
});
