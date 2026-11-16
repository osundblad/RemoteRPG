import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { ConfirmDialog } from '../board/confirm-dialog';
import { BoardStore } from '../core/board.store';
import {
  campaignSettingsFromYaml,
  campaignSettingsToYaml,
  matchedToCampaign,
} from '../core/campaign-settings-yaml';
import { gearFromInput } from '../core/gear';
import {
  CampaignSkill,
  CampaignStat,
  CampaignState,
  DerivedValue,
  Gear,
  GearInput,
  HitPoints,
  StatModifierStyle,
} from '../core/models';
import { downloadText, sheetFileName } from '../core/sheet-yaml';
import { Icon } from '../ui/icon';
import { STATE_ICONS } from '../ui/icons';

/**
 * GM: downloads the campaign's stats, skills, PC/NPC states, hit point settings and gear as a file (YAML), and replaces
 * them with those of an uploaded one, after asking. What the file leaves out is emptied; stats are matched by
 * abbreviation, skills and states by name and hit locations by number, so sheets keep the values and HP, and PCs and
 * NPCs the states, that stay.
 */
@Component({
  selector: 'app-campaign-settings-file',
  imports: [ConfirmDialog, Icon],
  template: `
    <div class="actions">
      <button
        type="button"
        class="small"
        title="Download the stats, skills, PC/NPC states and hit points as a file (YAML)"
        [disabled]="!board()"
        (click)="download()"
      >
        <app-icon name="export" [size]="14" /> Download
      </button>
      <button
        type="button"
        class="small"
        title="Replace the stats, skills, PC/NPC states and hit points with those in a file (YAML)"
        [disabled]="!board() || saving()"
        (click)="fileInput.click()"
      >
        <app-icon name="import" [size]="14" /> Upload
      </button>
      <input
        #fileInput
        type="file"
        accept=".yaml,.yml,application/yaml,text/yaml"
        hidden
        (change)="upload($event)"
      />
      @if (saving()) {
        <span class="status" role="status">Replacing...</span>
      } @else if (problem(); as text) {
        <span class="problem" role="alert">{{ text }}</span>
      } @else if (done(); as text) {
        <span class="status saved" role="status">{{ text }}</span>
      }
    </div>

    <app-confirm-dialog
      [open]="pending() !== null"
      heading="Replace the campaign settings?"
      [message]="pendingMessage()"
      confirmLabel="Replace"
      (confirmed)="replace()"
      (cancelled)="pending.set(null)"
    />
  `,
  styles: `
    .actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-sm);
      margin-bottom: 1.25rem;
    }
    .small {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs);
    }
    .status {
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .saved {
      color: var(--success);
    }
    .problem {
      color: var(--error);
      font-size: var(--text-sm);
    }
  `,
})
export class CampaignSettingsFile {
  private readonly store = inject(BoardStore);

  protected readonly board = computed(() => this.store.board());
  /** The read file waiting for the GM to confirm the replacement. */
  protected readonly pending = signal<{
    fileName: string;
    stats: CampaignStat[];
    statModifierStyle: StatModifierStyle;
    skills: CampaignSkill[];
    trackExperience: boolean;
    states: CampaignState[];
    hitPoints: HitPoints;
    gear: GearInput[];
    weapons: GearInput[];
    derivedValues: DerivedValue[];
    ignored: string[];
  } | null>(null);
  protected readonly saving = signal(false);
  protected readonly problem = signal<string | null>(null);
  protected readonly done = signal<string | null>(null);

  protected readonly pendingMessage = computed(() => {
    const p = this.pending();
    if (!p) {
      return '';
    }
    const left = p.ignored.length ? ` Left out of the file: ${p.ignored.join(', ')}.` : '';
    return (
      `The stats, skills, PC/NPC states, hit points, gear and weapons are replaced by those in ${p.fileName}. ` +
      `Stats and hit locations not in it are taken off every sheet, and states not in it off every PC and NPC; ` +
      `sheets keep their values in skills not in it, and their gear and weapons.${left}`
    );
  });

  protected download(): void {
    const board = this.board();
    if (!board) {
      return;
    }
    downloadText(
      sheetFileName(`${board.sessionName} settings`),
      campaignSettingsToYaml(
        board.stats,
        board.skills,
        board.states,
        board.hitPoints,
        board.trackExperience ?? false,
        board.statModifierStyle ?? 'CHEVRON',
        board.gear ?? [],
        board.derivedValues ?? [],
      ),
    );
  }

  protected async upload(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) {
      return;
    }
    this.done.set(null);
    const read = campaignSettingsFromYaml(await file.text(), STATE_ICONS);
    if (!read.ok) {
      this.problem.set(`Not a settings file: ${read.problems.join(' ')}`);
      return;
    }
    this.problem.set(null);
    this.pending.set({ fileName: file.name, ...read });
  }

  /** Stats, then skills, then states, then hit points; a refusal stops there and says why. */
  protected async replace(): Promise<void> {
    const p = this.pending();
    const board = this.board();
    this.pending.set(null);
    if (!p || !board) {
      return;
    }
    const matched = matchedToCampaign(p.stats, p.skills, p.states, p.hitPoints, board);
    this.saving.set(true);
    try {
      // the tables projects are not in the file: the campaign keeps its own
      await this.store.saveCampaignStats(
        matched.stats,
        p.statModifierStyle,
        p.derivedValues,
        board.tablesProjectIds ?? [],
      );
      await this.store.saveCampaignSkills(matched.skills, p.trackExperience);
      await this.store.saveCampaignStates(matched.states);
      await this.store.saveHitPoints(matched.hitPoints);
      const stats = this.store.board()?.stats ?? [];
      const library = this.store.board()?.gear ?? [];
      const fromFile = (g: GearInput, weapon: boolean): Gear => ({
        ...gearFromInput(g, stats, false, weapon),
        id: library.find((l) => l.name.toLowerCase() === g.name.toLowerCase())?.id ?? null,
      });
      await this.store.saveCampaignGear([
        ...p.gear.map((g) => fromFile(g, false)),
        ...p.weapons.map((g) => fromFile(g, true)),
      ]);
      this.done.set(p.ignored.length ? `Replaced; left out: ${p.ignored.join(', ')}.` : 'Replaced');
    } catch (e) {
      this.problem.set(
        e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
          ? e.error.message
          : 'Could not replace the settings.',
      );
    } finally {
      this.saving.set(false);
    }
  }
}
