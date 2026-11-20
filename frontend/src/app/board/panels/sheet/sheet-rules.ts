import { HitLocation, HitLocationTable, HitPoints, Token } from '../../../core/models';

/** The lowest current HP a hit location (or Total HP) may have. */
export const MIN_CURRENT_HP = -999;

/** The GM sees every sheet; a player those of the PCs they control. */
export function canSeeSheet(
  token: Token,
  isGm: boolean,
  selfId: string | null | undefined,
): boolean {
  return (
    isGm ||
    (token.type === 'PC' && !!token.ownerParticipantId && token.ownerParticipantId === selfId)
  );
}

/** The campaign has armor points: per hit location when it uses them, else for Total HP. */
export function armorUsed(hp: HitPoints): boolean {
  return hp.enabled && !!hp.armorEnabled;
}

/** The hit locations of a table gear can cover; none when the campaign does not use them. */
export function gearLocationsOf(hp: HitPoints, table: HitLocationTable | null): HitLocation[] {
  return hp.enabled && hp.hitLocationsUsed
    ? (table?.locations ?? []).filter((l) => l.id && l.number !== null)
    : [];
}
