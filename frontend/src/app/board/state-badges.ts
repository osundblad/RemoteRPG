import { CampaignState, Token, Wound, WoundLevel } from '../core/models';
import { IconName, stateIcon } from '../ui/icons';

/** The name the server gives the wound of Total HP, which it lists before the hit locations' wounds. */
export const TOTAL_HP = 'Total HP';

/** The blood drop of each wound level, fuller the more HP is lost. */
export const WOUND_ICONS: Record<WoundLevel, IconName> = {
  LIGHT: 'state-bleeding',
  WOUNDED: 'blood-drop-half',
  HEAVY: 'blood-drop-most',
  DOWN: 'blood-drop-full',
};

/** How badly a location (or Total HP) is hurt. */
export function woundLevel(w: Wound): WoundLevel {
  return w.down ? 'DOWN' : (w.level ?? 'LIGHT');
}

/**
 * The token's Total HP wound, while the campaign tracks hit points with Total HP and it has lost some; null else. The
 * server lists it first, so a hit location of the same name is not taken for it.
 */
export function totalHpWound(token: Token, totalHpShown: boolean): Wound | null {
  const first = totalHpShown ? token.wounds?.[0] : undefined;
  return first?.name === TOTAL_HP ? first : null;
}

/**
 * A badge on a token: its Total HP wound, or a state it is in with the turns it has left (null: until cleared, or the
 * viewer is not told). {@code key} tells the badges apart: "wound", or the state's id.
 */
export type TokenBadge =
  { key: 'wound'; wound: Wound } | { key: string; state: CampaignState; turnsLeft: number | null };

/** The key of the Total HP wound's badge. */
export const WOUND_BADGE = 'wound';

/** The icon a badge shows. */
export function badgeIcon(badge: TokenBadge): IconName {
  return 'wound' in badge ? WOUND_ICONS[woundLevel(badge.wound)] : stateIcon(badge.state.icon);
}

/**
 * The badges a token shows: its Total HP wound first (see {@link totalHpWound}), then its states in the campaign's
 * order, those the campaign no longer has left out; no states on a map that does not show them. {@code showTurns}
 * false leaves out how many turns they have left.
 */
export function tokenBadges(
  token: Token,
  campaignStates: readonly CampaignState[],
  statesEnabled: boolean,
  showTurns: boolean,
  totalHpShown: boolean,
): TokenBadge[] {
  const wound = totalHpWound(token, totalHpShown);
  const badges: TokenBadge[] = wound ? [{ key: WOUND_BADGE, wound }] : [];
  if (!statesEnabled) {
    return badges;
  }
  const own = new Map(token.states.map((s) => [s.stateId, s]));
  for (const state of campaignStates) {
    const mine = state.id ? own.get(state.id) : undefined;
    if (state.id && mine) {
      badges.push({ key: state.id, state, turnsLeft: showTurns ? mine.turnsLeft : null });
    }
  }
  return badges;
}

/** What the badges look like, so they are only made again when that changes. */
export function badgesSignature(badges: readonly TokenBadge[]): string {
  return badges
    .map((b) => ('wound' in b ? badgeIcon(b) : `${b.key}:${b.state.icon}:${b.turnsLeft ?? ''}`))
    .join(',');
}
