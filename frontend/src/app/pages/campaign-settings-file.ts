import { FileButton } from '../ui/file-button';
import { ToolSwitch } from '../core/tool-switch';
import { Component, computed, inject, signal } from '@angular/core';
import { saveYaml, sheetFileName } from '../core/download';
import { ConfirmDialog } from '../board/confirm-dialog';
import { errorText } from '../core/api-error';
import { BoardStore } from '../core/board.store';
import { CampaignCommands } from '../core/commands/campaign-commands';
import { matchedResources } from '../core/resources-yaml';
import {
  CampaignSettings,
  campaignSettingsFromYaml,
  campaignSettingsToYaml,
  matchedToCampaign,
} from '../core/campaign-settings-yaml';
import { gearFromInput } from '../core/gear';
import { DEFAULT_TESTS, Gear, GearInput } from '../core/models';
import { Icon } from '../ui/icon';
import { distancesOf } from '../board/distances';
import { TimeCommands } from '../core/commands/time-commands';
import { NO_TIME } from '../core/game-time';
import { STATE_ICONS } from '../ui/icons';
import { UnsavedDrafts } from '../ui/unsaved-drafts';
import { NoticeService } from '../ui/notices';
import { CreatureLibrary } from '../core/creature-library';
import { keptAs, keptText, tablesInUse, TablesInUse } from '../core/kept-hit-tables';

/** "a", "a and b", "a, b and c". */
function listed(items: readonly string[]): string {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}

/**
 * GM: downloads the campaign's stats, skills, PC/NPC states, hit point settings, initiative, tests and gear as a file (YAML), and replaces
 * them with those of an uploaded one, after asking. What the file leaves out is emptied; stats are matched by
 * abbreviation, skills and states by name and hit locations by number, so sheets keep the values and HP, and PCs and
 * NPCs the states, that stay.
 */
@Component({
  selector: 'app-campaign-settings-file',
  imports: [FileButton, ConfirmDialog, Icon],
  template: `
    <div class="actions">
      <button
        type="button"
        class="small"
        title="Download the stats, skills, PC/NPC states and hit points as a file (YAML)"
        [disabled]="!board()"
        (click)="download()"
      >
        <app-icon name="export" [size]="16" /> Download System
      </button>
      <button
        type="button"
        class="small"
        appFileButton
        accept=".yaml,.yml,application/yaml,text/yaml"
        fileInputName="fileInput"
        title="Replace the stats, skills, PC/NPC states and hit points with those in a file (YAML)"
        [disabled]="!board() || saving()"
        (picked)="upload($event)"
      >
        <app-icon name="import" [size]="16" /> Upload System
      </button>
      @if (saving()) {
        <span class="hint" role="status">Replacing...</span>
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
  private readonly timeCommands = inject(TimeCommands);
  /** The drafts of the page's sections, which a replacement starts again from what is saved. */
  private readonly drafts = inject(UnsavedDrafts, { optional: true });

  protected readonly board = computed(() => this.store.board());
  /**
   * The read file waiting for the GM to confirm the replacement, with the campaign's hit location tables it leaves out
   * that are kept as they are in use.
   */
  protected readonly pending = signal<
    (CampaignSettings & { fileName: string; inUse: TablesInUse }) | null
  >(null);
  protected readonly saving = signal(false);
  /** What a replacement did, or why a file could not be read, written or taken, told in a notice. */
  private readonly notices = inject(NoticeService);
  private readonly toolSwitch = inject(ToolSwitch);
  /** The campaign's creatures, whose forms may name hit location tables the file leaves out. */
  private readonly library = inject(CreatureLibrary);

  protected readonly pendingMessage = computed(() => {
    const p = this.pending();
    if (!p) {
      return '';
    }
    const left = p.ignored.length ? ` Left out of the file: ${p.ignored.join(', ')}.` : '';
    const kept = p.inUse.kept.length
      ? p.inUse.kept.length === 1
        ? ` The hit location table ${keptText(p.inUse.kept[0])} is kept, as it is in use.`
        : ` The hit location tables ${listed(p.inUse.kept.map(keptText))} are kept, as they are in use.`
      : '';
    const full = p.inUse.full.length
      ? ` ${listed(p.inUse.full.map(keptText))} ${p.inUse.full.length === 1 ? 'goes' : 'go'} all the same: the campaign may have 12 hit location tables.`
      : '';
    // The sections below start again from what is saved once it is replaced.
    const unsaved = this.drafts?.any()
      ? ' Unsaved changes in the sections below are discarded.'
      : '';
    return (
      `The stats, skills, resources, rests, PC/NPC states, hit points, initiative, tests, distances, lengths of time, gear, weapons and sheet layout are replaced by those in ${p.fileName}. ` +
      `Stats and hit locations not in it are taken off every sheet, and states not in it off every PC and NPC; ` +
      `sheets keep their values in skills not in it, and their gear and weapons.${kept}${full}${left}${unsaved}`
    );
  });

  /**
   * Saves the settings as a file through the browser's Save dialog, where the GM picks the folder and the name (a
   * download where the browser has no such dialog), and says so when the file could not be written.
   */
  protected download(): void {
    const board = this.board();
    if (!board) {
      return;
    }
    const name = sheetFileName(`${board.sessionName} settings`);
    saveYaml(
      name,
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
        board.settings.initiative ?? null,
        board.settings.tests ?? DEFAULT_TESTS,
        distancesOf(board.settings.distances),
        board.resources ?? [],
        board.rests ?? [],
        board.settings.time ?? null,
      ),
    ).catch(() => this.notices.error(`Could not save ${name}.`));
  }

  protected async upload(files: File[]): Promise<void> {
    const [file] = files;
    if (!file) {
      return;
    }
    let text: string;
    try {
      text = await file.text();
    } catch {
      this.notices.error(`Could not read ${file.name}.`);
      return;
    }
    const read = campaignSettingsFromYaml(text, STATE_ICONS);
    if (!read.ok) {
      this.notices.error(`Not a settings file: ${read.problems.join(' ')}`);
      return;
    }
    this.pending.set({ fileName: file.name, ...read, inUse: await this.inUse(read.hitPoints) });
  }

  /**
   * The campaign's hit location tables the file leaves out that PCs, NPCs or campaign creatures use (see
   * {@link tablesInUse}); none when the sheets and creatures cannot be read.
   */
  private async inUse(hitPoints: CampaignSettings['hitPoints']): Promise<TablesInUse> {
    const board = this.store.board();
    if (!board) {
      return { kept: [], full: [] };
    }
    await this.store
      .ensureSheets(board.maps.flatMap((m) => m.tokens.map((t) => t.id)))
      .catch(() => undefined);
    const creatures = this.library.loaded()
      ? this.library.creatures()
      : await this.library.load().catch(() => []);
    return tablesInUse(hitPoints.tables, board.hitPoints, this.store.sheets(), creatures);
  }

  /**
   * Stats, then skills, then states, then hit points, then initiative, then tests, then distances, then the lengths of
   * time (a round, a turn, each rest; the campaign keeps whether it keeps the time, and what it is now), then gear; a
   * refusal stops there and says why, and which were
   * replaced already (each is saved on its own), so the GM knows what the campaign has now.
   */
  protected async replace(): Promise<void> {
    const p = this.pending();
    const board = this.board();
    this.pending.set(null);
    if (!p || !board) {
      return;
    }
    const read = matchedToCampaign(p.stats, p.skills, p.states, p.hitPoints, board);
    // The tables in use the file leaves out, after its own, so that its first stays the campaign's first.
    const matched = {
      ...read,
      hitPoints: {
        ...read.hitPoints,
        tables: [
          ...read.hitPoints.tables,
          ...p.inUse.kept.map((k) => keptAs(k.table, read.hitPoints)),
        ],
      },
    };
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
      // after the stats and attributes, which their formulas read
      await this.campaignCommands.saveResources(
        matchedResources(p.resources, board.resources ?? []),
        p.rests,
      );
      replaced.push('resources');
      await this.campaignCommands.saveCampaignSkills(matched.skills, p.trackExperience);
      replaced.push('skills');
      await this.campaignCommands.saveCampaignStates(matched.states);
      replaced.push('states');
      await this.campaignCommands.saveHitPoints(matched.hitPoints);
      replaced.push('hit points');
      // after the stats and derived values, which its formulas are checked against
      await this.campaignCommands.saveInitiative(p.initiative);
      replaced.push('initiative');
      // likewise
      await this.campaignCommands.saveTests(p.tests);
      replaced.push('tests');
      await this.campaignCommands.saveDistances(p.distances);
      replaced.push('distances');
      await this.timeCommands.saveTime({ ...(board.settings.time ?? NO_TIME), ...p.time });
      replaced.push('lengths of time');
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
      const kept = p.inUse.kept.length
        ? `; kept the hit location table${p.inUse.kept.length === 1 ? '' : 's'} ${listed(p.inUse.kept.map((k) => k.table.name.trim()))}, as in use`
        : '';
      if (p.ignored.length) {
        this.notices.warning(
          `Replaced the campaign settings with ${p.fileName}${kept}; left out: ${p.ignored.join(', ')}.`,
        );
      } else {
        this.notices.success(`Replaced the campaign settings with ${p.fileName}${kept}.`);
      }
      if (hasCharacters(p)) {
        this.toolSwitch.needed(['SHEET'], 'the character sheets of ' + p.fileName);
      }
    } catch (e) {
      const why = errorText(e, 'Could not replace the settings.');
      this.notices.error(
        replaced.length
          ? `${why} The ${listed(replaced)} were replaced already; the rest is as it was.`
          : why,
      );
    } finally {
      this.saving.set(false);
    }
  }
}

/**
 * Whether a Game System file sets up character sheets (stats, skills, attributes or derived values), which turns the
 * campaign's Sheet tool on.
 */
export function hasCharacters(
  settings: Pick<CampaignSettings, 'stats' | 'skills' | 'fields' | 'derivedValues'>,
): boolean {
  return (
    settings.stats.length > 0 ||
    settings.skills.length > 0 ||
    settings.fields.length > 0 ||
    settings.derivedValues.length > 0
  );
}
