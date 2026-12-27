import { Component, effect, ElementRef, inject, signal, viewChild } from '@angular/core';
import { errorText } from '../core/api-error';
import { CreatureLibrary } from '../core/creature-library';
import { hasDice } from '../core/creature-form';
import { creatureNamed, endsInNumber } from '../core/creatures';
import { Modal, ModalActions } from '../ui/modal';
import { valueOf } from '../ui/dom-events';
import { CreatureSaving } from './creature-saving';
import { LimitsService } from '../core/limits';

/**
 * Asks what to do with a creature saved to the library under a name it has already: replace that one, save this one
 * under another name (Save as…, with a name field), or leave it. Replacing a creature that rolls its values loses
 * them, which it says, and Save as… is then the button Enter takes.
 */
@Component({
  selector: 'app-creature-clash-dialog',
  imports: [Modal, ModalActions],
  template: `
    @if (saving.clash(); as clash) {
      <app-modal
        [heading]="'Replace ' + clash.existing.name + ' in the campaign?'"
        (canceled)="cancel()"
      >
        @if (rolls(clash.existing.form)) {
          <p class="message">
            {{ clash.existing.name }} rolls its values. Replacing it saves this NPC's numbers, and
            every {{ clash.existing.name }} added later is the same.
          </p>
        } @else {
          <p class="message">
            The campaign already has a creature named {{ clash.existing.name }}. Replace it with
            this one, or save this one under another name.
          </p>
        }
        @if (naming()) {
          <label class="field"
            >Name in the campaign
            <input
              #nameField
              [attr.maxlength]="limits().creatureNameLength"
              [value]="name()"
              (input)="name.set(valueOf($event)); problem.set(null)"
              (keydown.enter)="saveAs()"
            />
          </label>
          @if (problem(); as text) {
            <p class="problem" role="alert">{{ text }}</p>
          }
        }
        <app-modal-actions>
          <button type="button" (click)="cancel()">Cancel</button>
          @if (naming()) {
            <button type="button" class="primary" [disabled]="!name().trim()" (click)="saveAs()">
              Save
            </button>
          } @else {
            @if (rolls(clash.existing.form)) {
              <!-- Replacing one that rolls loses its dice: saving under another name comes first. -->
              <button type="button" (click)="saving.replace()">Replace</button>
              <button type="button" class="primary" (click)="startNaming(clash.existing.name)">
                Save as…
              </button>
            } @else {
              <button type="button" (click)="startNaming(clash.existing.name)">Save as…</button>
              <button type="button" class="primary" (click)="saving.replace()">Replace</button>
            }
          }
        </app-modal-actions>
      </app-modal>
    }
  `,
  styles: `
    .message {
      margin: 0 0 var(--space-sm);
    }
    .problem {
      margin: var(--space-xs) 0 0;
    }
  `,
})
export class CreatureClashDialog {
  protected readonly saving = inject(CreatureSaving);
  private readonly library = inject(CreatureLibrary);
  protected readonly naming = signal(false);
  protected readonly name = signal('');
  protected readonly problem = signal<string | null>(null);
  protected readonly limits = inject(LimitsService).limits;
  protected readonly valueOf = valueOf;
  protected readonly rolls = hasDice;
  private readonly nameField = viewChild<ElementRef<HTMLInputElement>>('nameField');

  constructor() {
    // The name field takes the cursor as Save as… shows it.
    effect(() => this.nameField()?.nativeElement.focus());
  }

  protected startNaming(taken: string): void {
    this.name.set(`${taken} `);
    this.problem.set(null);
    this.naming.set(true);
  }

  /** Saves under the name typed, unless it ends in a number or the library has it; the server checks it too. */
  protected async saveAs(): Promise<void> {
    const name = this.name().trim();
    if (!name) {
      return;
    }
    if (endsInNumber(name)) {
      this.problem.set(
        "A creature's name can't end in a number: the NPCs made from it are numbered.",
      );
      return;
    }
    if (creatureNamed(this.library.creatures(), name)) {
      this.problem.set(`The campaign already has a creature named ${name}.`);
      return;
    }
    try {
      await this.saving.saveAs(name);
      this.naming.set(false);
    } catch (e) {
      this.problem.set(errorText(e, 'Could not save it under that name.'));
    }
  }

  protected cancel(): void {
    this.naming.set(false);
    this.saving.cancel();
  }
}
