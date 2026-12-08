import { Component, computed, ElementRef, inject, signal, viewChildren } from '@angular/core';
import { BoardStore } from '../core/board.store';
import { CampaignCommands } from '../core/commands/campaign-commands';
import { SheetCommands } from '../core/commands/sheet-commands';
import { CampaignSkill } from '../core/models';
import { ConfirmDialog } from '../board/confirm-dialog';
import { Icon } from '../ui/icon';
import { SaveBar } from '../ui/save-bar';
import { RowReorder, ReorderHandle, ReorderRow } from '../ui/row-reorder';
import { CampaignDraft, CampaignListDraft } from './campaign-draft';
import { SaveRun } from './save-run';
import { checkedOf, valueOf } from '../ui/dom-events';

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
 * taken off the list stays on the sheets that have it, and a renamed one is renamed on them. With Track experience per skill,
 * PCs/NPCs collect experience in their skills, counted on their sheets; what the GM gives is held back from the
 * players until granted, which Grant all held experience does for every sheet at once (e.g. when an adventure ends).
 */
@Component({
  selector: 'app-campaign-skills-editor',
  imports: [ReorderRow, ReorderHandle, SaveBar, ConfirmDialog, Icon],
  template: `
    <label class="track">
      <input
        type="checkbox"
        [checked]="trackDraft()"
        (change)="trackDraft.set(checkedOf($event))"
      />
      Track experience per skill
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
          [class.group]="skill.group"
          [appReorderRow]="reorder"
          [reorderIndex]="i"
          [reorderCount]="draft().length"
        >
          <app-reorder-handle
            [label]="'Move ' + (skill.name || (skill.group ? 'group' : 'skill'))"
          />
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
            class="trash"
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

    <app-save-bar
      [dirty]="dirty()"
      [saving]="saveRun.saving()"
      [saved]="saveRun.saved()"
      [problem]="problem()"
      [error]="saveRun.error()"
      (revert)="revert()"
      (save)="save()"
    >
      <button type="button" [disabled]="skillCount() >= maxSkills || full()" (click)="add(false)">
        Add skill
      </button>
      <button type="button" [disabled]="full()" (click)="add(true)">Add group</button>
    </app-save-bar>
  `,
  styles: `
    .track {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      margin-bottom: 0.6rem;
      cursor: pointer;
    }
    .grant {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-sm);
      margin-bottom: 0.6rem;
    }
    .skills {
      list-style: none;
      margin: 0 0 var(--space-md);
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    li {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      padding-left: var(--space-lg);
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
    li.empty {
      padding-left: 0;
      color: var(--muted);
    }
    .name {
      flex: 1;
      min-width: 0;
    }
  `,
})
export class CampaignSkillsEditor {
  private readonly board = inject(BoardStore);
  private readonly campaignCommands = inject(CampaignCommands);
  private readonly sheetCommands = inject(SheetCommands);

  protected readonly maxSkills = MAX_SKILLS;
  protected readonly maxName = MAX_SKILL_NAME;

  /** The skills and groups as saved and as edited. */
  private readonly skills = new CampaignListDraft<CampaignSkill>(
    () => this.board.board()?.skills ?? [],
  );
  /** The list being edited; starts again from the saved list whenever that changes. */
  protected readonly draft = this.skills.draft;
  /** Whether experience is tracked, as saved and as chosen. */
  private readonly track = new CampaignDraft(() => this.board.board()?.trackExperience ?? false);
  protected readonly storedTrack = this.track.stored;
  protected readonly confirmGrant = signal(false);
  protected readonly granting = signal(false);
  /** What Grant all held experience did. */
  protected readonly granted = signal<string | null>(null);
  protected readonly trackDraft = this.track.draft;
  protected readonly saveRun = new SaveRun();

  private readonly nameInputs = viewChildren<ElementRef<HTMLInputElement>>('name');

  protected readonly skillCount = computed(() => this.draft().filter((s) => !s.group).length);
  protected readonly full = computed(() => this.draft().length >= MAX_SKILL_ENTRIES);

  protected readonly dirty = computed(() => this.skills.dirty() || this.track.dirty());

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
    this.saveRun.error.set(null);
    try {
      const count = await this.sheetCommands.grantAllHeldExperience();
      this.granted.set(
        count === 0
          ? 'No character had held experience.'
          : `Granted to ${count} ${count === 1 ? 'character' : 'characters'}.`,
      );
    } catch {
      this.saveRun.error.set('Could not grant the held experience.');
    } finally {
      this.granting.set(false);
    }
  }

  protected update(index: number, name: string): void {
    this.skills.update(index, { name });
    this.saveRun.error.set(null);
  }

  protected readonly reorder = new RowReorder('application/x-rrpg-campaign-skill', (from, to) =>
    this.skills.move(from, to),
  );

  protected remove(index: number): void {
    this.skills.remove(index);
  }

  protected add(group: boolean): void {
    this.skills.addAndFocus({ id: null, name: '', group }, this.nameInputs);
  }

  protected revert(): void {
    this.skills.revert();
    this.track.revert();
    this.saveRun.error.set(null);
  }

  protected async save(): Promise<void> {
    await this.saveRun.run(
      () =>
        this.campaignCommands.saveCampaignSkills(
          this.draft().map((s) => ({ ...s, name: s.name.trim() })),
          this.trackDraft(),
        ),
      'Could not save the skills.',
    );
  }

  protected readonly checkedOf = checkedOf;
  protected readonly valueOf = valueOf;
}
