import { CampaignState, Token } from '../core/models';

/** A badge on a token: a state it is in, and the turns it has left (null: until cleared, or the viewer is not told). */
export interface StateBadge {
  state: CampaignState;
  turnsLeft: number | null;
}

/** The campaign's states by id: made once each time the board is drawn, and shared by all its tokens. */
export function statesById(
  states: readonly CampaignState[],
): ReadonlyMap<string | null, CampaignState> {
  return new Map(states.map((s) => [s.id, s]));
}

/**
 * The badges a token shows: its states in the order it got them, those the campaign no longer has left out; none on
 * a map that does not show states. {@code showTurns} false leaves out how many turns they have left.
 */
export function stateBadges(
  token: Token,
  byId: ReadonlyMap<string | null, CampaignState>,
  statesEnabled: boolean,
  showTurns: boolean,
): StateBadge[] {
  if (!statesEnabled) {
    return [];
  }
  return token.states
    .map((s) => ({ state: byId.get(s.stateId), turnsLeft: showTurns ? s.turnsLeft : null }))
    .filter((s): s is StateBadge => !!s.state);
}

/** What the badges look like, so they are only made again when that changes. */
export function stateBadgesSignature(badges: readonly StateBadge[]): string {
  return badges.map((s) => `${s.state.icon}:${s.turnsLeft ?? ''}`).join(',');
}
