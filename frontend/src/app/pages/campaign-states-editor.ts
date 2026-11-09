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
import { ConfirmDialog } from '../board/confirm-dialog';
import { BoardStore } from '../core/board.store';
import { CampaignState } from '../core/models';
import { Icon } from '../ui/icon';
import { STATE_ICONS, stateIcon } from '../ui/icons';
import { moveItem, RowReorder } from '../ui/row-reorder';

/** The server takes at most this many states, with names of at most this many characters. */
export const MAX_STATES = 24;
export const MAX_STATE_NAME = 40;

/**
 * GM: the campaign's list of PC/NPC states (stunned, prone, ...), each with an icon, whether it can last a number
 * of turns and whether a PC/NPC in it may act. Edited as a draft and saved for the whole campaign; states removed from the list leave every token.
 */
@Component({
  selector: 'app-campaign-states-editor',
  imports: [ConfirmDialog, Icon],
  template: `
    @if (draft().length > 0) {
      <div class="header" aria-hidden="true">
        <span class="turns" title="Can be set for a number of turns, counted down by New turn"
          >Turns</span
        >
        <span
          class="may-act"
          title="Unchecked: a PC/NPC in it is marked as having acted, every turn it is in it"
          >May act</span
        >
      </div>
    }
    <ul class="states">
      @for (state of draft(); track $index; let i = $index) {
        <li
          #row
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
            [attr.aria-label]="'Move ' + (state.name || 'state')"
            title="Drag, or Alt+Up/Down, to move"
            (dragstart)="reorder.start($event, i, row)"
            (dragend)="reorder.end()"
            (keydown)="reorder.key($event, i, draft().length)"
          >
            <app-icon name="grip" [size]="16" />
          </button>
          <div class="picker">
            <button
              type="button"
              class="icon state-icon"
              [attr.aria-label]="'Icon of ' + (state.name || 'the new state') + ': ' + state.icon"
              [attr.aria-expanded]="pickingFor() === i"
              title="Pick the icon shown on the PC/NPC"
              (click)="pickingFor.set(pickingFor() === i ? null : i)"
            >
              <app-icon [name]="iconOf(state.icon)" />
            </button>
            @if (pickingFor() === i) {
              <div
                class="icon-grid"
                role="group"
                aria-label="State icons"
                (keydown.escape)="pickingFor.set(null)"
              >
                @for (icon of icons; track icon) {
                  <button
                    type="button"
                    class="icon"
                    [class.active]="icon === state.icon"
                    [attr.aria-label]="icon"
                    [attr.aria-pressed]="icon === state.icon"
                    [title]="icon"
                    (click)="setIcon(i, icon)"
                  >
                    <app-icon [name]="iconOf(icon)" />
                  </button>
                }
              </div>
            }
          </div>
          <input
            #name
            type="text"
            aria-label="State name"
            placeholder="Name"
            [maxLength]="maxName"
            [value]="state.name"
            (input)="update(i, { name: valueOf($event) })"
          />
          <input
            type="checkbox"
            class="turns"
            [attr.aria-label]="
              'Turns: ' + (state.name || 'the new state') + ' can be set for a number of turns'
            "
            title="Can be set for a number of turns, counted down by New turn"
            [checked]="state.hasDuration"
            (change)="update(i, { hasDuration: checkedOf($event) })"
          />
          <input
            type="checkbox"
            class="may-act"
            [attr.aria-label]="
              'May act: a PC/NPC that is ' + (state.name || 'in the new state') + ' may act'
            "
            title="Unchecked: a PC/NPC in it is marked as having acted, every turn it is in it"
            [checked]="state.mayAct"
            (change)="update(i, { mayAct: checkedOf($event) })"
          />
          <button
            type="button"
            class="icon"
            [attr.aria-label]="'Remove ' + (state.name || 'state')"
            title="Remove from the list"
            (click)="remove(i)"
          >
            <app-icon name="trash" [size]="16" />
          </button>
        </li>
      } @empty {
        <li class="empty">No states. Add one to mark PCs and NPCs with it.</li>
      }
    </ul>

    <div class="actions">
      <button type="button" [disabled]="draft().length >= maxStates" (click)="add()">
        Add state
      </button>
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

    <app-confirm-dialog
      [open]="confirmRemoval() !== null"
      heading="Remove states in use?"
      [message]="confirmRemoval() ?? ''"
      confirmLabel="Save and remove"
      (confirmed)="confirmRemoval.set(null); store()"
      (cancelled)="confirmRemoval.set(null)"
    />
  `,
  styles: `
    .header,
    li {
      display: grid;
      grid-template-columns: auto auto minmax(0, 1fr) 3rem 3.75rem auto;
      align-items: center;
      gap: 0.4rem;
    }
    .header {
      margin-bottom: 0.25rem;
    }
    .header .turns,
    .header .may-act {
      grid-column: 4;
      text-align: center;
      white-space: nowrap;
      color: var(--muted);
      font-size: 0.8rem;
    }
    .header .may-act {
      grid-column: 5;
    }
    .header::after {
      content: '';
      grid-column: 6;
      width: calc(16px + 0.6rem + 2px);
    }
    .states {
      list-style: none;
      margin: 0 0 0.75rem;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
    }
    input.turns,
    input.may-act {
      justify-self: center;
      margin: 0;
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
      display: block;
      color: var(--muted);
    }
    input[type='text'] {
      min-width: 0;
    }
    .icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.3rem;
    }
    .picker {
      position: relative;
    }
    .icon-grid {
      position: absolute;
      top: calc(100% + 0.25rem);
      left: 0;
      z-index: 10;
      display: grid;
      grid-template-columns: repeat(6, 2.2rem);
      gap: 0.25rem;
      padding: 0.4rem;
      background: var(--panel);
      border: 1px solid #ffffff33;
      border-radius: 8px;
      box-shadow: 0 6px 24px #000000a0;
    }
    .icon-grid .active {
      outline: 2px solid var(--accent, #4a90d9);
    }
    .actions {
      display: flex;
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
export class CampaignStatesEditor {
  private readonly board = inject(BoardStore);

  protected readonly icons = STATE_ICONS;
  protected readonly maxStates = MAX_STATES;
  protected readonly maxName = MAX_STATE_NAME;

  private readonly stored = computed<readonly CampaignState[]>(
    () => this.board.board()?.states ?? [],
  );
  /** The list being edited; starts again from the saved list whenever that changes. */
  protected readonly draft = linkedSignal<CampaignState[]>(() =>
    this.stored().map((s) => ({ ...s })),
  );
  protected readonly pickingFor = signal<number | null>(null);
  protected readonly saving = signal(false);
  protected readonly saved = signal(false);
  protected readonly error = signal<string | null>(null);
  /** The question asked before saving takes states off tokens, or null. */
  protected readonly confirmRemoval = signal<string | null>(null);

  private readonly nameInputs = viewChildren<ElementRef<HTMLInputElement>>('name');

  protected readonly dirty = computed(
    () => JSON.stringify(this.draft()) !== JSON.stringify(this.stored()),
  );

  /** Why the draft cannot be saved, or null. */
  protected readonly problem = computed(() => {
    const names = new Set<string>();
    for (const state of this.draft()) {
      const name = state.name.trim().toLowerCase();
      if (!name) {
        return 'Every state needs a name.';
      }
      if (names.has(name)) {
        return `There are two states called ${state.name.trim()}.`;
      }
      names.add(name);
    }
    return null;
  });

  protected iconOf(icon: string) {
    return stateIcon(icon);
  }

  protected update(index: number, change: Partial<CampaignState>): void {
    this.draft.update((list) => list.map((s, i) => (i === index ? { ...s, ...change } : s)));
    this.error.set(null);
  }

  protected setIcon(index: number, icon: string): void {
    this.update(index, { icon });
    this.pickingFor.set(null);
  }

  protected readonly reorder = new RowReorder('application/x-rrpg-campaign-state', (from, to) => {
    this.draft.update((list) => moveItem(list, from, to));
    this.pickingFor.set(null);
  });

  protected remove(index: number): void {
    this.draft.update((list) => list.filter((_, i) => i !== index));
    this.pickingFor.set(null);
  }

  protected add(): void {
    this.draft.update((list) => [
      ...list,
      { id: null, name: '', icon: 'stunned', hasDuration: true, mayAct: true },
    ]);
    this.pickingFor.set(null);
    setTimeout(() => this.nameInputs().at(-1)?.nativeElement.focus());
  }

  protected revert(): void {
    this.draft.set(this.stored().map((s) => ({ ...s })));
    this.error.set(null);
  }

  /** Asks first when saving would take states off PCs or NPCs. */
  protected save(): void {
    const kept = new Set(this.draft().map((s) => s.id));
    const removed = this.stored().filter((s) => s.id && !kept.has(s.id));
    const tokens = (this.board.board()?.maps ?? []).flatMap((m) => m.tokens);
    const inUse = removed.filter((s) =>
      tokens.some((t) => t.states.some((ts) => ts.stateId === s.id)),
    );
    if (inUse.length > 0) {
      const names = inUse.map((s) => s.name).join(', ');
      this.confirmRemoval.set(
        `${names} ${inUse.length === 1 ? 'is' : 'are'} set on PCs or NPCs. Saving takes ${inUse.length === 1 ? 'it' : 'them'} off every one of them.`,
      );
      return;
    }
    void this.store();
  }

  protected async store(): Promise<void> {
    this.saving.set(true);
    this.error.set(null);
    try {
      await this.board.saveCampaignStates(this.draft().map((s) => ({ ...s, name: s.name.trim() })));
      this.saved.set(true);
    } catch (e) {
      this.error.set(
        e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
          ? e.error.message
          : 'Could not save the states.',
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
