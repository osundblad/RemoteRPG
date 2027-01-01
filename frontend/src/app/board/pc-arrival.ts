import { hexAt, hexCenter, hexCorners, hexesWithin, hexFootprint, isHexes } from '../core/hexes';
import { MapState, Token, TokenType, Wall } from '../core/models';
import { footprintCenters, footprintSquares, sizeOf } from '../core/token-size';
import { blocksView, knownStretches, stopsTokens, straightWalls } from '../core/walls';
import { SQUARE_PX } from './board-growth';
import { FogMask } from './fog-mask';
import { Spot } from './free-spots';
import {
  areaHexSpots,
  areaSpots,
  defaultAreas,
  placementAreas,
  tokenFootprint,
  tokenKind,
  tokenRect,
} from './placement-areas';
import { boardRect, contains, containsPoint, overlaps, Rect } from './rect';
import { firstWallHit } from './wall-stop';

/**
 * Where new PCs arrive on a map with fog of war, and what turning on a PC's vision does while it still waits in the
 * corner. A PC sees nothing until the GM turns its vision on, and then it explores, for good, what is around it. So new
 * PCs go beside the party, where that gives nothing away; the corner is for a map where nobody sees yet, and a
 * placement area the GM set is always kept to.
 */

/** How far from a PC of the party a new one arrives at most, in squares (or hexes) between them and including its own. */
export const BESIDE_SQUARES = 3;
/** Within how many squares of a PC the others count as the company it keeps. */
const COMPANY_SQUARES = 5;

/** A PC or NPC to place: its size, and who controls it. */
export interface Newcomer {
  size?: number | null;
  ownerParticipantId?: string | null;
}

/** Where a new PC or NPC goes, and whether that is beside the party rather than in its placement area. */
export interface Arrival extends Spot {
  beside: boolean;
}

/** What takes up room: a token of the map, or one placed just now, which is no more than its place and size. */
export type Standing = Pick<Token, 'x' | 'y' | 'size'> & Partial<Pick<Token, 'type' | 'revealed'>>;

/** Whether new PCs are put in the corner a map starts with, as the GM set no area of their own for them. */
function hasDefaultCorner(map: MapState): boolean {
  return !map.pcArea;
}

/** Whether the token still stands where the map puts new PCs until the GM sets another area. */
export function inDefaultCorner(map: MapState, token: Pick<Token, 'x' | 'y'>): boolean {
  return hasDefaultCorner(map) && containsPoint(defaultAreas(map).pc, token);
}

/** The PCs that see and are where the game is: not those whose vision was turned on in the corner. */
export function partyOf(map: MapState): Token[] {
  return map.tokens.filter(
    (t) => t.type === 'PC' && t.visionRadius > 0 && !inDefaultCorner(map, t),
  );
}

/**
 * Where new PCs or NPCs go on the map, from what this browser knows of it: PCs beside the party on a map with fog of
 * war ({@link besideParty}), unless the GM set the area for them; the others, and those with no place there, on the free
 * places of their placement area. {@code standing}: what stands there, the map's tokens and any placed before these.
 */
export function arrivals(
  map: MapState,
  type: TokenType,
  newcomers: readonly Newcomer[],
  standing: readonly Standing[] = map.tokens,
): Arrival[] {
  const taken = [...standing];
  const beside = newcomers.map((newcomer) => {
    const spot = type === 'PC' ? besideParty(map, newcomer, taken) : null;
    if (spot) {
      taken.push({ ...spot, size: newcomer.size ?? undefined });
    }
    return spot;
  });
  const rest = newcomers.filter((_, i) => !beside[i]);
  const area = placementAreas(map)[tokenKind(type)];
  const inArea = isHexes(map.gridShape)
    ? areaHexSpots(
        area,
        map,
        rest.map((n) => n.size ?? 1),
        taken,
        map.gridShape,
      )
    : areaSpots(
        area,
        map,
        rest.map((n) => tokenFootprint(n.size)),
        taken.map(tokenRect),
      );
  let next = 0;
  return beside.map((spot) =>
    spot ? { ...spot, beside: true } : { ...inArea[next++], beside: false },
  );
}

/**
 * The free place nearest a PC of the party for a new one, at most {@link BESIDE_SQUARES} away: wholly in what the
 * players see now, with no wall or closed door between the two. Beside a PC of the same player first, then beside the
 * one with the most others around it. Null without fog of war, where the GM set the PCs' area, while nobody sees, and
 * when there is no such place.
 *
 * The players see where a PC lands, so for the GM too the place is chosen by what the players know: NPCs they do not
 * see now and walls not seen yet count for nothing, and a PC may land on such an NPC.
 */
export function besideParty(
  map: MapState,
  newcomer: Newcomer,
  standing: readonly Standing[] = map.tokens,
): Spot | null {
  if (!map.fogEnabled || !map.fog || !hasDefaultCorner(map)) {
    return null;
  }
  const party = partyOf(map);
  if (!party.length) {
    return null;
  }
  const company = (pc: Token) =>
    party.filter((o) => Math.hypot(o.x - pc.x, o.y - pc.y) <= COMPANY_SQUARES * SQUARE_PX).length;
  const own = (pc: Token) =>
    !!newcomer.ownerParticipantId && pc.ownerParticipantId === newcomer.ownerParticipantId ? 1 : 0;
  const hosts = party
    .map((pc) => ({ pc, own: own(pc), company: company(pc) }))
    .sort((a, b) => b.own - a.own || b.company - a.company);
  const mask = new FogMask(map.fog);
  const blocking = map.walls.filter((w) => stopsTokens(w) || blocksView(w));
  // A player has no others than the known ones.
  const walls = map.fog.knownWalls
    ? knownStretches(blocking, map.fog.knownWalls)
    : straightWalls(blocking);
  const shown = standing.filter((t) => t.type !== 'NPC' || seenByPlayers(t, map, mask));
  const size = newcomer.size ?? 1;
  for (const { pc } of hosts) {
    const place = placesAround(map, pc, size, shown).find(({ middles }) =>
      middles.every((m) => mask.isVisibleAt(m.x, m.y) && !wallBetween(pc, m, walls)),
    );
    if (place) {
      return place.spot;
    }
  }
  return null;
}

/** Whether the players see an NPC, as the server has it: revealed, with the middle of a square or hex it takes in view. */
function seenByPlayers(npc: Standing, map: MapState, mask: FogMask): boolean {
  return (
    !!npc.revealed &&
    footprintCenters(npc.x, npc.y, sizeOf(npc), SQUARE_PX, map.gridShape).some((p) =>
      mask.isVisibleAt(p.x, p.y),
    )
  );
}

function wallBetween(from: Spot, to: Spot, walls: readonly Wall[]): boolean {
  return firstWallHit(from, to, walls) >= 0;
}

/** A free place for a token: where its center goes, and the middles of the squares or hexes it takes there. */
interface Place {
  spot: Spot;
  middles: Spot[];
}

/** The free places on the board for a token of this size around a PC, nearest first, its own row before the others. */
function placesAround(
  map: MapState,
  pc: Token,
  size: number,
  standing: readonly Standing[],
): Place[] {
  // From edge to edge rather than middle to middle, so there is as much room around big ones.
  const reach =
    BESIDE_SQUARES + (footprintSquares(size) - 1) / 2 + (footprintSquares(sizeOf(pc)) - 1) / 2;
  const places = isHexes(map.gridShape)
    ? hexPlaces(map, pc, size, standing, Math.ceil(reach))
    : squarePlaces(map, pc, size, standing, reach);
  // Below before above, as a token's name sits under it; then right before left.
  const key = ({ spot }: Place) => {
    const [dx, dy] = [spot.x - pc.x, spot.y - pc.y];
    return [Math.round(Math.hypot(dx, dy)), Math.abs(dy), dy < 0 ? 1 : 0, dx < 0 ? 1 : 0];
  };
  return places
    .map((place) => ({ place, key: key(place) }))
    .sort((a, b) => {
      const i = a.key.findIndex((v, n) => v !== b.key[n]);
      return i < 0 ? 0 : a.key[i] - b.key[i];
    })
    .map(({ place }) => place);
}

function squarePlaces(
  map: MapState,
  pc: Token,
  size: number,
  standing: readonly Standing[],
  reach: number,
): Place[] {
  const across = footprintSquares(size);
  const width = across * SQUARE_PX;
  const board = boardRect(map);
  const occupied = standing.map(tokenRect);
  const places: Place[] = [];
  const first = (at: number, origin: number) =>
    Math.floor((at - reach * SQUARE_PX - width / 2 - origin) / SQUARE_PX);
  const steps = Math.ceil(2 * reach) + 2;
  const [col, row] = [first(pc.x, map.originX), first(pc.y, map.originY)];
  for (let r = row; r <= row + steps; r++) {
    for (let c = col; c <= col + steps; c++) {
      const rect: Rect = {
        x: map.originX + c * SQUARE_PX,
        y: map.originY + r * SQUARE_PX,
        width,
        height: width,
      };
      const spot = { x: rect.x + width / 2, y: rect.y + width / 2 };
      const away = Math.max(Math.abs(spot.x - pc.x), Math.abs(spot.y - pc.y)) / SQUARE_PX;
      if (
        away <= reach &&
        contains(board, rect) &&
        occupied.every((taken) => !overlaps(taken, rect))
      ) {
        const middles = Array.from({ length: across * across }, (_, i) => ({
          x: rect.x + ((i % across) + 0.5) * SQUARE_PX,
          y: rect.y + (Math.floor(i / across) + 0.5) * SQUARE_PX,
        }));
        places.push({ spot, middles });
      }
    }
  }
  return places;
}

function hexPlaces(
  map: MapState,
  pc: Token,
  size: number,
  standing: readonly Standing[],
  reach: number,
): Place[] {
  const shape = map.gridShape!;
  const board = boardRect(map);
  const key = (hex: { q: number; r: number }) => `${hex.q},${hex.r}`;
  const taken = new Set(standing.flatMap((t) => hexFootprint(shape, t.x, t.y, sizeOf(t)).map(key)));
  const near = hexesWithin(hexAt(shape, pc.x, pc.y), reach);
  // One an even number of hexes across goes where three of them meet, any other in the middle of one.
  const spots =
    footprintSquares(size) % 2 === 0
      ? [
          ...new Map(
            near.flatMap((hex) => hexCorners(shape, hex)).map((p) => [`${p.x},${p.y}`, p] as const),
          ).values(),
        ]
      : near.map((hex) => hexCenter(shape, hex));
  return spots.flatMap((p) => {
    const hexes = hexFootprint(shape, p.x, p.y, size);
    const middles = hexes.map((hex) => ({ ...hexCenter(shape, hex) }));
    const free = hexes.every((hex) => !taken.has(key(hex)));
    return free && middles.every((m) => containsPoint(board, m))
      ? [{ spot: { x: p.x, y: p.y }, middles }]
      : [];
  });
}

/** What turning on the vision of some PCs does: which see from where they stand, which move first, which wait. */
export interface VisionPlan {
  /** Their vision is turned on where they stand. */
  here: Token[];
  /** Waiting in the corner while the party is elsewhere: moved beside it first. */
  join: { token: Token; spot: Spot }[];
  /** Waiting in the corner with no place beside the party yet: left there, seeing nothing. */
  wait: Token[];
}

/**
 * What turning on the vision of these PCs is to do on a map: a PC in the corner explores the corner, so while the party
 * is elsewhere it goes there first, or stays blind when there is no place for it. Those turned on elsewhere in the same
 * go count as the party too, but what they see is not known yet, so PCs in the corner wait for the next time.
 */
export function visionPlan(map: MapState, ids: readonly string[]): VisionPlan {
  const chosen = map.tokens.filter((t) => t.type === 'PC' && ids.includes(t.id));
  const cornered = map.fogEnabled ? chosen.filter((t) => inDefaultCorner(map, t)) : [];
  const elsewhere = chosen.filter((t) => !cornered.includes(t));
  if (!partyOf(map).length && !elsewhere.length) {
    return { here: chosen, join: [], wait: [] };
  }
  const plan: VisionPlan = { here: elsewhere, join: [], wait: [] };
  const standing: Standing[] = [...map.tokens];
  for (const token of cornered) {
    const spot = besideParty(map, token, standing);
    if (spot) {
      plan.join.push({ token, spot });
      standing.push({ ...spot, size: token.size });
    } else {
      plan.wait.push(token);
    }
  }
  return plan;
}

/**
 * What turning on a PC's vision means where it stands: 'PARTY', it goes to the party first; 'CORNER', nobody sees yet,
 * and the players would explore the corner; null for anywhere else.
 */
export function visionPlace(map: MapState | null, tokenId: string): 'PARTY' | 'CORNER' | null {
  const token = map?.tokens.find((t) => t.id === tokenId);
  if (!map?.fogEnabled || !token || !inDefaultCorner(map, token)) {
    return null;
  }
  return partyOf(map).length ? 'PARTY' : 'CORNER';
}

/** Names in a sentence: "Ari", "Ari and Bo", "Ari, Bo and Cy". */
export function namesText(names: readonly string[]): string {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}
