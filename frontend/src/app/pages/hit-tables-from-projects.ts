import {
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { BoardStore } from '../core/board.store';
import { CreatureLibrary } from '../core/creature-library';
import { diceText, locationsText } from '../core/hit-table-checks';
import { sameTable } from '../core/hit-table-replace';
import { LibraryBody, libraryBodies } from '../core/library-bodies';
import { HitLocationTable } from '../core/models';
import { Icon } from '../ui/icon';
import { HitLocationTableEditor } from './hit-location-table-editor';

/**
 * GM, Campaign › Hit points: the hit location tables of the table projects linked to the campaign, to copy into it.
 * Each row tells whether the campaign has a table of that name, and whether it is the same; opened, it shows the
 * table's figure and leads to the table on the Tables page. The campaign keeps its copy: later changes in Tables leave
 * it as it is.
 */
@Component({
  selector: 'app-hit-tables-from-projects',
  imports: [Icon, RouterLink, HitLocationTableEditor],
  template: `
    <section aria-labelledby="hit-tables-projects-heading">
      <h4 id="hit-tables-projects-heading">From table projects</h4>
      <p class="hint">{{ hint() }}</p>
      @if (bodies().length) {
        <ul class="plain-list bodies" aria-label="Hit location tables of the table projects">
          @for (b of bodies(); track keyOf(b)) {
            @let key = keyOf(b);
            <li [class.open]="openKey() === key">
              <div class="row">
                <button
                  type="button"
                  class="summary"
                  [attr.aria-expanded]="openKey() === key"
                  [title]="openKey() === key ? 'Close' : 'Open to see its figure'"
                  (click)="openKey.set(openKey() === key ? null : key)"
                >
                  <app-icon
                    class="chevron"
                    [name]="openKey() === key ? 'chevron-down' : 'chevron-right'"
                    [size]="14"
                  />
                  <span class="name ellipsis">{{ b.table.name }}</span>
                  <span class="more ellipsis">{{ summary(b) }}</span>
                </button>
                <button
                  type="button"
                  class="small copy"
                  [attr.aria-label]="'Copy ' + b.table.name + ' from ' + b.project + ' to campaign'"
                  title="Copy the table into the campaign's hit location tables (Save keeps it)"
                  (click)="copied.emit(b)"
                >
                  Copy to campaign
                </button>
              </div>
              @if (openKey() === key) {
                <div class="details">
                  <p class="hint">
                    {{ b.project }}'s table. A copy in the campaign stays as it is; Edit in Tables
                    changes what campaigns copy from now on.
                  </p>
                  <div class="actions">
                    <a
                      class="button small"
                      title="Open the table on the Tables page"
                      [routerLink]="['/generator', b.projectId]"
                      [queryParams]="{ open: b.form }"
                      >Edit in Tables</a
                    >
                  </div>
                  <app-hit-location-table-editor
                    [table]="b.table"
                    [readOnly]="true"
                    [totalHpUsed]="totalHpUsed()"
                  />
                </div>
              }
            </li>
          }
        </ul>
      }
    </section>
  `,
  styles: `
    h4 {
      margin: var(--space-md) 0 var(--space-2xs);
    }
    .hint {
      margin: 0 0 var(--space-xs);
    }
    .bodies {
      display: flex;
      flex-direction: column;
      gap: var(--space-2xs);
      margin: 0 0 var(--space-md);
    }
    .bodies > li {
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
    }
    .row {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
      padding: 0 var(--space-sm) 0 0;
    }
    .summary {
      display: flex;
      flex: 1;
      align-items: center;
      gap: var(--space-sm);
      min-width: 0;
      padding: var(--space-xs) var(--space-sm);
      border: none;
      border-radius: var(--radius-sm);
      background: none;
      text-align: left;
      cursor: pointer;
    }
    .summary:hover {
      background: var(--tint-hover);
    }
    .chevron,
    .copy {
      flex: none;
    }
    .chevron {
      color: var(--muted);
    }
    .name {
      flex: none;
      max-width: 45%;
      font-weight: 600;
    }
    .more {
      flex: 1;
      min-width: 0;
      color: var(--muted);
      font-size: var(--text-sm);
      text-align: right;
    }
    .details {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      padding: var(--space-sm);
      border-top: 1px solid var(--border);
    }
    .details .hint,
    .actions {
      margin: 0;
    }
  `,
})
export class HitTablesFromProjects {
  private readonly board = inject(BoardStore);
  private readonly library = inject(CreatureLibrary);

  /** The campaign's tables, as the GM edits them: what a row compares its table with. */
  readonly tables = input.required<readonly HitLocationTable[]>();
  /** Whether the campaign tracks Total HP, which decides whether the figures have its box. */
  readonly totalHpUsed = input(false);
  /** Copy to campaign of a row. */
  readonly copied = output<LibraryBody>();

  protected readonly bodies = computed(() => libraryBodies(this.library.projects()));
  /** The row that is open, by {@link keyOf}; null when none is. */
  protected readonly openKey = signal<string | null>(null);

  protected readonly hint = computed(() => {
    if (!(this.board.board()?.tablesProjectIds ?? []).length) {
      return 'Link a table project under Table projects to copy its hit location tables here.';
    }
    const gone = this.library.projects().some((p) => p.name === null)
      ? ' A linked table project is gone.'
      : '';
    return this.bodies().length
      ? `The hit location tables of the campaign's table projects. The campaign keeps the copy it makes, and creatures that name a table it lacks bring it along.${gone}`
      : `The linked projects have no hit location tables (New beside Hit location tables, on the Tables page).${gone}`;
  });

  /** The campaign's linked projects, in order: their forms are read again when they change. */
  private readonly projectsKey = computed(() =>
    (this.board.board()?.tablesProjectIds ?? []).join(','),
  );

  constructor() {
    effect(() => {
      this.projectsKey();
      untracked(() => void this.library.loadProjects().catch(() => undefined));
    });
  }

  protected keyOf(body: LibraryBody): string {
    return `${body.projectId}/${body.form}`;
  }

  /** "D20 · 6 locations · Drakar & Demoner · in campaign, differs". */
  protected summary(body: LibraryBody): string {
    const name = body.table.name.trim().toLowerCase();
    const own = this.tables().find((t) => t.name.trim().toLowerCase() === name);
    const status = !own
      ? ''
      : sameTable(own, body.table, this.totalHpUsed())
        ? ' · in campaign'
        : ' · in campaign, differs';
    return `${diceText(body.table)} · ${locationsText(body.table)} · ${body.project}${status}`;
  }
}
