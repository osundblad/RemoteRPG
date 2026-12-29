import { TravelMap, TravelParty, TravelSite } from '../core/models';
import { heightOf, PLAIN, NO_VEGETATION, TERRAINS, UNEXPLORED, VEGETATIONS } from './land-kinds';
import { HexLand, Land } from './land';

/** What there is to say of a hex of a travel map, to whoever has the map as it is here. */
export interface HexFacts {
  readonly hex: number;
  /** What is in it, as "Hills, conifer forest"; null for a hex the viewer does not know. */
  readonly land: string | null;
  /** How high it is, as "1,500 m"; null for a hex the viewer does not know. */
  readonly height: string | null;
  /** Whether the players have explored it. */
  readonly explored: boolean;
  /** Its site, if the viewer knows of one. */
  readonly site: TravelSite | null;
  /** The parties in it the viewer knows of. */
  readonly parties: readonly TravelParty[];
}

export function hexFacts(travel: TravelMap, hex: number): HexFacts {
  const land = Land.of(travel);
  const here = land.at(hex);
  const known = here.terrain !== UNEXPLORED;
  return {
    hex,
    land: known ? landText(here) : null,
    height: known ? `${heightOf(here).toLocaleString('en-US')} m` : null,
    explored: land.isExplored(hex),
    site: travel.sites.find((site) => site.hex === hex) ?? null,
    parties: travel.parties.filter((party) => party.hex === hex),
  };
}

/** The land in words: a plain by what grows there alone. */
export function landText({ terrain, vegetation }: HexLand): string {
  const ground = TERRAINS.find((t) => t.code === terrain)?.name ?? '';
  const growing = VEGETATIONS.find((v) => v.code === vegetation)?.name ?? '';
  return vegetation === NO_VEGETATION
    ? ground
    : terrain === PLAIN
      ? growing
      : `${ground}, ${growing.toLowerCase()}`;
}
