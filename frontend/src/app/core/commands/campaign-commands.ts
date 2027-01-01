import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AuthApiService } from '../auth-api.service';
import { CampaignApiService } from '../campaign-api.service';
import { RejoinKeysService } from '../rejoin-keys.service';
import {
  CampaignSkill,
  CampaignStat,
  StatModifierStyle,
  DerivedValue,
  Distances,
  SheetField,
  Gear,
  CampaignState,
  AddedHitLocationTables,
  HitLocationTable,
  HitPoints,
  InitiativeRules,
  Resource,
  Rest,
  TestRules,
  Participant,
  Role,
  SessionSettings,
  SheetLayouts,
  SheetLayoutSource,
} from '../models';
import { BoardStore } from '../board.store';
import { BoardTool } from '../board-tools';

/**
 * The campaign's rules, name, states, hit points, initiative, stats, skills and gear, and its people: roles, owner,
 * members, the join code and rejoin links.
 */
@Injectable({ providedIn: 'root' })
export class CampaignCommands {
  private readonly store = inject(BoardStore);
  private readonly authApi = inject(AuthApiService);
  private readonly campaignApi = inject(CampaignApiService);
  private readonly rejoinKeys = inject(RejoinKeysService);

  /**
   * GM: changes the campaign rules given, keeping the rest. Only what changes is sent, so a second change made before
   * the first has come back cannot put the first one back.
   */
  updateSettings(change: Partial<SessionSettings>): void {
    this.store.send('settings', change);
  }

  /**
   * GM: turns tools of the board on (true) or off (false) for the campaign, each one given, keeping the others; for
   * everybody in it. Only what changes is sent, as with the other rules.
   */
  setTools(change: Partial<Record<BoardTool, boolean>>): void {
    this.store.send('settings', { tools: change });
  }

  /** GM: renames the campaign. Rejects with the server's error when the name is not accepted. */
  async renameCampaign(name: string): Promise<void> {
    await this.store.saveInCampaign(
      (campaign) => this.campaignApi.renameSession(campaign, name),
      (saved) => this.store.campaignRenamed(saved.name),
    );
  }

  /** GM: saves the campaign's list of states. Rejects with the server's error when the list is not accepted. */
  async saveCampaignStates(states: CampaignState[]): Promise<void> {
    await this.store.saveInCampaign(
      (campaign) => this.campaignApi.saveCampaignStates(campaign, states),
      (saved) => this.store.updateBoard((board) => ({ ...board, states: saved })),
    );
  }

  /** GM: saves how the campaign counts hit points. Rejects with the server's error when they are not accepted. */
  async saveHitPoints(hitPoints: HitPoints): Promise<void> {
    await this.store.saveInCampaign(
      (campaign) => this.campaignApi.saveHitPoints(campaign, hitPoints),
      (saved) => this.store.updateBoard((board) => ({ ...board, hitPoints: saved })),
    );
  }

  /**
   * GM: adds hit location tables to the campaign (see {@link CampaignApiService.addHitLocationTables}): what was added
   * and what was left out for want of room. Rejects with the server's error when a table is not accepted.
   */
  async addHitLocationTables(tables: HitLocationTable[]): Promise<AddedHitLocationTables> {
    return this.store.saveInCampaign(
      (campaign) => this.campaignApi.addHitLocationTables(campaign, tables),
      (added) => this.store.updateBoard((board) => ({ ...board, hitPoints: added.hitPoints })),
    );
  }

  /**
   * GM: saves how the campaign's fights decide who acts when, or (null) that it does not use initiative. Rejects with
   * the server's error when a formula is not accepted.
   */
  async saveInitiative(initiative: InitiativeRules | null): Promise<void> {
    await this.store.saveInCampaign(
      (campaign) => this.campaignApi.saveInitiative(campaign, initiative),
      (saved) =>
        this.store.updateBoard((board) => ({
          ...board,
          settings: { ...board.settings, initiative: saved },
        })),
    );
  }

  /** GM: saves how long the campaign's squares are and how diagonals count, for everybody. */
  async saveDistances(distances: Distances): Promise<void> {
    await this.store.saveInCampaign(
      (campaign) => this.campaignApi.saveDistances(campaign, distances),
      (saved) =>
        this.store.updateBoard((board) => ({
          ...board,
          settings: { ...board.settings, distances: saved },
        })),
    );
  }

  /**
   * GM: saves how the campaign's tests rolled from the sheets are rolled and judged. Rejects with the server's error
   * when a formula is not accepted.
   */
  async saveTests(tests: TestRules): Promise<void> {
    await this.store.saveInCampaign(
      (campaign) => this.campaignApi.saveTests(campaign, tests),
      (saved) =>
        this.store.updateBoard((board) => ({
          ...board,
          settings: { ...board.settings, tests: saved },
        })),
    );
  }

  /**
   * GM: makes one of the campaign's images its picture, or (null) takes it away. Rejects with the server's error when
   * it is not one of the campaign's.
   */
  async setCampaignPicture(imageId: string | null): Promise<void> {
    await this.store.saveInCampaign(
      (campaign) => this.campaignApi.saveCampaignPicture(campaign, imageId),
      (saved) =>
        this.store.updateBoard((board) => ({
          ...board,
          settings: { ...board.settings, campaignImageId: saved },
        })),
    );
  }

  /** GM: the campaign's stats with how many sheets have a value for each. */
  loadCampaignStats(): Promise<{ stats: CampaignStat[]; sheetCounts: Record<string, number> }> {
    return firstValueFrom(this.campaignApi.campaignStats(this.store.requireSessionId()));
  }

  /**
   * GM: saves the campaign's list of stats, and what is given with them ({@code fields}: the attributes; undefined
   * leaves them as they are). Rejects with the server's error when the list is not accepted.
   */
  async saveCampaignStats(
    stats: CampaignStat[],
    statModifierStyle?: StatModifierStyle,
    derivedValues?: DerivedValue[],
    tablesProjectIds?: string[],
    fields?: SheetField[],
  ): Promise<void> {
    await this.store.saveInCampaign(
      (campaign) =>
        this.campaignApi.saveCampaignStats(
          campaign,
          stats,
          statModifierStyle,
          derivedValues,
          tablesProjectIds,
          fields,
        ),
      (saved) =>
        this.store.updateBoard((board) => ({
          ...board,
          stats: saved,
          statModifierStyle: statModifierStyle ?? board.statModifierStyle,
          derivedValues: derivedValues ?? board.derivedValues,
          tablesProjectIds: derivedValues ? (tablesProjectIds ?? []) : board.tablesProjectIds,
          fields: fields ?? board.fields,
        })),
    );
  }

  /**
   * GM: saves the campaign's list of skills, and whether experience is tracked (undefined: as it is). Rejects with the
   * server's error when the list is not accepted.
   */
  async saveCampaignSkills(skills: CampaignSkill[], trackExperience?: boolean): Promise<void> {
    await this.store.saveInCampaign(
      (campaign) => this.campaignApi.saveCampaignSkills(campaign, skills, trackExperience),
      (saved) =>
        this.store.updateBoard((board) => ({
          ...board,
          skills: saved,
          trackExperience: trackExperience ?? board.trackExperience,
        })),
    );
  }

  /**
   * GM: saves how the campaign's sheets are laid out: the full sheet (null: the default layout) and the Sheet panel
   * (null: as the full sheet). Rejects with the server's error when they are not accepted.
   */
  async saveSheetLayouts(layouts: SheetLayouts): Promise<void> {
    await this.store.saveInCampaign(
      (campaign) => this.campaignApi.saveSheetLayouts(campaign, layouts),
      (saved) =>
        this.store.updateBoard((board) => ({
          ...board,
          sheetLayout: saved.layout,
          sheetPanelLayout: saved.panelLayout,
        })),
    );
  }

  /** GM: the layouts of the GM's other campaigns (none without an account), to copy one into this campaign. */
  otherSheetLayouts(): Promise<SheetLayoutSource[]> {
    return firstValueFrom(this.campaignApi.otherSheetLayouts(this.store.requireSessionId()));
  }

  /**
   * GM: saves the campaign's resources and rests; the board gets them back as stored (with ids) by the board event.
   * Rejects with the server's error when they are not accepted.
   */
  async saveResources(resources: Resource[], rests: Rest[]): Promise<void> {
    await firstValueFrom(
      this.campaignApi.saveResources(this.store.requireSessionId(), { resources, rests }),
    );
  }

  /** GM: saves the campaign's library of gear. Rejects with the server's error when it is not accepted. */
  async saveCampaignGear(gear: Gear[]): Promise<void> {
    await this.store.saveInCampaign(
      (campaign) => this.campaignApi.saveCampaignGear(campaign, gear),
      (saved) => this.store.updateBoard((board) => ({ ...board, gear: saved })),
    );
  }

  /** Owner: makes a participant a GM or a player. */
  setParticipantRole(participantId: string, role: Role): void {
    this.store.send(`participant/${participantId}/role`, { role });
  }

  /** Owner: offers the campaign to another GM who has an account; it is theirs once they accept. */
  offerOwnership(participantId: string): void {
    this.store.send(`participant/${participantId}/offer`);
  }

  /** Owner: takes back the offer that waits for an answer. */
  withdrawOffer(): void {
    this.store.send('offer/withdraw');
  }

  /** Takes the campaign offered to the viewer, or says no to it; rejects with the server's error. */
  async answerOffer(accept: boolean): Promise<void> {
    const me = this.store.me();
    if (me) {
      await firstValueFrom(
        accept
          ? this.authApi.acceptCampaign(me.participantId)
          : this.authApi.declineCampaign(me.participantId),
      );
    }
  }

  /** GM: adds a user who has signed in, by email, as a player. */
  async addMember(email: string): Promise<void> {
    const me = this.store.me();
    if (me) {
      await firstValueFrom(this.campaignApi.addMember(me.sessionId, email));
    }
  }

  /** GM: a new join code; the old one stops working. */
  async newJoinCode(): Promise<void> {
    if (!this.store.me()) {
      return;
    }
    await this.store.saveInCampaign(
      (campaign) => this.campaignApi.newJoinCode(campaign),
      ({ joinCode }) => {
        this.store.me.update((m) => (m ? { ...m, joinCode } : m));
        this.store.updateBoard((b) => ({ ...b, joinCode }));
      },
    );
  }

  /** GM only: removes a player and turns their tokens into GM tokens. */
  removeParticipant(participantId: string): void {
    this.store.send(`participant/${participantId}/remove`);
  }

  /**
   * A link that brings a participant back as themselves (same PCs), on any device. It carries their secret, so it
   * should only be shared with that person. Anyone may make their own; the owner may make one for any guest. Each link
   * has a new secret: the participant's earlier links no longer work.
   */
  async rejoinLink(participant: Participant): Promise<string> {
    const sessionId = this.store.requireSessionId();
    const { rejoinKey, joinCode } = await firstValueFrom(
      this.authApi.rejoinKey(sessionId, participant.id),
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
