import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { ImageSelector } from '../board/image-selector';
import { offeredRests, RestButton } from '../board/panels/rest-button';
import { BoardStore } from '../core/board.store';
import { durationText } from '../core/game-time';
import { LimitsService } from '../core/limits';
import type { Token, TravelParty, TravelPartyKind } from '../core/models';
import { BoardActions } from '../pages/board/board-actions';
import { BoardTravel } from '../pages/board/board-travel';
import { valueOf } from '../ui/dom-events';
import { Icon } from '../ui/icon';
import { MAX_PARTIES, partyOf, pcsIn, playerParties } from './parties';

/**
 * The Parties section of a travel map, in the place PCs/NPCs have on other maps: each party with its PCs, whose sheets
 * open with a click. For the GM a click on a party selects it, to travel, rest and be placed, and here its name,
 * picture and PCs are changed, new parties are made, those behind the in-game time wait for it, and NPCs are shown to
 * the players or hidden. With one party alone there is nothing to select.
 */
@Component({
  selector: 'app-parties-panel',
  imports: [Icon, ImageSelector, RestButton],
  template: `
    <ul class="plain-list" aria-label="Parties on this map">
      @for (party of parties(); track party.id) {
        @let selected = party.id === travel.party()?.id;
        <li [class.selected]="several() && selected" [class.hidden-party]="party.hidden">
          <div class="head">
            <app-icon [name]="party.kind === 'NPC' ? 'npc' : 'people'" [size]="16" />
            @if (travel.isGm()) {
              <button
                type="button"
                class="name ellipsis"
                [attr.aria-pressed]="several() ? selected : null"
                [title]="
                  several()
                    ? 'Select ' + party.name + ': it travels, rests and is placed'
                    : 'Show ' + party.name + ' on the map'
                "
                (click)="travel.selectParty(party.id, true)"
              >
                {{ party.name }}
              </button>
            } @else {
              <strong class="name ellipsis">{{ party.name }}</strong>
            }
            @if (travel.mayChange()) {
              @if (party.kind === 'NPC') {
                <button
                  type="button"
                  class="action"
                  [attr.aria-label]="(party.hidden ? 'Stop hiding ' : 'Hide ') + party.name"
                  [title]="
                    party.hidden
                      ? 'Hidden from players, even in a hex they have explored. Click to stop hiding'
                      : 'Players see it in the hexes they have explored. Click to hide it'
                  "
                  (click)="travel.setPartyHidden(party, !party.hidden)"
                >
                  <app-icon [name]="party.hidden ? 'eye-off' : 'eye'" [size]="14" />
                </button>
              }
              <button
                type="button"
                class="action"
                [attr.aria-label]="'Edit ' + party.name"
                [attr.aria-expanded]="editing() === party.id"
                title="Its name and picture"
                (click)="editing.set(editing() === party.id ? null : party.id)"
              >
                <app-icon name="edit" [size]="14" />
              </button>
              @if (party.id !== firstId()) {
                <button
                  type="button"
                  class="trash"
                  [attr.aria-label]="'Delete ' + party.name"
                  [title]="
                    party.kind === 'NPC'
                      ? 'Take it off the map'
                      : 'Take the party off the map; its PCs are in ' + parties()[0].name + ' again'
                  "
                  (click)="travel.removeParty(party)"
                >
                  <app-icon name="trash" [size]="16" />
                </button>
              }
            }
          </div>
          @if (editing() === party.id && travel.mayChange()) {
            <label class="field">
              <span>Name (players see it)</span>
              <input
                type="text"
                [attr.maxlength]="limits().partyNameLength"
                [value]="party.name"
                (change)="travel.setPartyLook(party.id, { name: valueOf($event) })"
              />
            </label>
            <app-image-selector
              imageType="TOKEN"
              title="Picture"
              [loadImages]="actions.loadTokenImages"
              [imageUrl]="actions.imageUrl"
              [currentImageId]="party.imageId"
              [clearable]="!!party.imageId"
              (fileChosen)="travel.setPartyPicture(party.id, $event)"
              (imageChosen)="travel.setPartyLook(party.id, { imageId: $event.id })"
              (cleared)="travel.setPartyLook(party.id, { imageId: null })"
            />
          }
          @if (travel.mayChange() && party.hex === null) {
            <span class="hint">Not on the map yet: click a hex in Travel.</span>
          }
          @if (party.behind) {
            <span class="behind">
              {{ duration(party.behind) }} behind
              @if (travel.mayChange()) {
                <button
                  type="button"
                  class="small"
                  title="They stay where they are until the in-game time"
                  (click)="travel.waitForTime(party)"
                >
                  Wait
                </button>
              }
            </span>
          }
          @for (pc of pcsOf(party); track pc.id) {
            <div class="pc">
              <span class="dot" [style.background]="pc.color"></span>
              @if (own(pc)) {
                <button
                  type="button"
                  class="small sheet ellipsis"
                  title="Open the sheet"
                  (click)="actions.openSheetWindow(pc.id)"
                >
                  {{ pc.label }}
                </button>
              } @else {
                <span class="sheet ellipsis">{{ pc.label }}</span>
              }
              @if (travel.mayChange() && pc.characterId && players().length > 1) {
                <select
                  [attr.aria-label]="'The party ' + pc.label + ' is in'"
                  title="Join another party"
                  (change)="join(pc, valueOf($event))"
                >
                  @for (other of players(); track other.id) {
                    <option [value]="other.id" [selected]="other.id === party.id">
                      {{ other.name }}
                    </option>
                  }
                </select>
              }
            </div>
          } @empty {
            @if (party.kind === 'PLAYERS') {
              <span class="hint">No PCs that players control.</span>
            }
          }
          @if (selected && party.kind === 'PLAYERS' && restMap(); as mapId) {
            <app-rest-button
              [rests]="board()?.rests ?? []"
              [resources]="board()?.resources ?? []"
              [pcs]="namesOf(party)"
              [mapId]="mapId"
              [partyId]="party.id"
              [time]="board()?.settings?.time ?? null"
            />
          }
        </li>
      }
    </ul>
    @if (travel.mayChange()) {
      @if (adding(); as kind) {
        <form class="box" aria-label="New party" (submit)="add($event)">
          <label class="field">
            <span>Name (players see it)</span>
            <input
              type="text"
              name="name"
              required
              [attr.maxlength]="limits().partyNameLength"
              [value]="name()"
              (input)="name.set(valueOf($event))"
            />
          </label>
          @if (kind === 'PLAYERS') {
            <fieldset>
              <legend>Who is in it</legend>
              @for (pc of movable(); track pc.id) {
                <label class="check">
                  <input
                    type="checkbox"
                    [checked]="chosen().has(pc.characterId!)"
                    (change)="toggle(pc.characterId!)"
                  />
                  {{ pc.label }}
                </label>
              } @empty {
                <span class="hint">No PCs that players control yet.</span>
              }
            </fieldset>
          } @else {
            <span class="hint">Hidden from players until you open its eye.</span>
          }
          <div class="buttons">
            <button type="submit" class="small primary" [disabled]="!name().trim()">Add</button>
            <button type="button" class="small" (click)="adding.set(null)">Cancel</button>
          </div>
        </form>
      } @else {
        <div class="buttons">
          <button
            type="button"
            class="small"
            [disabled]="full()"
            [title]="full() ? tooMany : 'Some of the PCs go their own way'"
            (click)="start('PLAYERS')"
          >
            + Party
          </button>
          <button
            type="button"
            class="small"
            [disabled]="full()"
            [title]="
              full()
                ? tooMany
                : 'A caravan, a patrol, an enemy: you place it, and show it when you like'
            "
            (click)="start('NPC')"
          >
            + NPC party
          </button>
        </div>
      }
    }
  `,
  styles: `
    :host,
    ul,
    li,
    .box {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      font-size: var(--text-sm);
    }
    ul {
      margin: 0;
    }
    li,
    .box {
      gap: var(--space-xs);
      padding: var(--space-sm);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
    }
    li.selected {
      border-color: var(--accent);
      background: var(--tint);
    }
    .hidden-party .name {
      color: var(--muted);
    }
    .head,
    .pc,
    .behind {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
      min-width: 0;
    }
    .head app-icon,
    .dot {
      flex: none;
    }
    .name,
    .sheet {
      flex: 1;
      min-width: 0;
      text-align: left;
    }
    .name {
      padding: var(--space-2xs) 0;
      border: none;
      background: none;
      font-weight: bold;
    }
    .behind {
      justify-content: space-between;
      color: var(--warning);
    }
    .pc select {
      flex: 0 1 6rem;
      min-width: 0;
    }
    .dot {
      width: 0.7em;
      height: 0.7em;
      border-radius: 50%;
    }
    /* Small and without a box, to fit the row; the trashcan keeps the colors of every trashcan. */
    .action,
    .trash {
      display: inline-flex;
      align-items: center;
      padding: var(--space-2xs);
      border: none;
      background: none;
    }
    .action {
      color: var(--muted);
    }
    .action:hover,
    .action:focus-visible {
      color: inherit;
    }
    .hint {
      margin: 0;
    }
    fieldset {
      display: flex;
      flex-direction: column;
      gap: var(--space-2xs);
      margin: 0;
      padding: 0;
      border: none;
    }
    .check,
    .buttons {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-xs);
    }
  `,
})
export class PartiesPanel {
  private readonly store = inject(BoardStore);
  protected readonly travel = inject(BoardTravel);
  protected readonly actions = inject(BoardActions);
  protected readonly limits = inject(LimitsService).limits;
  protected readonly board = this.store.board;
  protected readonly valueOf = valueOf;
  protected readonly duration = durationText;
  protected readonly tooMany = `A travel map has at most ${MAX_PARTIES} parties`;

  /** The parties, for a player the one their PC is in first. */
  protected readonly parties = computed<readonly TravelParty[]>(() => {
    const parties = this.travel.travel()?.parties ?? [];
    const own = this.travel.isGm() ? null : this.travel.party();
    return own ? [own, ...parties.filter((party) => party.id !== own.id)] : parties;
  });
  protected readonly firstId = computed(() => this.travel.travel()?.parties[0].id);
  protected readonly several = this.travel.severalParties;
  protected readonly players = computed(() => {
    const travel = this.travel.travel();
    return travel ? playerParties(travel) : [];
  });
  protected readonly full = computed(() => this.parties().length >= MAX_PARTIES);

  /** The party whose name and picture are being changed; null for none. */
  protected readonly editing = signal<string | null>(null);
  /** Which kind of party is being made; null for none, as when another map is shown. */
  protected readonly adding = linkedSignal<unknown, TravelPartyKind | null>({
    source: () => this.store.activeMapId(),
    computation: () => null,
  });
  protected readonly name = signal('');
  /** The characters of the PCs that will be in it. */
  protected readonly chosen = signal<ReadonlySet<string>>(new Set());
  protected readonly movable = computed(() => this.travel.pcs().filter((pc) => pc.characterId));

  /** The map to give a rest on, for the GM while one of the campaign's rests does something; null for none. */
  protected readonly restMap = computed(() => {
    const board = this.board();
    const offered = offeredRests(
      board?.rests ?? [],
      board?.resources ?? [],
      board?.settings?.time ?? null,
    ).some((rest) => !rest.problem);
    return this.travel.mayChange() && offered ? this.store.activeMapId() : null;
  });

  protected pcsOf(party: TravelParty): Token[] {
    return pcsIn(this.travel.travel()!, party, this.travel.pcs());
  }

  protected namesOf(party: TravelParty): string[] {
    return this.pcsOf(party).map((pc) => pc.label);
  }

  protected own(pc: Token): boolean {
    return this.travel.ownPcs().includes(pc);
  }

  protected join(pc: Token, partyId: string): void {
    const party = this.players().find(({ id }) => id === partyId);
    if (party && partyOf(this.travel.travel()!, pc.characterId).id !== partyId) {
      this.travel.joinParty(pc, party);
    }
  }

  protected start(kind: TravelPartyKind): void {
    this.name.set('');
    this.chosen.set(new Set());
    this.adding.set(kind);
  }

  protected toggle(characterId: string): void {
    this.chosen.update((chosen) => {
      const after = new Set(chosen);
      return after.delete(characterId) ? after : after.add(characterId);
    });
  }

  protected add(event: Event): void {
    event.preventDefault();
    const kind = this.adding();
    if (kind && this.name().trim()) {
      this.travel.addParty(kind, this.name().trim(), [...this.chosen()]);
      this.adding.set(null);
    }
  }
}
