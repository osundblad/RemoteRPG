import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../api.service';
import { RejoinKeysService } from '../rejoin-keys.service';
import {
  CampaignSkill,
  CampaignStat,
  StatModifierStyle,
  DerivedValue,
  SheetField,
  Gear,
  CampaignState,
  HitPoints,
  Participant,
  Role,
  SessionSettings,
  SheetLayouts,
  SheetLayoutSource,
} from '../models';
import { BoardStore } from '../board.store';

/**
 * The campaign's rules, name, states, hit points, stats, skills and gear, and its people: roles, owner,
 * members, the join code and rejoin links.
 */
@Injectable({ providedIn: 'root' })
export class CampaignCommands {
  private readonly store = inject(BoardStore);
  private readonly api = inject(ApiService);
  private readonly rejoinKeys = inject(RejoinKeysService);

  /**
   * GM: changes the campaign rules given, keeping the rest. Only what changes is sent, so a second change made before
   * the first has come back cannot put the first one back.
   */
  updateSettings(change: Partial<SessionSettings>): void {
    this.store.send('settings', change);
  }

  /** GM: renames the campaign. Rejects with the server's error when the name is not accepted. */
  async renameCampaign(name: string): Promise<void> {
    const saved = await firstValueFrom(this.api.renameSession(this.store.requireSessionId(), name));
    this.store.campaignRenamed(saved.name);
  }

  /** GM: saves the campaign's list of states. Rejects with the server's error when the list is not accepted. */
  async saveCampaignStates(states: CampaignState[]): Promise<void> {
    const sessionId = this.store.me()?.sessionId;
    if (!sessionId) {
      return;
    }
    const saved = await firstValueFrom(this.api.saveCampaignStates(sessionId, states));
    this.store.board.update((board) => (board ? { ...board, states: saved } : board));
  }

  async saveHitPoints(hitPoints: HitPoints): Promise<void> {
    const sessionId = this.store.me()?.sessionId;
    if (!sessionId) {
      return;
    }
    const saved = await firstValueFrom(this.api.saveHitPoints(sessionId, hitPoints));
    this.store.board.update((board) => (board ? { ...board, hitPoints: saved } : board));
  }

  /** GM: the campaign's stats with how many sheets have a value for each. */
  loadCampaignStats(): Promise<{ stats: CampaignStat[]; sheetCounts: Record<string, number> }> {
    return firstValueFrom(this.api.campaignStats(this.store.requireSessionId()));
  }

  /**
   * GM: saves the campaign's list of stats, and what is given with them ({@code fields}: the sheet fields; undefined
   * leaves them as they are). Rejects with the server's error when the list is not accepted.
   */
  async saveCampaignStats(
    stats: CampaignStat[],
    statModifierStyle?: StatModifierStyle,
    derivedValues?: DerivedValue[],
    tablesProjectIds?: string[],
    fields?: SheetField[],
  ): Promise<void> {
    const saved = await firstValueFrom(
      this.api.saveCampaignStats(
        this.store.requireSessionId(),
        stats,
        statModifierStyle,
        derivedValues,
        tablesProjectIds,
        fields,
      ),
    );
    this.store.board.update((board) =>
      board
        ? {
            ...board,
            stats: saved,
            statModifierStyle: statModifierStyle ?? board.statModifierStyle,
            derivedValues: derivedValues ?? board.derivedValues,
            tablesProjectIds: derivedValues ? (tablesProjectIds ?? []) : board.tablesProjectIds,
            fields: fields ?? board.fields,
          }
        : board,
    );
  }

  /**
   * GM: saves the campaign's list of skills, and whether experience is tracked (undefined: as it is). Rejects with the
   * server's error when the list is not accepted.
   */
  async saveCampaignSkills(skills: CampaignSkill[], trackExperience?: boolean): Promise<void> {
    const saved = await firstValueFrom(
      this.api.saveCampaignSkills(this.store.requireSessionId(), skills, trackExperience),
    );
    this.store.board.update((board) =>
      board
        ? { ...board, skills: saved, trackExperience: trackExperience ?? board.trackExperience }
        : board,
    );
  }

  /**
   * GM: saves how the campaign's sheets are laid out: the full sheet (null: the default layout) and the Sheet panel
   * (null: as the full sheet). Rejects with the server's error when they are not accepted.
   */
  async saveSheetLayouts(layouts: SheetLayouts): Promise<void> {
    const saved = await firstValueFrom(
      this.api.saveSheetLayouts(this.store.requireSessionId(), layouts),
    );
    this.store.board.update((board) =>
      board ? { ...board, sheetLayout: saved.layout, sheetPanelLayout: saved.panelLayout } : board,
    );
  }

  /** GM: the layouts of the GM's other campaigns (none without an account), to copy one into this campaign. */
  otherSheetLayouts(): Promise<SheetLayoutSource[]> {
    return firstValueFrom(this.api.otherSheetLayouts(this.store.requireSessionId()));
  }

  /** GM: saves the campaign's library of gear. Rejects with the server's error when it is not accepted. */
  async saveCampaignGear(gear: Gear[]): Promise<void> {
    const saved = await firstValueFrom(
      this.api.saveCampaignGear(this.store.requireSessionId(), gear),
    );
    this.store.board.update((board) => (board ? { ...board, gear: saved } : board));
  }

  /** Owner: makes a participant a GM or a player. */
  setParticipantRole(participantId: string, role: Role): void {
    this.store.send(`participant/${participantId}/role`, { role });
  }

  /** Owner: gives the campaign to another GM who is signed in. */
  transferOwnership(participantId: string): void {
    this.store.send(`participant/${participantId}/owner`);
  }

  /** GM: adds a user who has signed in, by email, as a player. */
  async addMember(email: string): Promise<void> {
    const me = this.store.me();
    if (me) {
      await firstValueFrom(this.api.addMember(me.sessionId, email));
    }
  }

  /** GM: a new join code; the old one stops working. */
  async newJoinCode(): Promise<void> {
    const me = this.store.me();
    if (!me) {
      return;
    }
    const { joinCode } = await firstValueFrom(this.api.newJoinCode(me.sessionId));
    this.store.me.update((m) => (m ? { ...m, joinCode } : m));
    this.store.board.update((b) => (b ? { ...b, joinCode } : b));
  }

  /** GM only: removes a player and turns their tokens into GM tokens. */
  removeParticipant(participantId: string): void {
    this.store.send(`participant/${participantId}/remove`);
  }

  /**
   * A link that brings a participant back as themselves (same PCs), on any device. It carries their secret, so it
   * should only be shared with that person. Anyone may make their own; the GM may make one for any guest. Each link
   * has a new secret: the participant's earlier links no longer work.
   */
  async rejoinLink(participant: Participant): Promise<string> {
    const sessionId = this.store.requireSessionId();
    const { rejoinKey, joinCode } = await firstValueFrom(
      this.api.rejoinKey(sessionId, participant.id),
    );
    const me = this.store.me();
    if (participant.id === me?.participantId) {
      // A new key every time (the server keeps only hashes): this browser keeps the new one, the old one is dead
      this.rejoinKeys.remember(joinCode, {
        rejoinKey,
        displayName: participant.displayName,
        role: me.role,
        sessionId,
      });
    }
    const query = new URLSearchParams({ key: rejoinKey, name: participant.displayName });
    return `${location.origin}/#/join/${joinCode}?${query.toString()}`;
  }
}
