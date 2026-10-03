import { Injectable } from '@angular/core';
import { Role } from './models';

export interface RememberedParticipant {
  rejoinKey: string;
  displayName: string;
  role: Role;
}

const STORAGE_KEY = 'rrpg.rejoin';

/**
 * Remembers, per join code, who this browser was in a game: the participant's secret key and name. Joining again
 * with the same code then gives back the same player with the same PC tokens, even after pressing Leave or
 * clearing the login cookie. Lives in localStorage, so it survives closing the browser.
 */
@Injectable({ providedIn: 'root' })
export class RejoinKeysService {
  get(joinCode: string): RememberedParticipant | null {
    return this.load()[normalize(joinCode)] ?? null;
  }

  remember(joinCode: string, participant: RememberedParticipant): void {
    const all = this.load();
    all[normalize(joinCode)] = participant;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
    } catch {
      // Storage may be full or blocked; the game still works, the player just cannot rejoin automatically.
    }
  }

  private load(): Record<string, RememberedParticipant> {
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
      return parsed && typeof parsed === 'object'
        ? (parsed as Record<string, RememberedParticipant>)
        : {};
    } catch {
      return {};
    }
  }
}

function normalize(joinCode: string): string {
  return joinCode.trim().toUpperCase();
}
