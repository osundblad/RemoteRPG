import { Component, computed, ElementRef, inject, viewChildren } from '@angular/core';
import { BoardStore } from '../core/board.store';
import { CampaignCommands } from '../core/commands/campaign-commands';
import {
  MAX_FIELD_CHOICES,
  MAX_FIELD_KEY,
  MAX_FIELD_LABEL,
  MAX_FIELD_VALUE,
  MAX_SHEET_FIELDS,
  SheetField,
} from '../core/models';
import { Icon } from '../ui/icon';
import { SaveBar } from '../ui/save-bar';
import { valueOf } from '../ui/dom-events';
import { CampaignListDraft } from './campaign-draft';
import { SaveRun } from './save-run';

/** A field as the editor holds it: its choices as typed, one per line. */
interface FieldRow {
  key: string;
  label: string;
  choices: string;
}

/** A variable name, as formulas read it: a letter of any language, then letters, digits and _. */
const KEY = /^\p{L}[\p{L}\p{Nd}_]*$/u;

/** The choices typed, one per line, without empty lines. */
function choicesOf(row: FieldRow): string[] {
  return row.choices
    .split('\n')
    .map((c) => c.trim())
    .filter(Boolean);
}

/**
 * GM: the campaign's sheet fields, such as a race: what each sheet can say besides its stats, set on the sheet, shown
 * where the layout puts them and read by formulas by key ({@code $ras}). Edited as a draft and saved for the whole
 * campaign, with its stats as they are saved.
 */
@Component({
  selector: 'app-campaign-fields-editor',
  imports: [SaveBar, Icon],
  template: `
    <p class="hint">
      What each sheet can say besides its stats, such as a race. A formula reads a sheet's value by
      the key, <code>$ras</code>, or with a fallback for sheets without one:
      <code>$ras ?? 'Människa'</code>. With choices (one per line) a sheet picks one; without, it
      takes any short text.
    </p>
    <ul class="fields">
      @for (field of draft(); track $index; let i = $index) {
        <li>
          <div class="line">
            <input
              #fieldKey
              type="text"
              class="key"
              aria-label="Field key"
              placeholder="Key, e.g. ras"
              [maxLength]="maxKey"
              [value]="field.key"
              (input)="update(i, { key: valueOf($event) })"
            />
            <input
              type="text"
              class="label"
              aria-label="Field label"
              placeholder="Label, e.g. Ras"
              [maxLength]="maxLabel"
              [value]="field.label"
              (input)="update(i, { label: valueOf($event) })"
            />
            <button
              type="button"
              class="trash"
              [attr.aria-label]="'Remove ' + (field.key || 'field')"
              title="Remove the field; the sheets' values for it go"
              (click)="remove(i)"
            >
              <app-icon name="trash" [size]="16" />
            </button>
          </div>
          <textarea
            rows="3"
            aria-label="Field choices"
            placeholder="Choices, one per line (none: any text)"
            [value]="field.choices"
            (input)="update(i, { choices: valueOf($event) })"
          ></textarea>
        </li>
      } @empty {
        <li class="empty">No sheet fields.</li>
      }
    </ul>

    <app-save-bar
      [dirty]="fields.dirty()"
      [saving]="saveRun.saving()"
      [saved]="saveRun.saved()"
      [problem]="problem()"
      [error]="saveRun.error()"
      (revert)="revert()"
      (save)="save()"
    >
      <button type="button" [disabled]="draft().length >= maxFields" (click)="add()">
        Add field
      </button>
    </app-save-bar>
  `,
  styles: `
    .hint {
      margin: 0 0 var(--space-sm);
    }
    .fields {
      list-style: none;
      margin: 0 0 var(--space-md);
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: var(--space-md);
    }
    .fields li {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
    }
    .line {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
    }
    .key {
      flex: 0 1 9rem;
      min-width: 0;
      font-family: var(--font-mono);
    }
    .label {
      flex: 1;
      min-width: 0;
    }
    li.empty {
      color: var(--muted);
    }
  `,
})
export class CampaignFieldsEditor {
  private readonly board = inject(BoardStore);
  private readonly campaignCommands = inject(CampaignCommands);

  protected readonly maxKey = MAX_FIELD_KEY;
  protected readonly maxLabel = MAX_FIELD_LABEL;
  protected readonly maxFields = MAX_SHEET_FIELDS;

  /** The fields as saved and as edited. */
  protected readonly fields = new CampaignListDraft<FieldRow>(() =>
    (this.board.board()?.fields ?? []).map((f) => ({
      key: f.key,
      label: f.label ?? '',
      choices: (f.choices ?? []).join('\n'),
    })),
  );
  protected readonly draft = this.fields.draft;
  private readonly keyInputs = viewChildren<ElementRef<HTMLInputElement>>('fieldKey');
  protected readonly saveRun = new SaveRun();

  /** Why the draft cannot be saved, or null; the server checks the same. */
  protected readonly problem = computed(() => {
    const stats = new Set(
      (this.board.board()?.stats ?? []).map((s) => s.abbreviation.trim().toLowerCase()),
    );
    const keys = new Set<string>();
    for (const row of this.draft()) {
      const key = row.key.trim();
      if (!KEY.test(key)) {
        return key
          ? `${key}: a key is a letter, then letters, digits and _.`
          : 'Every field needs a key.';
      }
      const lower = key.toLowerCase();
      if (keys.has(lower)) {
        return `There are two fields called ${key}.`;
      }
      if (stats.has(lower)) {
        return `${key} is the name of a stat.`;
      }
      keys.add(lower);
      const choices = choicesOf(row);
      if (choices.length > MAX_FIELD_CHOICES) {
        return `${key}: at most ${MAX_FIELD_CHOICES} choices.`;
      }
      if (choices.some((c) => c.length > MAX_FIELD_VALUE)) {
        return `${key}: a choice is at most ${MAX_FIELD_VALUE} characters.`;
      }
      const seen = new Set<string>();
      for (const choice of choices) {
        if (seen.has(choice.toLowerCase())) {
          return `${key}: ${choice} is a choice twice.`;
        }
        seen.add(choice.toLowerCase());
      }
    }
    return null;
  });

  protected update(index: number, change: Partial<FieldRow>): void {
    this.fields.update(index, change);
    this.saveRun.error.set(null);
  }

  protected remove(index: number): void {
    this.fields.remove(index);
  }

  protected add(): void {
    this.fields.addAndFocus({ key: '', label: '', choices: '' }, this.keyInputs);
  }

  protected revert(): void {
    this.fields.revert();
    this.saveRun.error.set(null);
  }

  /** Saves the fields; the campaign's stats and derived values stay as they are saved. */
  protected async save(): Promise<void> {
    const fields: SheetField[] = this.draft().map((row) => ({
      key: row.key.trim(),
      ...(row.label.trim() ? { label: row.label.trim() } : {}),
      choices: choicesOf(row),
    }));
    await this.saveRun.run(
      () =>
        this.campaignCommands.saveCampaignStats(
          [...(this.board.board()?.stats ?? [])],
          undefined,
          undefined,
          undefined,
          fields,
        ),
      'Could not save the sheet fields.',
    );
  }

  protected readonly valueOf = valueOf;
}
