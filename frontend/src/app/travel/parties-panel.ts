import {
  afterNextRender,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { ImageSelector } from '../board/image-selector';
import { AddButtons } from '../board/panels/add-buttons';
import { AddTokenPanel, NewTokenStart } from '../board/panels/add-token-panel';
import { LIST_FILTER_FROM } from '../board/panels/entity-row-styles';
import { FromMapForm } from '../board/panels/from-map-form';
import { offeredRests, RestButton } from '../board/panels/rest-button';
import { SelectedTokenPanel } from '../board/panels/selected-token-panel';
import { THUMBNAIL_SIZE } from '../core/api-urls';
import { hasTool } from '../core/board-tools';
import { playersMayAdd } from '../core/player-rules';
import { BoardStore } from '../core/board.store';
import { durationText } from '../core/game-time';
import { LimitsService } from '../core/limits';
import type { Token, TokenType, TravelParty, TravelPartyKind } from '../core/models';
import { BoardActions } from '../pages/board/board-actions';
import { BoardTravel } from '../pages/board/board-travel';
import { valueOf } from '../ui/dom-events';
import { Icon } from '../ui/icon';
import { NoticeService } from '../ui/notices';
import { MAX_PARTIES, partyOf, playerParties } from './parties';

/**
 * The Parties section of a travel map, in the place PCs/NPCs have on other maps: each party with its PCs and NPCs, whose
 * sheets open with a click; for the GM those of the selected one, where they are added, edited and taken out, and a line
 * for each of the others. For the GM a click on a party selects it, to travel, rest and be placed, and here its name,
 * picture and PCs are changed, new parties are made, those behind the in-game time wait for it, and NPCs are shown to
 * the players or hidden. With one party alone there is nothing to select.
 */
@Component({
  selector: 'app-parties-panel',
  imports: [
    AddButtons,
    AddTokenPanel,
    FromMapForm,
    Icon,
    ImageSelector,
    RestButton,
    SelectedTokenPanel,
  ],
  host: { '(keydown.escape)': 'escape()' },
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
                  [title]="deleteTitle(party)"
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
          @let people = peopleOf(party);
          @if (!travel.isGm() || selected) {
            @if (people.length > filterFrom) {
              <input
                type="search"
                [attr.aria-label]="'Find in ' + party.name"
                placeholder="Find by name"
                [value]="filter()"
                (input)="filter.set(valueOf($event))"
              />
            }
            @for (who of found(people); track who.id) {
              <div class="person" [class.hidden-person]="hiddenFromPlayers(who, party)">
                @if (who.imageId) {
                  <img
                    class="picture"
                    [src]="actions.imageUrl(who.imageId, thumbnailSize)"
                    alt=""
                  />
                } @else {
                  <span class="dot" [style.background]="who.color"></span>
                }
                @if (who.type === 'NPC') {
                  <app-icon name="npc" [size]="14" />
                }
                @if (own(who)) {
                  <button
                    type="button"
                    class="small sheet ellipsis"
                    title="Open the sheet"
                    (click)="actions.openSheetWindow(who.id)"
                  >
                    {{ who.label }}
                  </button>
                } @else {
                  <span class="sheet ellipsis">{{ who.label }}</span>
                }
                @if (woundsShown() && who.wounds?.length) {
                  <span
                    class="wounds"
                    role="img"
                    [class.down]="isDown(who)"
                    [attr.aria-label]="isDown(who) ? 'Badly wounded' : 'Wounded'"
                  >
                    <app-icon
                      [name]="isDown(who) ? 'blood-drop-full' : 'state-bleeding'"
                      [size]="12"
                    />
                  </span>
                }
                @if (hitPointsOf(who); as hp) {
                  <span class="hp">HP {{ hp.current }}/{{ hp.max }}</span>
                }
                @if (
                  travel.mayChange() && who.type === 'PC' && who.characterId && players().length > 1
                ) {
                  <select
                    [attr.aria-label]="'The party ' + who.label + ' is in'"
                    title="Join another party"
                    (change)="join(who, valueOf($event))"
                  >
                    @for (other of players(); track other.id) {
                      <option [value]="other.id" [selected]="other.id === party.id">
                        {{ other.name }}
                      </option>
                    }
                  </select>
                }
                @if (travel.mayChange() && who.type === 'NPC' && party.kind === 'PLAYERS') {
                  <button
                    type="button"
                    class="action"
                    [attr.aria-label]="(who.revealed ? 'Hide ' : 'Show ') + who.label"
                    [title]="
                      who.revealed
                        ? 'The players see it in their party. Click to hide it'
                        : 'Hidden from players. Click to show it in their party'
                    "
                    (click)="actions.setTokenRevealed(who.id, !who.revealed)"
                  >
                    <app-icon [name]="who.revealed ? 'eye' : 'eye-off'" [size]="14" />
                  </button>
                }
                @if (mayEdit(who)) {
                  <button
                    type="button"
                    class="action extra"
                    [attr.aria-label]="'Edit ' + who.label"
                    [attr.aria-expanded]="editingPerson() === who.id"
                    title="Its name, look and more"
                    (click)="editingPerson.set(editingPerson() === who.id ? null : who.id)"
                  >
                    <app-icon name="edit" [size]="14" />
                  </button>
                }
                @if (takingOut(who, party); as way) {
                  <button
                    type="button"
                    [class]="way.deletes ? 'trash extra' : 'action extra'"
                    [attr.aria-label]="way.label"
                    [title]="way.title"
                    (click)="actions.removeToken(who.id)"
                  >
                    @if (way.deletes) {
                      <app-icon name="trash" [size]="16" />
                    } @else {
                      <span class="cross" aria-hidden="true">×</span>
                    }
                  </button>
                }
              </div>
              @if (editingPerson() === who.id && mayEdit(who)) {
                @if (who.type === 'NPC' && travel.mayChange()) {
                  <label class="field"
                    >Party
                    <select (change)="join(who, valueOf($event))">
                      @for (other of parties(); track other.id) {
                        <option [value]="other.id" [selected]="other.id === party.id">
                          {{ other.name }}
                        </option>
                      }
                    </select>
                  </label>
                }
                <app-selected-token-panel
                  [token]="who"
                  [players]="participants()"
                  [isGm]="travel.isGm()"
                  [editing]="true"
                  [inParty]="true"
                  [paused]="!travel.isGm() && !!board()?.settings?.playersFrozen"
                  (done)="editingPerson.set(null)"
                />
              }
            } @empty {
              @if (people.length) {
                <span class="hint">Nobody matches that.</span>
              } @else if (travel.mayChange()) {
                <span class="hint">Nobody in it yet. + Add brings in PCs and NPCs.</span>
              } @else if (party.kind === 'PLAYERS') {
                <span class="hint">No PCs that players control.</span>
              }
            }
            @if (!travel.isGm() && mayAddOnMaps() && party.id === travel.party()?.id) {
              <span class="hint">The GM adds PCs to the party.</span>
            }
            @if (travel.mayChange()) {
              <button
                type="button"
                class="small add"
                [attr.aria-label]="'Add to ' + party.name"
                [attr.aria-expanded]="addingTo() === party.id"
                (click)="toggleAdd(party)"
              >
                + Add
              </button>
              @if (addingTo() === party.id) {
                <div class="adding">
                  <app-add-buttons
                    [types]="party.kind === 'NPC' ? ['NPC'] : ['PC', 'NPC']"
                    [offerCopy]="true"
                    [canCopy]="canBring()"
                    [copyTitle]="'Have PCs and NPCs of other maps be in ' + party.name + ' too'"
                    [active]="addStart()?.mode ?? null"
                    (picked)="addStart.set({ mode: $event })"
                    (filePicked)="addStart.set({ mode: 'IMPORT', file: $event })"
                  />
                  @if (addStart(); as start) {
                    @if (start.mode === 'COPY') {
                      <app-from-map-form
                        [people]="addable()"
                        [heading]="'Add to ' + party.name"
                        [hint]="bringHint(party)"
                        action="Add"
                        [counts]="true"
                        (picked)="bring(party, $event)"
                      />
                    } @else {
                      <app-add-token-panel
                        [isGm]="true"
                        [players]="participants()"
                        [start]="start"
                        [party]="party"
                        (canceled)="closeAdd(party)"
                      />
                    }
                  }
                </div>
              }
            }
          } @else {
            <span class="hint">{{ summaryOf(people) }}</span>
          }
          @if (selected && party.kind === 'PLAYERS' && restMap(); as mapId) {
            <app-rest-button
              [rests]="board()?.rests ?? []"
              [resources]="board()?.resources ?? []"
              [pcs]="namesOf(party)"
              [partyName]="party.name"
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
    .person,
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
    .person select {
      flex: 0 1 6rem;
      min-width: 0;
    }
    .dot {
      width: 0.7em;
      height: 0.7em;
      border-radius: 50%;
    }
    .picture {
      flex: none;
      width: 1.5em;
      height: 1.5em;
      border-radius: 50%;
      object-fit: cover;
    }
    .hidden-person .sheet {
      color: var(--muted);
    }
    .hp {
      flex: none;
      color: var(--muted);
      font-variant-numeric: tabular-nums;
    }
    .wounds {
      display: inline-flex;
      color: var(--hurt);
    }
    .wounds.down {
      color: var(--error-strong);
    }
    /* What is used now and then shows on the row pointed at, or that has the focus; on a touch screen always. */
    @media (hover: hover) {
      .person:not(:hover, :focus-within) .extra:not([aria-expanded='true']) {
        opacity: 0;
      }
    }
    .cross {
      font-size: 1.1em;
      line-height: 1;
    }
    .add {
      align-self: flex-start;
    }
    .adding {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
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
  private readonly notices = inject(NoticeService);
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

  protected readonly filterFrom = LIST_FILTER_FROM;
  /**
   * Which party of which map is selected. A computed of its own, so that what belongs to it (the filter, the open form)
   * lasts while that party changes, as it does with everybody added.
   */
  private readonly selected = computed(
    () => `${this.store.activeMapId()} ${this.travel.party()?.id}`,
  );
  protected readonly filter = linkedSignal<string, string>({
    source: this.selected,
    computation: () => '',
  });
  protected readonly thumbnailSize = THUMBNAIL_SIZE;
  /** The PC or NPC whose editor is open; null for none. */
  protected readonly editingPerson = signal<string | null>(null);
  /** The party that somebody is being added to, which is the selected one, and how; null for none. */
  protected readonly addingTo = linkedSignal<string, string | null>({
    source: this.selected,
    computation: () => null,
  });
  protected readonly addStart = signal<NewTokenStart | null>(null);
  /** Who can come to the party selected from other maps and parties, and who is there already. */
  protected readonly addable = computed(() => {
    const party = this.travel.party();
    return party && this.addingTo() ? this.travel.addableTo(party) : [];
  });
  protected readonly canBring = computed(() => this.addable().some((who) => !who.here));

  protected readonly participants = computed(() =>
    (this.board()?.participants ?? []).filter((p) => p.role === 'PLAYER'),
  );
  protected readonly mayAddOnMaps = computed(() => playersMayAdd(this.board()?.settings));
  protected readonly woundsShown = computed(() => !!this.board()?.hitPoints?.enabled);
  private readonly totalHp = computed(() => {
    const hp = this.board()?.hitPoints;
    return !!hp?.enabled && hp.totalHpUsed && hasTool(this.board()?.settings, 'SHEET');
  });
  private readonly hitPoints = computed(
    () =>
      new Map(
        this.totalHp()
          ? this.store.sheets().flatMap((sheet) => sheet.tokenIds.map((id) => [id, sheet.total]))
          : [],
      ),
  );

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  constructor() {
    // The hit points are the sheets', which are read once for everybody in the parties.
    effect(() => {
      const ids = this.totalHp() ? this.travel.ownPeople().map(({ id }) => id) : [];
      if (ids.length) {
        untracked(() => void this.actions.ensureSheets(ids));
      }
    });
  }

  protected peopleOf(party: TravelParty): Token[] {
    return this.travel.peopleIn(party);
  }

  protected found(people: Token[]): Token[] {
    const typed = this.filter().trim().toLocaleLowerCase();
    return people.length > LIST_FILTER_FROM
      ? people.filter(({ label }) => label.toLocaleLowerCase().includes(typed))
      : people;
  }

  protected namesOf(party: TravelParty): string[] {
    return this.peopleOf(party).map(({ label }) => label);
  }

  /** The line of a party that is not selected: "2 PCs, 4 NPCs, 1 hurt". */
  protected summaryOf(people: readonly Token[]): string {
    const count = (type: TokenType) => people.filter((who) => who.type === type).length;
    const some = (n: number, what: string) => (n ? [`${n} ${what}${n > 1 ? 's' : ''}`] : []);
    const hurt = people.filter((who) => {
      const hp = this.hitPointsOf(who);
      return (this.woundsShown() && !!who.wounds?.length) || (!!hp && hp.current < hp.max);
    }).length;
    const parts = [...some(count('PC'), 'PC'), ...some(count('NPC'), 'NPC')];
    return parts.length ? [...parts, ...(hurt ? [`${hurt} hurt`] : [])].join(', ') : 'Nobody in it';
  }

  protected hitPointsOf(who: Token): { max: number; current: number } | null {
    return this.hitPoints().get(who.id) ?? null;
  }

  protected isDown(who: Token): boolean {
    return (who.wounds ?? []).some((wound) => wound.down);
  }

  protected hiddenFromPlayers(who: Token, party: TravelParty): boolean {
    return this.travel.isGm() && who.type === 'NPC' && party.kind === 'PLAYERS' && !who.revealed;
  }

  protected own(who: Token): boolean {
    return this.travel.ownPeople().includes(who);
  }

  /** The GM edits everybody, a player their own PCs. */
  protected mayEdit(who: Token): boolean {
    return this.travel.mayChange() || (!this.store.isGm() && this.own(who));
  }

  /**
   * GM: how somebody kept in the party leaves it: taken out while they are on another map too, else deleted. Null for a
   * PC that is in some party anyway, as a player controls it and it is on another map.
   */
  protected takingOut(
    who: Token,
    party: TravelParty,
  ): { deletes: boolean; label: string; title: string } | null {
    if (!this.travel.mayChange() || !this.travel.kept().some(({ id }) => id === who.id)) {
      return null;
    }
    const [other] = this.travel.mapsOf(who);
    if (!other) {
      const label = `Delete ${who.label} and its sheet`;
      return { deletes: true, label, title: `${label}: it is on no other map` };
    }
    const label = `Take ${who.label} out of ${party.name}`;
    return who.type === 'PC' && who.ownerParticipantId
      ? null
      : { deletes: false, label, title: `${label}. It stays on ${other}` };
  }

  protected deleteTitle(party: TravelParty): string {
    if (party.kind === 'PLAYERS') {
      return `Take the party off the map; who is in it is in ${this.parties()[0].name} again`;
    }
    const people = this.peopleOf(party);
    const only = people.filter((who) => !this.travel.mapsOf(who).length).length;
    const gone = only === 1 ? 'the NPC that is' : `the ${only} NPCs that are`;
    return only ? `Delete ${party.name} and ${gone} only in it` : 'Take it off the map';
  }

  protected join(who: Token, partyId: string): void {
    const party = this.parties().find(({ id }) => id === partyId);
    if (party && partyOf(this.travel.travel()!, who).id !== partyId) {
      this.travel.joinParty([who], party);
    }
  }

  /** Opens the ways to add: on those of other maps when there are any to bring, else on a new PC or NPC. */
  protected toggleAdd(party: TravelParty): void {
    if (this.addingTo() === party.id) {
      this.closeAdd(party);
      return;
    }
    this.addingTo.set(party.id);
    const mode = this.canBring() ? 'COPY' : party.kind === 'NPC' ? 'NPC' : 'PC';
    this.addStart.set({ mode });
    if (mode === 'COPY') {
      this.focus('app-from-map-form input:not(:disabled)'); // the other forms take the focus themselves
    }
  }

  /** Escape closes the ways to add, as Cancel does. */
  protected escape(): void {
    const party = this.travel.party();
    if (party && this.addingTo() === party.id) {
      this.closeAdd(party);
    }
  }

  protected closeAdd(party: TravelParty): void {
    this.addingTo.set(null);
    this.focus(`[aria-label="Add to ${CSS.escape(party.name)}"]`);
  }

  private focus(selector: string): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(), {
      injector: this.injector,
    });
  }

  protected bringHint(party: TravelParty): string {
    const same =
      'The same PC or NPC, with the same sheet and hit points; they also stay on their maps. ' +
      'For another of its kind, use + NPC.';
    return party.kind === 'NPC' ? `PCs go in the players' parties. ${same}` : same;
  }

  protected bring(party: TravelParty, tokenIds: readonly string[]): void {
    this.travel.addFromMaps(party, tokenIds);
    this.notices.info(`${tokenIds.length} added to ${party.name}`);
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
