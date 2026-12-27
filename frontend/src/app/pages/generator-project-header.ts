import {
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  model,
  signal,
  viewChild,
} from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { GeneratorProject } from '../core/generator-models';
import { errorText } from '../core/api-error';
import { GeneratorApiService } from '../core/generator-api.service';
import { Icon } from '../ui/icon';
import { moveFocusWithEdit } from '../ui/inline-edit';
import { BACK_TO_BOARD, BackLink, PageHeader } from '../ui/page-header';
import { UnsavedDrafts } from '../ui/unsaved-drafts';
import { checkedOf, valueOf } from '../ui/dom-events';
import { LimitsService } from '../core/limits';

/**
 * The header bar of a random table project: its name and description, whether others can use it or whose it is,
 * and the links back. The owner changes the name, description and Public in place, in the header, until saved or
 * canceled. On a page that provides {@link UnsavedDrafts}, the changes being made count as unsaved.
 */
@Component({
  selector: 'app-generator-project-header',
  imports: [Icon, PageHeader],
  template: `
    <app-page-header
      bar
      [heading]="editingProject() ? '' : (project()?.name ?? '')"
      [subtitle]="editingProject() ? '' : project()?.description"
      [back]="backLinks"
    >
      @if (editingProject()) {
        <form
          pageHeaderTitle
          class="project-form"
          (submit)="saveProject($event)"
          (keydown.escape)="cancelProjectEdit()"
        >
          <input
            #projectNameField
            type="text"
            aria-label="Project name"
            [attr.maxlength]="limits().tableNameLength"
            required
            [value]="editName()"
            (input)="editName.set(valueOf($event))"
          />
          <input
            type="text"
            class="wide"
            aria-label="Project description"
            placeholder="Description"
            [attr.maxlength]="limits().projectDescriptionLength"
            [value]="editDescription()"
            (input)="editDescription.set(valueOf($event))"
          />
          <label class="check">
            <input
              type="checkbox"
              [checked]="editPublic()"
              (change)="editPublic.set(checkedOf($event))"
            />
            Public
          </label>
          <button type="submit" [disabled]="savingProject() || !editName().trim()">
            {{ savingProject() ? 'Saving...' : 'Save' }}
          </button>
          <button type="button" (click)="cancelProjectEdit()">Cancel</button>
          @if (projectError(); as message) {
            <span class="problem" role="alert">{{ message }}</span>
          }
        </form>
      }
      @if (projectMeta(); as meta) {
        <span pageHeaderTitle class="meta">{{ meta }}</span>
      }
      @if (mine() && !editingProject()) {
        <button
          #editProjectButton
          pageHeaderTitle
          type="button"
          class="icon"
          aria-label="Edit project"
          title="Name, description and whether other game masters can use it"
          (click)="editProject()"
        >
          <app-icon name="edit" />
        </button>
      }
    </app-page-header>
  `,
  styles: `
    :host {
      display: block;
    }
    .meta {
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .check {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs);
    }
    .project-form {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-sm);
      flex: 1;
    }
    .project-form .wide {
      flex: 1;
      min-width: 12rem;
    }
    .project-form .problem {
      flex-basis: 100%;
      margin: 0;
      white-space: pre-wrap;
      font-family: inherit;
    }
  `,
})
export class GeneratorProjectHeader {
  protected readonly limits = inject(LimitsService).limits;
  private readonly api = inject(GeneratorApiService);

  /** The project, null until it is loaded; changed here when its name, description or Public are saved. */
  readonly project = model<GeneratorProject | null>(null);
  protected readonly mine = computed(() => this.project()?.mine ?? false);

  /** Up to the projects, or straight back to the board (with the map icon, to tell the two apart). */
  protected readonly backLinks: readonly BackLink[] = [
    { label: 'Projects', route: '/generator', ariaLabel: 'Back to the projects' },
    { ...BACK_TO_BOARD, icon: 'map' },
  ];
  /** Beside the project's name: whether others can use it, or whose it is. */
  protected readonly projectMeta = computed(() => {
    const p = this.project();
    if (!p || this.editingProject()) {
      return null;
    }
    return p.mine ? (p.isPublic ? 'Public' : 'Private') : `By ${p.ownerName}, read only`;
  });

  private readonly projectEditOpen = signal(false);
  /** Whether the project's name, description and Public are being edited (in the header, until saved or canceled). */
  readonly editingProject = this.projectEditOpen.asReadonly();
  protected readonly editName = signal('');
  protected readonly editDescription = signal('');
  protected readonly editPublic = signal(false);
  protected readonly savingProject = signal(false);
  /** Why the project could not be changed, shown in its form. */
  protected readonly projectError = signal<string | null>(null);
  private readonly projectNameField = viewChild<ElementRef<HTMLInputElement>>('projectNameField');
  private readonly editProjectButton =
    viewChild<ElementRef<HTMLButtonElement>>('editProjectButton');

  /** Whether the open project form differs from the project as saved. */
  private readonly projectFormDirty = computed(() => {
    const p = this.project();
    return (
      this.editingProject() &&
      !!p &&
      (this.editName() !== p.name ||
        this.editDescription() !== p.description ||
        this.editPublic() !== p.isPublic)
    );
  });

  constructor() {
    // The page's drafts: the project's name and description count while they are edited.
    const drafts = inject(UnsavedDrafts, { optional: true });
    if (drafts) {
      inject(DestroyRef).onDestroy(drafts.track(this.projectFormDirty));
    }
    // As every edit in place: the cursor into the name when it opens, back to the edit button when it closes.
    moveFocusWithEdit(
      () => this.editingProject(),
      () => this.projectNameField()?.nativeElement,
      () => this.editProjectButton()?.nativeElement,
    );
  }

  protected readonly checkedOf = checkedOf;
  protected readonly valueOf = valueOf;

  /** Opens the project's name, description and Public for editing, with the cursor in the name. */
  protected editProject(): void {
    const p = this.project();
    if (p) {
      this.editName.set(p.name);
      this.editDescription.set(p.description);
      this.editPublic.set(p.isPublic);
      this.projectError.set(null);
      this.projectEditOpen.set(true);
    }
  }

  /** Cancel or Escape: the project stays as it was, and the focus goes back to its edit button. */
  protected cancelProjectEdit(): void {
    this.projectEditOpen.set(false);
  }

  protected async saveProject(event: Event): Promise<void> {
    event.preventDefault();
    const p = this.project();
    if (!p || this.savingProject() || !this.editName().trim()) {
      return;
    }
    this.savingProject.set(true);
    this.projectError.set(null);
    try {
      this.project.set(
        await firstValueFrom(
          this.api.updateProject(p.id, {
            name: this.editName().trim(),
            description: this.editDescription().trim(),
            isPublic: this.editPublic(),
          }),
        ),
      );
      this.projectEditOpen.set(false);
    } catch (e) {
      this.projectError.set(errorText(e, 'Could not change the project.'));
    } finally {
      this.savingProject.set(false);
    }
  }
}
