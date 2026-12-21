import { Injectable, signal } from '@angular/core';
import { readJson, writeJson } from '../core/storage';

/** The steps of the Getting started card the GM can skip as not needed in this game, besides the last one's players. */
export type SkippableStep = 'map' | 'npcs';

/** What the Getting started card remembers of a campaign, in this browser. */
export interface GettingStartedRecord {
  /** The steps skipped as not needed in this game. */
  skipped: SkippableStep[];
  /** The players skipped in the last step (they play no PC): those waiting for a PC when Skip was pressed. */
  skippedPlayers: string[];
  /** Whether Ready for players was pressed, or players have joined: the steps for inviting them are shown. */
  ready: boolean;
  /** Whether Try it on my own is unfolded. */
  exploreOpen: boolean;
  /** Whether this campaign has been shown in the player view, in any way. */
  triedPlayerView: boolean;
  /** Whether every step of the game has been done or skipped: the card no longer opens by itself. */
  allSet: boolean;
}

const NOTHING_YET: GettingStartedRecord = {
  skipped: [],
  skippedPlayers: [],
  ready: false,
  exploreOpen: false,
  triedPlayerView: false,
  allSet: false,
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

/** What was kept, field by field: a field missing or of another shape (an older version, edited by hand) is not kept. */
export function recordOf(value: Record<string, unknown>): GettingStartedRecord {
  const flag = (name: keyof GettingStartedRecord) => value[name] === true;
  return {
    skipped: strings(value['skipped']).filter(
      (s): s is SkippableStep => s === 'map' || s === 'npcs',
    ),
    skippedPlayers: strings(value['skippedPlayers']),
    ready: flag('ready'),
    exploreOpen: flag('exploreOpen'),
    triedPlayerView: flag('triedPlayerView'),
    allSet: flag('allSet'),
  };
}

/**
 * What the Getting started card remembers of the campaign shown, in this browser (per campaign, by its session id):
 * the steps skipped, whether the steps for inviting players are shown, Try it on my own unfolded, whether the player
 * view has been tried, and whether every step was done. The board page opens it for the campaign and notes the player
 * view, also while the card is not shown (it is hidden in the player view); the card reads and changes the rest.
 * Without storage it is kept for the page's life only.
 */
@Injectable({ providedIn: 'root' })
export class GettingStartedMemory {
  private key: string | null = null;
  private readonly kept = signal<GettingStartedRecord>(NOTHING_YET);
  private readonly allSetOnOpening = signal(false);

  /** What is remembered of the campaign shown. */
  readonly record = this.kept.asReadonly();
  /** Whether every step was done when the campaign's board was opened: the card then does not open by itself. */
  readonly allSetWhenOpened = this.allSetOnOpening.asReadonly();

  /** Reads what is remembered of a campaign, as its board is opened. */
  open(sessionId: string): void {
    this.key = `rrpg.gettingStarted.${sessionId}`;
    this.kept.set(recordOf(readJson(this.key, isObject, {})));
    this.allSetOnOpening.set(this.kept().allSet);
  }

  /** Changes what is remembered of the campaign shown. */
  update(change: Partial<GettingStartedRecord>): void {
    const record = { ...this.kept(), ...change };
    this.kept.set(record);
    if (this.key) {
      writeJson(this.key, record);
    }
  }
}
