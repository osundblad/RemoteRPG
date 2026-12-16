import { SessionSettings } from './models';

/**
 * Which PCs the players may move: none (the GM has paused their moves, for a break or between sessions), their own,
 * or all of them. Kept as two settings, so letting them move again gives back Own or All as it was.
 */
export type PcMoves = 'NONE' | 'OWN' | 'ALL';

/** The player rules the top bar shows: which PCs players move, whether they add PCs, whether they draw. */
export type PlayerRules = Pick<
  SessionSettings,
  'playersMoveAnyPc' | 'playersAddTokens' | 'playersDraw' | 'playersFrozen'
>;

/** Which PCs the players may move under the rules. */
export function pcMovesOf(rules: PlayerRules): PcMoves {
  if (rules.playersFrozen) {
    return 'NONE';
  }
  return rules.playersMoveAnyPc ? 'ALL' : 'OWN';
}

/**
 * The change of settings that gives {@code moves}. None pauses the moves and keeps whether all PCs move, so that
 * letting the players move again gives that back.
 */
export function pcMovesChange(moves: PcMoves): Partial<SessionSettings> {
  return moves === 'NONE'
    ? { playersFrozen: true }
    : { playersFrozen: false, playersMoveAnyPc: moves === 'ALL' };
}

/** Whether the players may add PCs now: when the GM lets them, and not while their moves are paused. */
export function playersMayAdd(rules: PlayerRules | null | undefined): boolean {
  return !!rules?.playersAddTokens && !rules.playersFrozen;
}

/** The sentence telling what players may do about moving PCs, for the top bar's popover. */
export function movesSentence(moves: PcMoves): string {
  switch (moves) {
    case 'NONE':
      return "Paused: players can't move, turn, light or add PCs, or move objects";
    case 'OWN':
      return 'Players move their own PCs';
    case 'ALL':
      return 'Players move all PCs';
  }
}

/** The sentence telling whether players may add PCs. */
export function addSentence(rules: PlayerRules): string {
  if (!rules.playersAddTokens) {
    return "Players can't add PCs";
  }
  return rules.playersFrozen
    ? 'Players can add their own PCs once their moves are back'
    : 'Players can add their own PCs';
}

/** The sentence telling whether players may draw. */
export function drawSentence(rules: PlayerRules): string {
  return rules.playersDraw ? 'Players can draw on the maps' : "Players can't draw";
}

/**
 * What changed for the players between two sets of rules, as the words after "The GM" (or "You"), e.g. "paused the
 * players' moves and turned drawing off"; null when nothing did, such as a rule turned off and on again.
 */
export function rulesChangeText(before: PlayerRules, after: PlayerRules): string | null {
  const parts: string[] = [];
  const from = pcMovesOf(before);
  const to = pcMovesOf(after);
  if (from !== to) {
    if (to === 'NONE') {
      parts.push("paused the players' moves");
    } else if (to === 'ALL') {
      parts.push(from === 'NONE' ? 'let players move again, all PCs' : 'let players move all PCs');
    } else {
      parts.push(
        from === 'NONE'
          ? 'let players move their own PCs again'
          : 'let players move only their own PCs',
      );
    }
  }
  if (!!before.playersAddTokens !== !!after.playersAddTokens) {
    parts.push(after.playersAddTokens ? 'let players add PCs' : 'turned adding PCs off');
  }
  if (!!before.playersDraw !== !!after.playersDraw) {
    parts.push(after.playersDraw ? 'let players draw' : 'turned drawing off');
  }
  if (!parts.length) {
    return null;
  }
  return parts.length === 1
    ? parts[0]
    : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/**
 * The change of settings that puts the player rules back as {@code before} where {@code after} differs: the Undo of a
 * GM's change.
 */
export function rulesUndo(before: PlayerRules, after: PlayerRules): Partial<SessionSettings> {
  const back: Partial<SessionSettings> = {};
  if (!!before.playersFrozen !== !!after.playersFrozen) {
    back.playersFrozen = !!before.playersFrozen;
  }
  if (before.playersMoveAnyPc !== after.playersMoveAnyPc) {
    back.playersMoveAnyPc = before.playersMoveAnyPc;
  }
  if (before.playersAddTokens !== after.playersAddTokens) {
    back.playersAddTokens = before.playersAddTokens;
  }
  if (before.playersDraw !== after.playersDraw) {
    back.playersDraw = before.playersDraw;
  }
  return back;
}

/** Only the player rules of the settings, to compare two of them. */
export function playerRulesOf(settings: SessionSettings): PlayerRules {
  return {
    playersMoveAnyPc: settings.playersMoveAnyPc,
    playersAddTokens: settings.playersAddTokens,
    playersDraw: settings.playersDraw,
    playersFrozen: !!settings.playersFrozen,
  };
}
