import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  computed,
  ElementRef,
  inject,
  linkedSignal,
  signal,
  viewChildren,
} from '@angular/core';
import { BoardStore } from '../core/board.store';
import { CampaignSkill } from '../core/models';
import { ConfirmDialog } from '../board/confirm-dialog';
import { Icon } from '../ui/icon';
import { moveItem, RowReorder } from '../ui/row-reorder';

/**
 * The server takes at most this many skills, and this many entries with the groups, with names of at most this many
 * characters.
 */
export const MAX_SKILLS = 100;
export const MAX_SKILL_ENTRIES = 150;
export const MAX_SKILL_NAME = 40;

/**
 * GM: the campaign's list of skills, which every downloaded sheet file lists, with named groups between them (comments
 * in the files). Edited as a draft and saved for the whole campaign. Sheets keep their values by skill name: a skill
 * taken off the list stays on the sheets that have it, and a renamed one is renamed on them. With Track experience,
 * PCs/NPCs collect experience in their skills, counted on their sheets; what the GM gives is held back from the
 * players until granted, which Grant all held experience does for every sheet at once (e.g. when an adventure ends).
 */
@Component({
  selector: 'app-campaign-skills-editor',
  imports: [ConfirmDialog, Icon],
  template: `
    <label class="track">
      <input
        type="checkbox"
        [checked]="trackDraft()"
        (change)="trackDraft.set(checkedOf($event))"
      />
      Track experience
      <span class="hint">(+ and - by every skill on the sheets)</span>
    </label>
    @if (storedTrack()) {
      <div class="grant">
        <button type="button" [disabled]="granting()" (click)="confirmGrant.set(true)">
          Grant all held experience
        </button>
        <span class="hint"
          >The experience you gave stays hidden from the players until granted.</span
        >
        @if (granted(); as text) {
          <span class="saved" role="status">{{ text }}</span>
        }
      </div>
    }
    <app-confirm-dialog
      [open]="confirmGrant()"
      heading="Grant all held experience?"
      message="Every PC and NPC gets the experience you have held back in their skills, and the players see it. This cannot be undone."
      confirmLabel="Grant"
      (confirmed)="grant()"
      (cancelled)="confirmGrant.set(false)"
    />
    <ul class="skills">
      @for (skill of draft(); track $index; let i = $index) {
        <li
          #row
          [class.group]="skill.group"
          [class.drop-before]="reorder.dropAt()?.index === i && !reorder.dropAt()?.after"
          [class.drop-after]="reorder.dropAt()?.index === i && reorder.dropAt()?.after"
          (dragover)="reorder.over($event, i)"
          (dragleave)="reorder.leave($event)"
          (drop)="reorder.drop($event, i)"
        >
          <button
            type="button"
            class="icon handle"
            draggable="true"
            data-reorder-handle
            [attr.aria-label]="'Move ' + (skill.name || (skill.group ? 'group' : 'skill'))"
            title="Drag, or Alt+Up/Down, to move"
            (dragstart)="reorder.start($event, i, row)"
            (dragend)="reorder.end()"
            (keydown)="reorder.key($event, i, draft().length)"
          >
            <app-icon name="grip" [size]="16" />
          </button>
          <input
            #name
            type="text"
            class="name"
            [attr.aria-label]="skill.group ? 'Group name' : 'Skill name'"
            [placeholder]="skill.group ? 'Group' : 'Skill'"
            [title]="skill.group ? 'A comment above the skills of the group in sheet files' : ''"
            [maxLength]="maxName"
            [value]="skill.name"
            (input)="update(i, valueOf($event))"
          />
          <button
            type="button"
            class="icon"
            [attr.aria-label]="'Remove ' + (skill.name || (skill.group ? 'group' : 'skill'))"
            title="Remove from the list"
            (click)="remove(i)"
          >
            <app-icon name="trash" [size]="16" />
          </button>
        </li>
      } @empty {
        <li class="empty">No skills. Add the ones every sheet file should list.</li>
      }
    </ul>

    <div class="actions">
      <button type="button" [disabled]="skillCount() >= maxSkills || full()" (click)="add(false)">
        Add skill
      </button>
      <button type="button" [disabled]="full()" (click)="add(true)">Add group</button>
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
    .track {
      display: flex;
      align-items: center;
      gap: 0.4rem;
      margin-bottom: 0.6rem;
      cursor: pointer;
    }
    .hint {
      color: var(--muted);
      font-size: 0.85rem;
    }
    .grant {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem;
      margin-bottom: 0.6rem;
    }
    .skills {
      list-style: none;
      margin: 0 0 0.75rem;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
    }
    li {
      display: flex;
      align-items: center;
      gap: 0.4rem;
      padding-left: 1.25rem;
    }
    li.group {
      padding-left: 0;
      margin-top: 0.4rem;
    }
    li.group:first-child {
      margin-top: 0;
    }
    li.group .name {
      font-weight: 600;
      border-style: dashed;
    }
    li.drop-before {
      box-shadow: 0 -2px 0 var(--accent);
    }
    li.drop-after {
      box-shadow: 0 2px 0 var(--accent);
    }
    .handle {
      cursor: grab;
      color: var(--muted);
    }
    li.empty {
      padding-left: 0;
      color: var(--muted);
    }
    .name {
      flex: 1;
      min-width: 0;
    }
    .icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.3rem;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem;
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
export class CampaignSkillsEditor {
  private readonly board = inject(BoardStore);

  protected readonly maxSkills = MAX_SKILLS;
  protected readonly maxName = MAX_SKILL_NAME;

  private readonly stored = computed<readonly CampaignSkill[]>(
    () => this.board.board()?.skills ?? [],
  );
  /** The list being edited; starts again from the saved list whenever that changes. */
  protected readonly draft = linkedSignal<CampaignSkill[]>(() =>
    this.stored().map((s) => ({ ...s })),
  );
  protected readonly storedTrack = computed(() => this.board.board()?.trackExperience ?? false);
  protected readonly confirmGrant = signal(false);
  protected readonly granting = signal(false);
  /** What Grant all held experience did. */
  protected readonly granted = signal<string | null>(null);
  protected readonly trackDraft = linkedSignal(() => this.storedTrack());
  protected readonly saving = signal(false);
  protected readonly saved = signal(false);
  protected readonly error = signal<string | null>(null);

  private readonly nameInputs = viewChildren<ElementRef<HTMLInputElement>>('name');

  protected readonly skillCount = computed(() => this.draft().filter((s) => !s.group).length);
  protected readonly full = computed(() => this.draft().length >= MAX_SKILL_ENTRIES);

  protected readonly dirty = computed(
    () =>
      JSON.stringify(this.draft()) !== JSON.stringify(this.stored()) ||
      this.trackDraft() !== this.storedTrack(),
  );

  /** Why the draft cannot be saved, or null. */
  protected readonly problem = computed(() => {
    const names = new Set<string>();
    for (const skill of this.draft()) {
      const name = skill.name.trim().toLowerCase();
      if (!name) {
        return skill.group ? 'Every group needs a name.' : 'Every skill needs a name.';
      }
      if (skill.group) {
        continue;
      }
      if (names.has(name)) {
        return `There are two skills called ${skill.name.trim()}.`;
      }
      names.add(name);
    }
    return null;
  });

  protected async grant(): Promise<void> {
    this.confirmGrant.set(false);
    this.granting.set(true);
    this.granted.set(null);
    this.error.set(null);
    try {
      const count = await this.board.grantAllHeldExperience();
      this.granted.set(
        count === 0
          ? 'No character had held experience.'
          : `Granted to ${count} ${count === 1 ? 'character' : 'characters'}.`,
      );
    } catch {
      this.error.set('Could not grant the held experience.');
    } finally {
      this.granting.set(false);
    }
  }

  protected update(index: number, name: string): void {
    this.draft.update((list) => list.map((s, i) => (i === index ? { ...s, name } : s)));
    this.error.set(null);
  }

  protected readonly reorder = new RowReorder('application/x-rrpg-campaign-skill', (from, to) => {
    this.draft.update((list) => moveItem(list, from, to));
  });

  protected remove(index: number): void {
    this.draft.update((list) => list.filter((_, i) => i !== index));
  }

  protected add(group: boolean): void {
    this.draft.update((list) => [...list, { id: null, name: '', group }]);
    setTimeout(() => this.nameInputs().at(-1)?.nativeElement.focus());
  }

  protected revert(): void {
    this.draft.set(this.stored().map((s) => ({ ...s })));
    this.trackDraft.set(this.storedTrack());
    this.error.set(null);
  }

  protected async save(): Promise<void> {
    this.saving.set(true);
    this.error.set(null);
    try {
      await this.board.saveCampaignSkills(
        this.draft().map((s) => ({ ...s, name: s.name.trim() })),
        this.trackDraft(),
      );
      this.saved.set(true);
    } catch (e) {
      this.error.set(
        e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
          ? e.error.message
          : 'Could not save the skills.',
      );
    } finally {
      this.saving.set(false);
    }
  }

  protected valueOf(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected checkedOf(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }
}
