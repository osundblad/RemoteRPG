import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { errorText } from '../board/panels/character-sheet-panel';
import { BoardStore } from '../core/board.store';
import { gearOfKind } from '../core/gear';
import { locationsByNumber } from '../core/hit-tables';
import { fileData, mergeByName, readGearFiles } from '../core/gear-files';
import { gearLibraryToYaml } from '../core/campaign-settings-yaml';
import { Gear } from '../core/models';
import { downloadText, sheetFileName } from '../core/sheet-yaml';
import { cleanGear, GearEditor, gearProblem, MAX_GEAR } from '../ui/gear-editor';

/**
 * GM: the campaign's library of gear (armor, items, effects) and weapons: what each piece changes while it is on, and
 * a weapon's damage and durability. Edited as a
 * draft and saved for the whole campaign. PCs/NPCs get copies on their sheets, which changing the library leaves as
 * they are.
 */
@Component({
  selector: 'app-campaign-gear-editor',
  imports: [GearEditor],
  template: `
    @if (!armor()) {
      <p class="hint">Switch on Armor points under Hit points for gear to have armor points.</p>
    }
    <input
      type="search"
      class="search"
      aria-label="Search gear and weapons"
      placeholder="Search gear and weapons..."
      title="Shows the gear and weapons whose name, damage or skill has the text in it"
      [value]="query()"
      (input)="query.set(valueOf($event))"
    />
    <app-gear-editor
      [(gear)]="draft"
      [stats]="stats()"
      [locations]="locations()"
      [skillNames]="skillNames()"
      [armor]="armor()"
      [room]="room()"
      [filter]="query()"
      [compact]="true"
      emptyText="No gear. Add armor, items and effects to put on the PCs' and NPCs' sheets."
    >
      <button
        type="button"
        class="small"
        title="Add the gear and weapons in files (YAML, or ZIP archives of them); a piece with a name the library has replaces it"
        (click)="gearFile.click()"
      >
        Upload gear
      </button>
      <input
        #gearFile
        type="file"
        accept=".yaml,.yml,.zip,application/yaml,text/yaml,application/zip"
        multiple
        hidden
        (change)="upload($event)"
      />
    </app-gear-editor>
    <h4 class="heading">Weapons</h4>
    <app-gear-editor
      [(gear)]="weaponsDraft"
      [stats]="stats()"
      [locations]="locations()"
      [skillNames]="skillNames()"
      [armor]="armor()"
      [room]="room()"
      [weapons]="true"
      [filter]="query()"
      [compact]="true"
      emptyText="No weapons. Add weapons, with their damage and durability, to put on the sheets."
      addLabel="Add weapon"
    >
      <button
        type="button"
        class="small"
        title="Add the weapons in files (YAML, or ZIP archives of them); a weapon with a name the library has replaces it"
        (click)="weaponFile.click()"
      >
        Upload weapons
      </button>
      <input
        #weaponFile
        type="file"
        accept=".yaml,.yml,.zip,application/yaml,text/yaml,application/zip"
        multiple
        hidden
        (change)="upload($event, true)"
      />
    </app-gear-editor>
    @if (notice(); as text) {
      <p class="notice" role="status">{{ text }}</p>
    }
    <div class="actions">
      <button
        type="button"
        title="Download the gear and weapons below as a file to edit and upload again"
        [disabled]="!all().length"
        (click)="download()"
      >
        Download library
      </button>
      <span class="spacer"></span>
      @if (problem(); as text) {
        <span class="problem" role="status">{{ text }}</span>
      } @else if (error(); as text) {
        <span class="problem" role="alert">{{ text }}</span>
      } @else if (saved() && !dirty()) {
        <span class="saved" role="status">Saved</span>
      }
      <button type="button" [disabled]="!dirty() || saving()" (click)="revert()">Revert</button>
      <button
        type="button"
        class="primary"
        [disabled]="!dirty() || !!problem() || saving()"
        (click)="save()"
      >
        {{ saving() ? 'Saving...' : 'Save' }}
      </button>
    </div>
  `,
  styles: `
    .heading {
      margin: 0.8rem 0 0.4rem;
      font-size: 0.9rem;
    }
    .search {
      width: 100%;
      box-sizing: border-box;
      margin: 0 0 0.5rem;
    }
    .notice {
      margin: 0.5rem 0 0;
      font-size: 0.85rem;
    }
    .hint {
      margin: 0 0 0.5rem;
      color: var(--muted);
      font-size: 0.85rem;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem;
      margin-top: 0.6rem;
    }
    .spacer {
      flex: 1;
    }
    .problem {
      color: #ff8a80;
      font-size: 0.9rem;
    }
    .saved {
      color: #46c46a;
      font-size: 0.9rem;
    }
  `,
})
export class CampaignGearEditor {
  private readonly board = inject(BoardStore);

  private readonly stored = computed<readonly Gear[]>(() => this.board.board()?.gear ?? []);
  /** The library's gear and weapons being edited; start again from the saved ones whenever they change. */
  /** The saved gear and weapons, each sorted by name. */
  private readonly storedGear = computed(() => sortedByName(gearOfKind(this.stored(), false)));
  private readonly storedWeapons = computed(() => sortedByName(gearOfKind(this.stored(), true)));
  protected readonly draft = linkedSignal<Gear[]>(() => this.storedGear().map(copy));
  protected readonly weaponsDraft = linkedSignal<Gear[]>(() => this.storedWeapons().map(copy));
  protected readonly all = computed(() => [...this.draft(), ...this.weaponsDraft()]);
  protected readonly room = computed(() => MAX_GEAR - this.all().length);
  protected readonly stats = computed(() => this.board.board()?.stats ?? []);
  private readonly hitPoints = computed(() => this.board.board()?.hitPoints);
  protected readonly armor = computed(() => !!this.hitPoints()?.armorEnabled);
  protected readonly locations = computed(() => {
    const hp = this.hitPoints();
    return hp?.hitLocationsUsed ? locationsByNumber(hp.tables) : [];
  });
  protected readonly skillNames = computed(() =>
    (this.board.board()?.skills ?? []).filter((s) => !s.group).map((s) => s.name),
  );
  protected readonly saving = signal(false);
  protected readonly saved = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly dirty = computed(
    () =>
      JSON.stringify(this.all()) !==
      JSON.stringify([...this.storedGear(), ...this.storedWeapons()]),
  );
  protected readonly problem = computed(() => gearProblem(this.all()));

  /** Shows only the gear and weapons whose name, damage or skill has this in it. */
  protected readonly query = signal('');
  /** What the last upload did, or null. */
  protected readonly notice = signal<string | null>(null);

  protected revert(): void {
    this.draft.set(this.storedGear().map(copy));
    this.weaponsDraft.set(this.storedWeapons().map(copy));
    this.error.set(null);
    this.notice.set(null);
  }

  /**
   * Puts the gear and weapons in files (YAML, or ZIP archives of them) in the drafts, or only the weapons
   * ({@code weapons}): a piece with a name the library has replaces it, the rest are added while there is room.
   * Save keeps them.
   */
  protected async upload(event: Event, weapons = false): Promise<void> {
    const input = event.target as HTMLInputElement;
    const files = [...(input.files ?? [])];
    input.value = '';
    if (!files.length) {
      return;
    }
    const read = await readGearFiles(await fileData(files), {
      weapons,
      stats: this.stats(),
      locations: this.locations(),
      onSheet: false,
    });
    const ignored = [...read.ignored, ...read.problems];
    let added = 0;
    let replaced = 0;
    // other: the other list, whose names a piece cannot take; otherNoun: what it holds
    const merge = (
      list: Gear[],
      other: readonly Gear[],
      otherNoun: string,
      incoming: readonly Gear[],
    ): Gear[] => {
      const key = (g: Gear) => g.name.trim().toLowerCase();
      const inList = new Set(list.map(key));
      const inOther = new Set(other.map(key));
      const seen = new Set<string>();
      let room = this.room();
      const fitting = incoming.filter((g) => {
        const name = key(g);
        if (inOther.has(name)) {
          ignored.push(`${g.name} (${otherNoun} has that name)`);
          return false;
        }
        if (inList.has(name) || seen.has(name)) {
          return true;
        }
        if (room > 0) {
          room--;
          seen.add(name);
          return true;
        }
        ignored.push(`${g.name} (at most ${MAX_GEAR} gear)`);
        return false;
      });
      const merged = mergeByName(list, fitting);
      added += merged.added;
      replaced += merged.replaced;
      return sortedByName(merged.list);
    };
    if (!weapons) {
      this.draft.set(merge(this.draft(), this.weaponsDraft(), 'a weapon', read.gear));
    }
    this.weaponsDraft.set(merge(this.weaponsDraft(), this.draft(), 'gear', read.weapons));
    const names = files.map((f) => f.name).join(', ');
    const left = ignored.length ? ` Left out: ${ignored.join(', ')}.` : '';
    this.notice.set(
      added || replaced
        ? `${added} added and ${replaced} replaced from ${names}; Save keeps them.${left}`
        : `Nothing to add from ${names}.${left}`,
    );
    this.error.set(null);
  }

  /** Offers the gear and weapons being edited, all of them, as a file to edit and upload again. */
  protected download(): void {
    downloadText(
      sheetFileName(`${this.board.board()?.sessionName ?? 'campaign'} gear`),
      gearLibraryToYaml(cleanGear(this.all(), this.stats()), this.stats()),
    );
  }

  protected valueOf(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected async save(): Promise<void> {
    this.saving.set(true);
    this.error.set(null);
    try {
      await this.board.saveCampaignGear(cleanGear(this.all(), this.stats()));
      this.saved.set(true);
    } catch (e) {
      this.error.set(errorText(e, 'Could not save the gear.'));
    } finally {
      this.saving.set(false);
    }
  }
}

/** The pieces sorted by name, ignoring case; pieces without a name keep their place at the end. */
function sortedByName(list: readonly Gear[]): Gear[] {
  const named = list.filter((g) => g.name.trim());
  return [
    ...named.sort((a, b) =>
      a.name.trim().localeCompare(b.name.trim(), undefined, { sensitivity: 'base' }),
    ),
    ...list.filter((g) => !g.name.trim()),
  ];
}

function copy(g: Gear): Gear {
  return {
    ...g,
    armor: g.armor.map((a) => ({ ...a })),
    stats: g.stats.map((s) => ({ ...s })),
    skills: g.skills.map((s) => ({ ...s })),
  };
}
