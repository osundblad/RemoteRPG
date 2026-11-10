import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ConfirmDialog } from '../board/confirm-dialog';
import { GeneratorProject } from '../core/generator';
import { errorText, GeneratorApiService } from '../core/generator-api.service';
import { Icon } from '../ui/icon';

/** Wait this long after the last key before searching the public projects. */
const SEARCH_DELAY_MS = 300;

/**
 * GM: the random table projects. Lists the game master's own projects (created, made public or private and deleted
 * here), and finds other game masters' public projects to use read only.
 */
@Component({
  selector: 'app-generator-page',
  imports: [DatePipe, ConfirmDialog, Icon],
  template: `
    <main>
      <header>
        <div>
          <h1>Random tables</h1>
          <p>Projects of random tables to roll on: yours, and other game masters' public ones.</p>
        </div>
        <button
          type="button"
          class="icon"
          aria-label="Back to board"
          title="Back to board"
          (click)="router.navigate(['/board'])"
        >
          <app-icon name="back" />
        </button>
      </header>

      @if (error(); as message) {
        <p class="error" role="alert">{{ message }}</p>
      }

      <section aria-labelledby="mine-heading">
        <h2 id="mine-heading">My projects</h2>
        @if (loading()) {
          <p class="empty">Loading projects...</p>
        } @else if (!canOwn()) {
          <p class="notice">
            Sign in with Google on the start page to have table projects of your own. You can still
            use the public projects below.
          </p>
        } @else {
          @if (mine().length === 0) {
            <p class="empty">No projects yet. Create one below, or start from a public one.</p>
          } @else {
            <ul class="projects">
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
              placeholder="New project, e.g. Enchanted wood"
              maxlength="100"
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
              maxlength="2000"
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
          <ul class="projects">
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
      (cancelled)="toDelete.set(null)"
    />
  `,
  styles: `
    main {
      max-width: 1100px;
      margin: 0 auto;
      padding: 2rem 1rem;
    }
    header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      margin-bottom: 1.5rem;
    }
    h1,
    header p {
      margin: 0;
    }
    header p,
    .empty,
    .meta {
      color: var(--muted);
    }
    h2 {
      font-size: 1.1rem;
      margin: 1.5rem 0 0.6rem;
    }
    .icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.35rem 0.6rem;
    }
    .error {
      color: #ff8a8a;
    }
    .notice {
      padding: 0.6rem 0.9rem;
      border-radius: 8px;
      background: #3a331f;
    }
    ul.projects {
      list-style: none;
      margin: 0 0 0.75rem;
      padding: 0;
      border: 1px solid #ffffff22;
      border-radius: 10px;
      background: var(--panel);
    }
    ul.projects li {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 0.4rem 0.8rem;
      padding: 0.65rem 0.9rem;
      border-bottom: 1px solid #ffffff16;
    }
    ul.projects li:last-child {
      border-bottom: 0;
    }
    .meta {
      font-size: 0.85rem;
    }
    .description {
      flex-basis: 100%;
      color: var(--muted);
      font-size: 0.9rem;
    }
    .spacer {
      flex: 1;
    }
    button.link {
      background: none;
      border: 0;
      padding: 0;
      color: var(--accent);
      cursor: pointer;
      font: inherit;
      font-weight: 600;
    }
    .public {
      display: inline-flex;
      align-items: center;
      gap: 0.3rem;
      font-size: 0.9rem;
    }
    form.create {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem;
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
})
export class GeneratorPage implements OnInit {
  protected readonly router = inject(Router);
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

  protected valueOf(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  /** ", 2 forms" after the table count, nothing without forms. */
  protected formsText(project: GeneratorProject): string {
    const n = project.formCount ?? 0;
    return n === 0 ? '' : `, ${n} ${n === 1 ? 'form' : 'forms'}`;
  }

  protected checkedOf(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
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
      this.error.set(errorText(e, 'Could not create the project.'));
    } finally {
      this.busy.set(false);
    }
  }

  protected async setPublic(project: GeneratorProject, event: Event): Promise<void> {
    const isPublic = this.checkedOf(event);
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
    } catch (e) {
      this.error.set(errorText(e, 'Could not load your projects.'));
    } finally {
      this.loading.set(false);
    }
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
