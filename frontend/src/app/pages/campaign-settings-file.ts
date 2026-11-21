import { Component, computed, inject, signal } from '@angular/core';
import { ConfirmDialog } from '../board/confirm-dialog';
import { errorText } from '../core/api-error';
import { BoardStore } from '../core/board.store';
import { CampaignCommands } from '../core/commands/campaign-commands';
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
  SheetField,
  Gear,
  GearInput,
  HitPoints,
  SheetLayout,
  StatModifierStyle,
} from '../core/models';
import { downloadText, sheetFileName } from '../core/sheet-yaml';
import { Icon } from '../ui/icon';
import { STATE_ICONS } from '../ui/icons';
import { UnsavedDrafts } from '../ui/unsaved-drafts';

/** "a", "a and b", "a, b and c". */
function listed(items: readonly string[]): string {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}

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
        <app-icon name="export" [size]="16" /> Download rules
      </button>
      <button
        type="button"
        class="small"
        title="Replace the stats, skills, PC/NPC states and hit points with those in a file (YAML)"
        [disabled]="!board() || saving()"
        (click)="fileInput.click()"
      >
        <app-icon name="import" [size]="16" /> Upload rules
      </button>
      <input
        #fileInput
        type="file"
        accept=".yaml,.yml,application/yaml,text/yaml"
        hidden
        (change)="upload($event)"
      />
      @if (saving()) {
        <span class="hint" role="status">Replacing...</span>
      } @else if (problem(); as text) {
        <span class="problem" role="alert">{{ text }}</span>
      } @else if (done(); as text) {
        <span class="saved" role="status">{{ text }}</span>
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
    }
    .small {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs);
    }
  `,
})
export class CampaignSettingsFile {
  private readonly store = inject(BoardStore);
  private readonly campaignCommands = inject(CampaignCommands);
  /** The drafts of the page's sections, which a replacement starts again from what is saved. */
  private readonly drafts = inject(UnsavedDrafts, { optional: true });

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
    fields: SheetField[];
    sheetLayout: SheetLayout | null;
    sheetPanelLayout: SheetLayout | null;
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
    // The sections below start again from what is saved once it is replaced.
    const unsaved = this.drafts?.any()
      ? ' Unsaved changes in the sections below are discarded.'
      : '';
    return (
      `The stats, skills, PC/NPC states, hit points, gear, weapons and sheet layout are replaced by those in ${p.fileName}. ` +
      `Stats and hit locations not in it are taken off every sheet, and states not in it off every PC and NPC; ` +
      `sheets keep their values in skills not in it, and their gear and weapons.${left}${unsaved}`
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
        board.sheetLayout ?? null,
        board.sheetPanelLayout ?? null,
        board.fields ?? [],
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
    let text: string;
    try {
      text = await file.text();
    } catch {
      this.problem.set(`Could not read ${file.name}.`);
      return;
    }
    const read = campaignSettingsFromYaml(text, STATE_ICONS);
    if (!read.ok) {
      this.problem.set(`Not a settings file: ${read.problems.join(' ')}`);
      return;
    }
    this.problem.set(null);
    this.pending.set({ fileName: file.name, ...read });
  }

  /**
   * Stats, then skills, then states, then hit points, then gear; a refusal stops there and says why, and which were
   * replaced already (each is saved on its own), so the GM knows what the campaign has now.
   */
  protected async replace(): Promise<void> {
    const p = this.pending();
    const board = this.board();
    this.pending.set(null);
    if (!p || !board) {
      return;
    }
    const matched = matchedToCampaign(p.stats, p.skills, p.states, p.hitPoints, board);
    this.saving.set(true);
    const replaced: string[] = [];
    try {
      // the tables projects are not in the file: the campaign keeps its own
      await this.campaignCommands.saveCampaignStats(
        matched.stats,
        p.statModifierStyle,
        p.derivedValues,
        board.tablesProjectIds ?? [],
        p.fields,
      );
      replaced.push('stats');
      await this.campaignCommands.saveCampaignSkills(matched.skills, p.trackExperience);
      replaced.push('skills');
      await this.campaignCommands.saveCampaignStates(matched.states);
      replaced.push('states');
      await this.campaignCommands.saveHitPoints(matched.hitPoints);
      replaced.push('hit points');
      const stats = this.store.board()?.stats ?? [];
      const library = this.store.board()?.gear ?? [];
      const fromFile = (g: GearInput, weapon: boolean): Gear => ({
        ...gearFromInput(g, stats, false, weapon),
        id: library.find((l) => l.name.toLowerCase() === g.name.toLowerCase())?.id ?? null,
      });
      await this.campaignCommands.saveCampaignGear([
        ...p.gear.map((g) => fromFile(g, false)),
        ...p.weapons.map((g) => fromFile(g, true)),
      ]);
      replaced.push('gear');
      await this.campaignCommands.saveSheetLayouts({
        layout: p.sheetLayout,
        panelLayout: p.sheetPanelLayout,
      });
      this.done.set(p.ignored.length ? `Replaced; left out: ${p.ignored.join(', ')}.` : 'Replaced');
    } catch (e) {
      const why = errorText(e, 'Could not replace the settings.');
      this.problem.set(
        replaced.length
          ? `${why} The ${listed(replaced)} were replaced already; the rest is as it was.`
          : why,
      );
    } finally {
      this.saving.set(false);
    }
  }
}
