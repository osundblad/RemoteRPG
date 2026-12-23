import { Injectable } from '@angular/core';
import { Role } from './models';
import { isRecord } from './plain-values';
import { readJson, writeJson } from './storage';

export interface RememberedParticipant {
  rejoinKey: string;
  displayName: string;
  role: Role;
  /** The campaign, so that leaving it forgets the key; missing in what older versions kept. */
  sessionId?: string;
}

const STORAGE_KEY = 'rrpg.rejoin';

/**
 * Remembers, per join code, who this browser was in a game: the participant's secret key and name. Joining again
 * with the same code then gives back the same player with the same PC tokens, after closing the browser or clearing
 * the login cookie. Lives in localStorage, so it survives closing the browser. Forget me on this computer forgets it (see
 * {@link forgetSession}): on a shared computer the next person who types the code must not become this player.
 */
@Injectable({ providedIn: 'root' })
export class RejoinKeysService {
  get(joinCode: string): RememberedParticipant | null {
    const remembered = this.load()[normalize(joinCode)];
    return isRemembered(remembered) ? remembered : null;
  }

  /** Storage may be full or blocked; the game still works, the player just cannot rejoin automatically. */
  remember(joinCode: string, participant: RememberedParticipant): void {
    writeJson(STORAGE_KEY, { ...this.load(), [normalize(joinCode)]: participant });
  }

  /** Forgets who this browser was in the campaign: after Leave, typing its code joins as somebody new. */
  forgetSession(sessionId: string): void {
    const kept = Object.fromEntries(
      Object.entries(this.load()).filter(
        ([, remembered]) => !(isRecord(remembered) && remembered['sessionId'] === sessionId),
      ),
    );
    writeJson(STORAGE_KEY, kept);
  }

  private load(): Record<string, unknown> {
    return readJson(STORAGE_KEY, isRecord, {});
  }
}

function normalize(joinCode: string): string {
  return joinCode.trim().toUpperCase();
}

/** Whether a remembered entry is whole: one edited by hand or from an older version may not be. */
function isRemembered(value: unknown): value is RememberedParticipant {
  return (
    isRecord(value) &&
    typeof value['rejoinKey'] === 'string' &&
    typeof value['displayName'] === 'string' &&
    (value['role'] === 'GM' || value['role'] === 'PLAYER')
  );
}
