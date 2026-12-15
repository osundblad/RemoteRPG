import {
  Component,
  computed,
  effect,
  ElementRef,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { MAX_HIT_LOCATION_NAME } from '../core/hit-table-checks';
import { HitLocationTable } from '../core/models';
import { valueOf } from '../ui/dom-events';
import { Modal, ModalActions } from '../ui/modal';

/** A table project's table copied to a campaign that has a table of its name: see {@link HitTableClashDialog}. */
export interface TableClash {
  /** The campaign's table of the name. */
  existing: HitLocationTable;
  /** The project's name. */
  project: string;
  /** The campaign table's locations Replace would take away, and how many PCs and NPCs have HP at each. */
  lost: { name: string; holders: number }[];
}

/**
 * Asks what to do with a table project's hit location table copied to a campaign that has a table of its name:
 * replace the campaign's (its locations of the same number and name keep their HP), copy it under another name (Copy
 * as…, with a name field), or leave it. It names the locations whose HP Replace would lose, with how many PCs and NPCs
 * have HP there; Copy as… is then the button Enter takes.
 */
@Component({
  selector: 'app-hit-table-clash-dialog',
  imports: [Modal, ModalActions],
  template: `
    <app-modal [heading]="'Replace ' + name() + ' in the campaign?'" (cancelled)="cancelled.emit()">
      @if (losing()) {
        <p class="message">
          Replacing it with {{ clash().project }}'s table loses, once saved, the HP and damage at
          the locations that table has no match for (by number and name):
        </p>
        <ul class="lost">
          @for (l of clash().lost; track $index) {
            <li>{{ l.name }}{{ l.holders ? ': ' + holdersText(l.holders) : '' }}</li>
          }
        </ul>
        <p class="message">Copy it under another name to keep both.</p>
      } @else {
        <p class="message">
          The campaign already has a table named {{ name() }}. Replace it with
          {{ clash().project }}'s, or copy that under another name. Replacing keeps PCs' and NPCs'
          HP: the locations match by number and name.{{ goneText() }}
        </p>
      }
      @if (naming()) {
        <label class="field"
          >Name in the campaign
          <input
            #nameField
            [attr.maxlength]="maxName"
            [value]="newName()"
            (input)="newName.set(valueOf($event)); problem.set(null)"
            (keydown.enter)="copyAs()"
          />
        </label>
        @if (problem(); as text) {
          <p class="problem" role="alert">{{ text }}</p>
        }
      }
      <app-modal-actions>
        <button type="button" (click)="cancelled.emit()">Cancel</button>
        @if (naming()) {
          <button type="button" class="primary" [disabled]="!newName().trim()" (click)="copyAs()">
            Copy
          </button>
        } @else {
          @if (losing()) {
            <button type="button" (click)="replaced.emit()">Replace</button>
            <button
              type="button"
              class="primary"
              [disabled]="!room()"
              [title]="roomTitle()"
              (click)="startNaming()"
            >
              Copy as…
            </button>
          } @else {
            <button
              type="button"
              [disabled]="!room()"
              [title]="roomTitle()"
              (click)="startNaming()"
            >
              Copy as…
            </button>
            <button type="button" class="primary" (click)="replaced.emit()">Replace</button>
          }
        }
      </app-modal-actions>
    </app-modal>
  `,
  styles: `
    .message {
      margin: 0 0 var(--space-sm);
    }
    .lost {
      margin: 0 0 var(--space-sm);
      padding-left: 1.2rem;
    }
    .problem {
      margin: var(--space-xs) 0 0;
    }
  `,
})
export class HitTableClashDialog {
  readonly clash = input.required<TableClash>();
  /** The names of the campaign's tables, which a copy may not take (ignoring case). */
  readonly takenNames = input<readonly string[]>([]);
  /** Whether the campaign has room for another table, which Copy as… needs. */
  readonly room = input(true);
  /** Replace: the project's table in the place of the campaign's. */
  readonly replaced = output<void>();
  /** Copy as…: the project's table under this name, after the campaign's others. */
  readonly copied = output<string>();
  readonly cancelled = output<void>();

  protected readonly maxName = MAX_HIT_LOCATION_NAME;
  protected readonly name = computed(() => this.clash().existing.name.trim());
  /** Whether Replace would take HP that PCs or NPCs have. */
  protected readonly losing = computed(() => this.clash().lost.some((l) => l.holders > 0));
  protected readonly naming = signal(false);
  protected readonly newName = signal('');
  protected readonly problem = signal<string | null>(null);
  private readonly nameField = viewChild<ElementRef<HTMLInputElement>>('nameField');

  protected readonly valueOf = valueOf;

  constructor() {
    effect(() => {
      const field = this.nameField()?.nativeElement;
      if (field) {
        field.focus();
        field.select();
      }
    });
  }

  /** Locations Replace takes away that nobody has HP at, told in passing. */
  protected readonly goneText = computed(() => {
    const names = this.clash().lost.map((l) => l.name);
    if (!names.length) {
      return '';
    }
    const list =
      names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
    return ` ${list} ${names.length === 1 ? 'goes' : 'go'}, which nobody has HP at.`;
  });

  protected roomTitle(): string {
    return this.room() ? '' : 'The campaign has as many hit location tables as it may (12)';
  }

  protected holdersText(n: number): string {
    return n === 1 ? '1 PC or NPC has HP there' : `${n} PCs and NPCs have HP there`;
  }

  protected startNaming(): void {
    this.newName.set(freeName(this.name(), this.takenNames(), MAX_HIT_LOCATION_NAME));
    this.naming.set(true);
  }

  protected copyAs(): void {
    const name = this.newName().trim();
    if (!name) {
      return;
    }
    if (this.takenNames().some((t) => t.trim().toLowerCase() === name.toLowerCase())) {
      this.problem.set(`The campaign has a table called ${name} too.`);
      return;
    }
    this.copied.emit(name);
  }
}

/** The first of "Kentaurer 2", "Kentaurer 3", ... no table has, cut to fit {@code max}. */
export function freeName(base: string, taken: readonly string[], max: number): string {
  const names = new Set(taken.map((t) => t.trim().toLowerCase()));
  for (let n = 2; ; n++) {
    const suffix = ` ${n}`;
    const name = `${base.slice(0, max - suffix.length).trim()}${suffix}`;
    if (!names.has(name.toLowerCase())) {
      return name;
    }
  }
}
