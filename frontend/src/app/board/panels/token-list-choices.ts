import { Injectable, signal } from '@angular/core';

/** Which NPCs the GM has listed: all, or only those shown to the players, or only those hidden from them. */
export type NpcFilter = 'all' | 'revealed' | 'hidden';

/** The experience added in a skill, by token, since the skill was chosen. */
export interface GainedExperience {
  /** The skill's name in lower case, or null before any is chosen. */
  skill: string | null;
  byToken: ReadonlyMap<string, number>;
}

export const NONE_GAINED: GainedExperience = { skill: null, byToken: new Map() };

/** What a viewer has chosen to see in the PC/NPC list of a campaign. */
export class TokenListChoices {
  /** GM only: which NPCs are listed. */
  readonly npcFilter = signal<NpcFilter>('all');
  /** What is typed in the search for a stat or skill to show. */
  readonly sheetQuery = signal('');
  readonly gained = signal<GainedExperience>(NONE_GAINED);
}

/**
 * Keeps what each viewer has chosen in the PC/NPC list while another section or page is shown. Only in memory, so a
 * reload starts over: a filter forgotten since the last session would look like missing NPCs.
 */
@Injectable({ providedIn: 'root' })
export class KeptTokenListChoices {
  private readonly kept = new Map<string, TokenListChoices>();

  /** The choices of a participant, whose id is of one person in one campaign; of nobody yet (null), new ones. */
  of(participantId: string | null): TokenListChoices {
    if (participantId === null) {
      return new TokenListChoices();
    }
    let choices = this.kept.get(participantId);
    if (!choices) {
      choices = new TokenListChoices();
      this.kept.set(participantId, choices);
    }
    return choices;
  }
}
