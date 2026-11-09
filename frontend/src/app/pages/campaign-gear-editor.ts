import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { errorText } from '../board/panels/character-sheet-panel';
import { BoardStore } from '../core/board.store';
import { locationsByNumber } from '../core/hit-tables';
import { Gear } from '../core/models';
import { cleanGear, GearEditor, gearProblem } from '../ui/gear-editor';

/**
 * GM: the campaign's library of gear (armor, items, effects): what each piece changes while it is on. Edited as a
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
      emptyText="No gear. Add armor, items and effects to put on the PCs' and NPCs' sheets."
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
  /** The library being edited; starts again from the saved one whenever that changes. */
  protected readonly draft = linkedSignal<Gear[]>(() => this.stored().map(copy));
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
    () => JSON.stringify(this.draft()) !== JSON.stringify(this.stored()),
  );
  protected readonly problem = computed(() => gearProblem(this.draft()));

  protected revert(): void {
    this.draft.set(this.stored().map(copy));
    this.error.set(null);
  }

  protected async save(): Promise<void> {
    this.saving.set(true);
    this.error.set(null);
    try {
      await this.board.saveCampaignGear(cleanGear(this.draft(), this.stats()));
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
