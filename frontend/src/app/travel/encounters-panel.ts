import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { MAP_FOLDS_KEY, SheetSection } from '../board/panels/sheet-section';
import { BoardStore } from '../core/board.store';
import { CampaignApiService } from '../core/campaign-api.service';
import type { CampaignTableProject, TravelEncounter } from '../core/models';
import { BoardTravel } from '../pages/board/board-travel';
import { valueOf } from '../ui/dom-events';
import { NoticeService } from '../ui/notices';
import { TERRAINS, VEGETATIONS } from './land-kinds';

/** The kinds of hexes there may be an encounter for. */
const PLACES = [
  { id: '', name: 'Anywhere', terrain: null, vegetation: null },
  ...TERRAINS.map(({ id, name }) => ({ id: `t-${id}`, name, terrain: id, vegetation: null })),
  ...VEGETATIONS.filter(({ code }) => code).map(({ id, name }) => ({
    ...{ id: `v-${id}`, name, terrain: null, vegetation: id },
  })),
];
type Place = (typeof PLACES)[number];

/** How likely a new one is: about 1 in 6. */
const USUAL_PERCENT = 17;
/** The journey the chance is explained with. */
const EXAMPLE_HEXES = 4;

/** GM: what the party may meet on its way over the travel map shown, in the Map section. */
@Component({
  selector: 'app-encounters-panel',
  imports: [SheetSection],
  template: `
    @if (encounters(); as rows) {
      <app-sheet-section
        role="group"
        aria-label="Encounters"
        heading="Encounters"
        rememberAs="travel-encounters"
        startFolded
        [rememberIn]="foldsKey"
      >
        <p class="hint">
          Rolled once for each hex as you choose Travel. Only you are told, and asked, before
          anybody moves.
        </p>
        @for (row of rows; track placeOf(row)?.id; let i = $index) {
          <fieldset>
            <legend class="visually-hidden">Encounter: {{ placeOf(row)?.name }}</legend>
            <div class="row">
              <select aria-label="Where" (change)="setPlace(i, $event)">
                @for (place of placesFor(row); track place.id) {
                  <option [value]="place.id" [selected]="place === placeOf(row)">
                    {{ place.name }}
                  </option>
                }
              </select>
              <label>
                <input
                  type="number"
                  min="1"
                  max="100"
                  aria-label="Chance in each hex, in percent"
                  title="How likely it is in each hex"
                  [value]="row.percent"
                  (change)="setPercent(i, $event)"
                />
                %
              </label>
            </div>
            <div class="row">
              <select aria-label="Table" (change)="setTable(i, $event)">
                <option value="" [selected]="!row.table">No table: I make it up</option>
                @if (row.table && !isLinked(row)) {
                  <option value="kept" selected>
                    {{ row.table }}{{ read() ? ' (not found)' : '' }}
                  </option>
                }
                @for (project of projects(); track project.id) {
                  <optgroup [label]="project.name">
                    @for (table of project.tables; track table) {
                      <option
                        [value]="project.id + ' ' + table"
                        [selected]="row.projectId === project.id && row.table === table"
                      >
                        {{ table }}
                      </option>
                    }
                  </optgroup>
                }
              </select>
              <button
                type="button"
                class="small"
                [attr.aria-label]="'Remove the encounter: ' + placeOf(row)?.name"
                (click)="remove(i)"
              >
                Remove
              </button>
            </div>
          </fieldset>
        }
        @if (rows.length < places.length) {
          <button type="button" class="small" (click)="add()">Add an encounter</button>
        }
        @if (rows.length) {
          <p class="hint">
            At {{ rows[0].percent }}% in each hex, {{ onTheWay(rows[0].percent) }}% of journeys of
            {{ exampleHexes }} hexes meet something. What grows in a hex goes before its terrain,
            and that before Anywhere.
          </p>
        }
        @if (failed()) {
          <p class="hint">
            Your tables could not be read. Open another section and come back to try again.
          </p>
        }
        @if (noTables()) {
          <p class="hint">
            To roll on your own tables, link a table project on the Campaign page, under Table
            projects.
          </p>
        }
      </app-sheet-section>
    }
  `,
  styles: `
    app-sheet-section {
      --section-gap: var(--space-sm);
    }
    fieldset {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      min-width: 0;
      margin: 0;
      padding: 0 0 var(--space-sm);
      border: 0;
      border-bottom: 1px solid var(--border);
    }
    .row {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
      font-size: var(--text-sm);
    }
    .row select {
      flex: 1;
      min-width: 0;
    }
    .row input {
      width: 3.6rem;
    }
    .row label,
    .row button {
      flex: none;
    }
    .hint {
      margin: 0;
    }
  `,
})
export class EncountersPanel {
  private readonly travel = inject(BoardTravel);
  private readonly store = inject(BoardStore);
  private readonly api = inject(CampaignApiService);
  private readonly notices = inject(NoticeService);
  protected readonly foldsKey = MAP_FOLDS_KEY;
  protected readonly places = PLACES;
  protected readonly exampleHexes = EXAMPLE_HEXES;
  protected readonly encounters = computed(() => this.travel.travel()?.rules?.encounters ?? null);
  /** The campaign's table projects that have tables; null until they are read. */
  private readonly linked = signal<CampaignTableProject[] | null>(null);
  protected readonly projects = computed(() =>
    (this.linked() ?? []).flatMap(({ id, name, tables }) =>
      name && tables.length ? [{ id, name, tables }] : [],
    ),
  );
  protected readonly failed = signal(false);
  protected readonly read = computed(() => this.linked() !== null);
  protected readonly noTables = computed(() => this.read() && !this.projects().length);

  constructor() {
    firstValueFrom(this.api.tableProjects(this.store.requireSessionId())).then(
      (projects) => this.linked.set(projects),
      () => this.failed.set(true),
    );
  }

  protected placeOf(row: TravelEncounter): Place | undefined {
    return PLACES.find((p) => p.terrain === row.terrain && p.vegetation === row.vegetation);
  }

  /** The kinds of hexes with no encounter yet, and the row's own. */
  protected placesFor(row: TravelEncounter | null): Place[] {
    const taken = (this.encounters() ?? []).filter((other) => other !== row);
    return PLACES.filter((place) => !taken.some((other) => this.placeOf(other) === place));
  }

  /** Whether the row's table is among those to choose from. */
  protected isLinked(row: TravelEncounter): boolean {
    return this.projects().some((p) => p.id === row.projectId && p.tables.includes(row.table!));
  }

  /** How many in a hundred journeys of the example's length meet something. */
  protected onTheWay(percent: number): number {
    return Math.round(100 * (1 - (1 - percent / 100) ** EXAMPLE_HEXES));
  }

  protected add(): void {
    const { terrain, vegetation } = this.placesFor(null)[0];
    this.travel.setEncounters([
      ...(this.encounters() ?? []),
      { terrain, vegetation, percent: USUAL_PERCENT, projectId: null, table: null },
    ]);
  }

  protected remove(index: number): void {
    this.travel.setEncounters((this.encounters() ?? []).filter((_, i) => i !== index));
  }

  protected setPlace(index: number, event: Event): void {
    const place = PLACES.find((p) => p.id === valueOf(event));
    if (place) {
      this.change(index, { terrain: place.terrain, vegetation: place.vegetation });
    }
  }

  protected setPercent(index: number, event: Event): void {
    const percent = Number(valueOf(event));
    if (!Number.isInteger(percent) || percent < 1 || percent > 100) {
      (event.target as HTMLInputElement).value = `${this.encounters()?.[index]?.percent ?? ''}`;
      this.notices.info('Write a chance from 1 to 100 percent.');
      return;
    }
    this.change(index, { percent });
  }

  protected setTable(index: number, event: Event): void {
    const value = valueOf(event);
    const space = value.indexOf(' ');
    this.change(
      index,
      space < 0
        ? { projectId: null, table: null }
        : { projectId: value.slice(0, space), table: value.slice(space + 1) },
    );
  }

  private change(index: number, change: Partial<TravelEncounter>): void {
    this.travel.setEncounters(
      (this.encounters() ?? []).map((row, i) => (i === index ? { ...row, ...change } : row)),
    );
  }
}
