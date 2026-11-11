import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { errorText } from '../board/panels/character-sheet-panel';
import { BoardStore } from '../core/board.store';
import { gearOfKind } from '../core/gear';
import { locationsByNumber } from '../core/hit-tables';
import { Gear } from '../core/models';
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
    <app-gear-editor
      [(gear)]="draft"
      [stats]="stats()"
      [locations]="locations()"
      [skillNames]="skillNames()"
      [armor]="armor()"
      [room]="room()"
      emptyText="No gear. Add armor, items and effects to put on the PCs' and NPCs' sheets."
    />
    <h4 class="heading">Weapons</h4>
    <app-gear-editor
      [(gear)]="weaponsDraft"
      [stats]="stats()"
      [locations]="locations()"
      [skillNames]="skillNames()"
      [armor]="armor()"
      [room]="room()"
      [weapons]="true"
      emptyText="No weapons. Add weapons, with their damage and durability, to put on the sheets."
      addLabel="Add weapon"
    />
    <div class="actions">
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
  protected readonly draft = linkedSignal<Gear[]>(() => gearOfKind(this.stored(), false).map(copy));
  protected readonly weaponsDraft = linkedSignal<Gear[]>(() =>
    gearOfKind(this.stored(), true).map(copy),
  );
  private readonly all = computed(() => [...this.draft(), ...this.weaponsDraft()]);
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
      JSON.stringify([...gearOfKind(this.stored(), false), ...gearOfKind(this.stored(), true)]),
  );
  protected readonly problem = computed(() => gearProblem(this.all()));

  protected revert(): void {
    this.draft.set(gearOfKind(this.stored(), false).map(copy));
    this.weaponsDraft.set(gearOfKind(this.stored(), true).map(copy));
    this.error.set(null);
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

function copy(g: Gear): Gear {
  return {
    ...g,
    armor: g.armor.map((a) => ({ ...a })),
    stats: g.stats.map((s) => ({ ...s })),
    skills: g.skills.map((s) => ({ ...s })),
  };
}
