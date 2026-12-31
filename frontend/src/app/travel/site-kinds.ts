import { SiteType } from '../core/models';
import { IconName } from '../ui/icons';

/** A kind of site to choose, and its sign on the map. */
export interface SiteKind {
  readonly type: SiteType;
  readonly name: string;
  readonly icon: IconName;
}

export const SITE_KINDS: readonly SiteKind[] = [
  { type: 'CITY', name: 'City', icon: 'site-city' },
  { type: 'TOWN', name: 'Town', icon: 'site-town' },
  { type: 'VILLAGE', name: 'Village', icon: 'site-village' },
  { type: 'CASTLE', name: 'Castle', icon: 'site-castle' },
  { type: 'TEMPLE', name: 'Temple', icon: 'site-temple' },
  { type: 'RUIN', name: 'Ruin', icon: 'site-ruin' },
  { type: 'CAVE', name: 'Cave', icon: 'site-cave' },
  { type: 'DUNGEON', name: 'Dungeon', icon: 'site-dungeon' },
  { type: 'TOWER', name: 'Tower', icon: 'site-tower' },
  { type: 'CAMP', name: 'Camp', icon: 'site-camp' },
  { type: 'PORT', name: 'Port', icon: 'site-port' },
  { type: 'SHIPWRECK', name: 'Shipwreck', icon: 'site-shipwreck' },
  { type: 'LANDMARK', name: 'Landmark', icon: 'site-landmark' },
];

export function siteKind(type: SiteType): SiteKind {
  return SITE_KINDS.find((kind) => kind.type === type) ?? SITE_KINDS[SITE_KINDS.length - 1];
}

/** What a site is called: its name, or what it is while the GM has not named it. */
export function siteName(site: { name: string; type: SiteType }): string {
  return site.name.trim() || siteKind(site.type).name;
}
