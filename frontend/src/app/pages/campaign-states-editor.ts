import { Component, computed, ElementRef, inject, signal, viewChildren } from '@angular/core';
import { ConfirmDialog } from '../board/confirm-dialog';
import { BoardStore } from '../core/board.store';
import { CampaignCommands } from '../core/commands/campaign-commands';
import { CampaignState, StateCountsAt } from '../core/models';
import { Icon } from '../ui/icon';
import { SaveBar } from '../ui/save-bar';
import { STATE_ICONS, stateIcon } from '../ui/icons';
import { RowReorder, ReorderHandle, ReorderRow } from '../ui/row-reorder';
import { CampaignListDraft } from './campaign-draft';
import { SaveRun } from './save-run';
import { checkedOf, valueOf } from '../ui/dom-events';

/** The server takes at most this many states, with names of at most this many characters. */
export const MAX_STATES = 24;
export const MAX_STATE_NAME = 40;

/** When a state's turns count down, as the Counts down select offers it. */
const COUNTS_AT: readonly { value: StateCountsAt; label: string }[] = [
  { value: 'NEW_ROUND', label: 'At each new round' },
  { value: 'TURN_START', label: 'At the start of its turn' },
  { value: 'TURN_END', label: 'At the end of its turn' },
];

/** Why the turns count down when they do, on the Counts down select. */
const COUNTS_AT_TITLE =
  "When a turn of the state is counted off. At the start or end of its turn: in a fight, at its PC/NPC's own turn; " +
  'elsewhere, and for PCs/NPCs not in the fight, at the new turn (or round).';

/**
 * GM: the campaign's list of PC/NPC states (stunned, prone, ...), each with an icon, whether it can last a number
 * of turns and when those count down, and whether a PC/NPC in it may act. Edited as a draft and saved for the whole
 * campaign; states removed from the list leave every token.
 */
@Component({
  selector: 'app-campaign-states-editor',
  imports: [ReorderRow, ReorderHandle, SaveBar, ConfirmDialog, Icon],
  template: `
    @if (draft().length > 0) {
      <div class="header" aria-hidden="true">
        <span class="turns" title="Can be set for a number of turns, counted down by New turn"
          >Turns</span
        >
        <span class="counts-at" [title]="countsAtTitle">Counts down</span>
        <span
          class="may-act"
          title="Unchecked: a PC/NPC in it is marked as having acted, every turn it is in it"
          >May act</span
        >
      </div>
    }
    <ul class="states">
      @for (state of draft(); track $index; let i = $index) {
        <li [appReorderRow]="reorder" [reorderIndex]="i" [reorderCount]="draft().length">
          <app-reorder-handle [label]="'Move ' + (state.name || 'state')" />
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
                class="icon-grid floating"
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
          @if (state.hasDuration) {
            <select
              class="counts-at"
              [attr.aria-label]="
                'Counts down: when the turns of ' + (state.name || 'the new state') + ' count down'
              "
              [title]="countsAtTitle"
              (change)="update(i, { countsAt: countsAtOf($event) })"
            >
              @for (c of countsAt; track c.value) {
                <option [value]="c.value" [selected]="c.value === (state.countsAt ?? 'NEW_ROUND')">
                  {{ c.label }}
                </option>
              }
            </select>
          } @else {
            <span class="counts-at"></span>
          }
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
            class="trash"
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

    <app-save-bar
      [dirty]="dirty()"
      [saving]="saveRun.saving()"
      [saved]="saveRun.saved()"
      [problem]="problem()"
      [error]="saveRun.error()"
      (revert)="revert()"
      (save)="save()"
    >
      <button type="button" [disabled]="draft().length >= maxStates" (click)="add()">
        Add state
      </button>
    </app-save-bar>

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
      grid-template-columns: auto auto minmax(0, 1fr) 3rem minmax(0, 13rem) 3.75rem auto;
      align-items: center;
      gap: var(--space-sm);
    }
    .header {
      margin-bottom: var(--space-xs);
    }
    .header .turns,
    .header .counts-at,
    .header .may-act {
      grid-column: 4;
      text-align: center;
      white-space: nowrap;
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .header .counts-at {
      grid-column: 5;
      text-align: left;
    }
    .header .may-act {
      grid-column: 6;
    }
    /* As wide as the trashcan button below it. */
    .header::after {
      content: '';
      grid-column: 7;
      width: calc(16px + 2 * var(--space-xs) + 2px);
    }
    select.counts-at {
      min-width: 0;
    }
    .states {
      list-style: none;
      margin: 0 0 var(--space-md);
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    input.turns,
    input.may-act {
      justify-self: center;
      margin: 0;
    }
    li.empty {
      display: block;
      color: var(--muted);
    }
    input[type='text'] {
      min-width: 0;
    }
    .picker {
      position: relative;
    }
    .icon-grid {
      position: absolute;
      top: calc(100% + var(--space-xs));
      left: 0;
      z-index: var(--z-dropdown);
      display: grid;
      grid-template-columns: repeat(6, 2.2rem);
      gap: var(--space-xs);
      padding: var(--space-sm);
    }
  `,
})
export class CampaignStatesEditor {
  private readonly board = inject(BoardStore);
  private readonly campaignCommands = inject(CampaignCommands);

  protected readonly icons = STATE_ICONS;
  protected readonly countsAt = COUNTS_AT;
  protected readonly countsAtTitle = COUNTS_AT_TITLE;
  protected readonly maxStates = MAX_STATES;
  protected readonly maxName = MAX_STATE_NAME;

  /** The states as saved and as edited. */
  private readonly states = new CampaignListDraft<CampaignState>(
    () => this.board.board()?.states ?? [],
  );
  /** The list being edited; starts again from the saved list whenever that changes. */
  protected readonly draft = this.states.draft;
  protected readonly pickingFor = signal<number | null>(null);
  protected readonly saveRun = new SaveRun();
  /** The question asked before saving takes states off tokens, or null. */
  protected readonly confirmRemoval = signal<string | null>(null);

  private readonly nameInputs = viewChildren<ElementRef<HTMLInputElement>>('name');

  protected readonly dirty = this.states.dirty;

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
    this.states.update(index, change);
    this.saveRun.error.set(null);
  }

  /** The choice the Counts down select was set to. */
  protected countsAtOf(event: Event): StateCountsAt {
    const value = valueOf(event);
    return (COUNTS_AT.find((c) => c.value === value) ?? COUNTS_AT[0]).value;
  }

  protected setIcon(index: number, icon: string): void {
    this.update(index, { icon });
    this.pickingFor.set(null);
  }

  protected readonly reorder = new RowReorder('application/x-rrpg-campaign-state', (from, to) => {
    this.states.move(from, to);
    this.pickingFor.set(null);
  });

  protected remove(index: number): void {
    this.states.remove(index);
    this.pickingFor.set(null);
  }

  protected add(): void {
    this.states.addAndFocus(
      {
        id: null,
        name: '',
        icon: 'stunned',
        hasDuration: true,
        mayAct: true,
        countsAt: 'NEW_ROUND',
      },
      this.nameInputs,
    );
    this.pickingFor.set(null);
  }

  protected revert(): void {
    this.states.revert();
    this.saveRun.error.set(null);
  }

  /** Asks first when saving would take states off PCs or NPCs. */
  protected save(): void {
    const kept = new Set(this.draft().map((s) => s.id));
    const removed = this.states.stored().filter((s) => s.id && !kept.has(s.id));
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

  /** Saves the list: names trimmed, and a state without turns counting at the new round. */
  protected async store(): Promise<void> {
    await this.saveRun.run(
      () =>
        this.campaignCommands.saveCampaignStates(
          this.draft().map((s) => ({
            ...s,
            name: s.name.trim(),
            countsAt: s.hasDuration ? (s.countsAt ?? 'NEW_ROUND') : 'NEW_ROUND',
          })),
        ),
      'Could not save the states.',
    );
  }

  protected readonly checkedOf = checkedOf;
  protected readonly valueOf = valueOf;
}
