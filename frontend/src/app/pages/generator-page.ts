import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ConfirmDialog } from '../board/confirm-dialog';
import { GeneratorProject, SampleSet } from '../core/generator-models';
import { errorText } from '../core/api-error';
import { GeneratorApiService } from '../core/generator-api.service';
import { Icon } from '../ui/icon';
import { PageHeader } from '../ui/page-header';
import { SECTION_HEADING_STYLES } from './page-styles';
import { checkedOf, valueOf } from '../ui/dom-events';
import { LimitsService } from '../core/limits';

/** Wait this long after the last key before searching the public projects. */
const SEARCH_DELAY_MS = 300;

/**
 * GM: the random table projects. Lists the game master's own projects (created, made public or private and deleted
 * here), and finds other game masters' public projects to use read only.
 */
@Component({
  selector: 'app-generator-page',
  imports: [PageHeader, DatePipe, ConfirmDialog, Icon],
  template: `
    <main class="page">
      <app-page-header
        heading="Random tables"
        subtitle="Projects of random tables to roll on: yours, and other game masters' public ones."
      />

      @if (error(); as message) {
        <p class="problem" role="alert">{{ message }}</p>
      }

      <section aria-labelledby="mine-heading">
        <h2 id="mine-heading">My projects</h2>
        @if (loading()) {
          <p class="empty" role="status">Loading projects...</p>
        } @else if (!canOwn()) {
          <p class="banner warning">
            Sign in on the start page to have table projects of your own. You can still use the
            public projects below.
          </p>
        } @else {
          @if (mine().length === 0) {
            <p class="empty">
              No projects yet: create one below{{ found().length ? ', or use a public one' : '' }}.
            </p>
            @if (sampleSets().length) {
              <div class="samples">
                <p class="empty">
                  Or start a project from the sample tables that come with RemoteRPG:
                </p>
                @for (set of sampleSets(); track set.name) {
                  <button type="button" [disabled]="busy()" (click)="startFromSamples(set)">
                    {{ set.name }}: {{ set.tables }} {{ set.tables === 1 ? 'table' : 'tables' }},
                    {{ set.forms }} {{ set.forms === 1 ? 'form' : 'forms' }}
                  </button>
                }
              </div>
            }
          } @else {
            <ul class="plain-list projects">
              @for (project of mine(); track project.id) {
                <li>
                  <button type="button" class="link name" (click)="open(project)">
                    {{ project.name }}
                  </button>
                  <span class="meta">
                    {{ project.tableCount }}
                    {{ project.tableCount === 1 ? 'table' : 'tables' }}{{ formsText(project) }},
                    changed {{ project.updatedAt | date: 'yyyy-MM-dd HH:mm' }}
                  </span>
                  @if (project.description) {
                    <span class="description">{{ project.description }}</span>
                  }
                  <span class="spacer"></span>
                  <label
                    class="public"
                    title="Public projects can be used and downloaded by every game master, but only you change them"
                  >
                    <input
                      type="checkbox"
                      [checked]="project.isPublic"
                      (change)="setPublic(project, $event)"
                    />
                    Public
                  </label>
                  <button
                    type="button"
                    class="trash"
                    [attr.aria-label]="'Delete ' + project.name"
                    title="Delete the project and its tables"
                    (click)="toDelete.set(project)"
                  >
                    <app-icon name="trash" [size]="16" />
                  </button>
                </li>
              }
            </ul>
          }
          <form class="create" (submit)="create($event)">
            <input
              type="text"
              name="name"
              aria-label="New project name"
              placeholder="New project name"
              [attr.maxlength]="limits().tableNameLength"
              required
              [value]="newName()"
              (input)="newName.set(valueOf($event))"
            />
            <input
              type="text"
              name="description"
              class="wide"
              aria-label="Description"
              placeholder="Description (optional)"
              [attr.maxlength]="limits().projectDescriptionLength"
              [value]="newDescription()"
              (input)="newDescription.set(valueOf($event))"
            />
            <label class="public">
              <input
                type="checkbox"
                [checked]="newPublic()"
                (change)="newPublic.set(checkedOf($event))"
              />
              Public
            </label>
            <button type="submit" [disabled]="!newName().trim() || busy()">Create project</button>
          </form>
          @if (createError(); as message) {
            <p class="problem" role="alert">{{ message }}</p>
          }
        }
      </section>

      <section aria-labelledby="public-heading">
        <h2 id="public-heading">Public projects</h2>
        <input
          type="search"
          class="search"
          aria-label="Search public projects"
          placeholder="Search by name, description or game master"
          [value]="query()"
          (input)="search(valueOf($event))"
        />
        @if (searching()) {
          <p class="empty">Searching...</p>
        } @else if (found().length === 0) {
          <p class="empty">
            {{
              query().trim()
                ? 'No public project matches.'
                : 'No public projects of other game masters.'
            }}
          </p>
        } @else {
          <ul class="plain-list projects">
            @for (project of found(); track project.id) {
              <li>
                <button type="button" class="link name" (click)="open(project)">
                  {{ project.name }}
                </button>
                <span class="meta">
                  by {{ project.ownerName }}, {{ project.tableCount }}
                  {{ project.tableCount === 1 ? 'table' : 'tables' }}{{ formsText(project) }}
                </span>
                @if (project.description) {
                  <span class="description">{{ project.description }}</span>
                }
              </li>
            }
          </ul>
        }
      </section>
    </main>

    <app-confirm-dialog
      [open]="toDelete() !== null"
      heading="Delete project?"
      [message]="
        'Project ' +
        (toDelete()?.name ?? '') +
        ' and all of its tables will be permanently deleted. This cannot be undone.'
      "
      confirmLabel="Delete project"
      (confirmed)="deleteProject()"
      (canceled)="toDelete.set(null)"
    />
  `,
  styles: [
    SECTION_HEADING_STYLES,
    `
      .samples {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-sm);
        margin-bottom: var(--space-md);
      }
      .samples .empty {
        flex-basis: 100%;
        margin: 0;
      }
      .empty,
      .meta {
        color: var(--muted);
      }
      h2 {
        margin-top: var(--space-xl);
      }
      ul.projects {
        margin: 0 0 var(--space-md);
        border: 1px solid var(--border);
        border-radius: var(--radius);
        background: var(--panel);
      }
      ul.projects li {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: var(--space-sm) var(--space-md);
        padding: var(--space-md) var(--space-lg);
        border-bottom: 1px solid var(--border);
      }
      ul.projects li:last-child {
        border-bottom: 0;
      }
      .meta {
        font-size: var(--text-sm);
      }
      .description {
        flex-basis: 100%;
        color: var(--muted);
        font-size: var(--text-sm);
      }
      button.link {
        font-weight: 600;
      }
      .public {
        display: inline-flex;
        align-items: center;
        gap: var(--space-xs);
        font-size: var(--text-sm);
      }
      form.create {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-sm);
      }
      form.create .wide {
        flex: 1;
        min-width: 14rem;
      }
      .search {
        width: min(28rem, 100%);
        margin-bottom: 0.6rem;
      }
    `,
  ],
})
export class GeneratorPage implements OnInit {
  private readonly limitsService = inject(LimitsService);
  protected readonly limits = this.limitsService.limits;
  /** Why no project could be created, shown beside the form for it: the list above may be long. */
  protected readonly createError = signal<string | null>(null);
  private readonly router = inject(Router);
  private readonly api = inject(GeneratorApiService);

  protected readonly loading = signal(true);
  protected readonly canOwn = signal(false);
  protected readonly mine = signal<GeneratorProject[]>([]);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly newName = signal('');
  protected readonly newDescription = signal('');
  protected readonly newPublic = signal(false);
  protected readonly toDelete = signal<GeneratorProject | null>(null);
  /** The sample sets that come with the app, offered while the GM has no projects of their own. */
  protected readonly sampleSets = signal<SampleSet[]>([]);

  protected readonly query = signal('');
  protected readonly found = signal<GeneratorProject[]>([]);
  protected readonly searching = signal(false);
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  private searchCount = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.searchTimer));
  }

  ngOnInit(): void {
    void this.loadMine();
    void this.runSearch('');
  }

  protected readonly checkedOf = checkedOf;
  protected readonly valueOf = valueOf;

  /** ", 2 forms" after the table count, nothing without forms. */
  protected formsText(project: GeneratorProject): string {
    const n = project.formCount ?? 0;
    return n === 0 ? '' : `, ${n} ${n === 1 ? 'form' : 'forms'}`;
  }

  protected open(project: GeneratorProject): void {
    void this.router.navigate(['/generator', project.id]);
  }

  protected async create(event: Event): Promise<void> {
    event.preventDefault();
    const name = this.newName().trim();
    if (!name) {
      return;
    }
    const full = this.limitsService.roomProblem('projectsPerUser', this.mine().length, 1);
    this.createError.set(full && `${full}. Delete one first`);
    if (full) {
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      const project = await firstValueFrom(
        this.api.createProject({
          name,
          description: this.newDescription().trim(),
          isPublic: this.newPublic(),
        }),
      );
      this.newName.set('');
      this.newDescription.set('');
      this.newPublic.set(false);
      this.open(project);
    } catch (e) {
      this.createError.set(errorText(e, 'Could not create the project.'));
    } finally {
      this.busy.set(false);
    }
  }

  /** Makes a project named after the sample set, adds the set's tables and forms to it and opens it. */
  protected async startFromSamples(set: SampleSet): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      const project = await firstValueFrom(
        this.api.createProject({
          name: set.name,
          description: 'The sample tables that come with RemoteRPG',
          isPublic: false,
        }),
      );
      try {
        await firstValueFrom(this.api.addSamples(project.id, set.name));
      } catch (e) {
        // Said here, with the project in the list: its page would not know of it
        await this.loadMine();
        this.error.set(errorText(e, 'Could not add the sample tables.'));
        return;
      }
      this.open(project);
    } catch (e) {
      this.error.set(errorText(e, 'Could not create the project.'));
    } finally {
      this.busy.set(false);
    }
  }

  protected async setPublic(project: GeneratorProject, event: Event): Promise<void> {
    const isPublic = checkedOf(event);
    this.error.set(null);
    try {
      const updated = await firstValueFrom(
        this.api.updateProject(project.id, {
          name: project.name,
          description: project.description,
          isPublic,
        }),
      );
      this.mine.update((list) => list.map((p) => (p.id === updated.id ? updated : p)));
    } catch (e) {
      (event.target as HTMLInputElement).checked = project.isPublic;
      this.error.set(errorText(e, 'Could not change the project.'));
    }
  }

  protected async deleteProject(): Promise<void> {
    const project = this.toDelete();
    this.toDelete.set(null);
    if (!project) {
      return;
    }
    this.error.set(null);
    try {
      await firstValueFrom(this.api.deleteProject(project.id));
      this.mine.update((list) => list.filter((p) => p.id !== project.id));
    } catch (e) {
      this.error.set(errorText(e, 'Could not delete the project.'));
    }
  }

  protected search(query: string): void {
    this.query.set(query);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => void this.runSearch(query), SEARCH_DELAY_MS);
  }

  private async loadMine(): Promise<void> {
    try {
      const result = await firstValueFrom(this.api.myProjects());
      this.canOwn.set(result.canOwn);
      this.mine.set(result.projects);
      if (result.canOwn && result.projects.length === 0) {
        void this.loadSampleSets();
      }
    } catch (e) {
      this.error.set(errorText(e, 'Could not load your projects.'));
    } finally {
      this.loading.set(false);
    }
  }

  /** The sample sets to offer; without them (an older server, say) there is just nothing to offer. */
  private async loadSampleSets(): Promise<void> {
    this.sampleSets.set(await firstValueFrom(this.api.samples()).catch(() => []));
  }

  private async runSearch(query: string): Promise<void> {
    const count = ++this.searchCount;
    this.searching.set(true);
    try {
      const found = await firstValueFrom(this.api.searchPublic(query.trim()));
      if (count === this.searchCount) {
        this.found.set(found);
      }
    } catch (e) {
      if (count === this.searchCount) {
        this.error.set(errorText(e, 'Could not search the public projects.'));
      }
    } finally {
      if (count === this.searchCount) {
        this.searching.set(false);
      }
    }
  }
}
