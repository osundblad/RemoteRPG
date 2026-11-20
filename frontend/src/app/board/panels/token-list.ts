import {
  Component,
  computed,
  effect,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
} from '@angular/core';
import { THUMBNAIL_SIZE } from '../../core/api.service';
import {
  CampaignStat,
  CampaignState,
  CharacterSheet,
  DEFAULT_VISION_RADIUS,
  ImageUrlBuilder,
  NewTokenMode,
  Participant,
  Token,
  TokenType,
} from '../../core/models';
import { ExperienceStepper } from '../../ui/experience-stepper';
import { Icon } from '../../ui/icon';
import { StatesTip, TipAnchor } from '../states-tip';
import { matchSheetSearch, sheetSearchEntries, sheetValue } from '../sheet-search';
import { controllerName, ShownState, shownStates, turnsLeftText } from '../token-states';
import { solidColor } from '../color-box';

/** With more tokens than this, a filter field is offered above the list. */
const FILTER_FROM = 10;
let nextListId = 0;

const COLLAPSED_KEY = 'rrpg.tokenListCollapsed';

function loadCollapsed(): ReadonlySet<TokenType> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]');
    return new Set(
      Array.isArray(saved) ? saved.filter((t): t is TokenType => t === 'PC' || t === 'NPC') : [],
    );
  } catch {
    return new Set();
  }
}

/**
 * The tokens on the shown map, PCs first, then NPCs, each group sorted by name. Hovering a row shows the token's
 * description and who controls it; clicking it selects the token. The buttons at the end of the row activate vision
 * of a PC without it (GM, under fog of war), reveal or hide an NPC (GM), open the editor (GM, or the player
 * controlling the PC), center the map on it and delete it. Players only get the
 * NPCs the GM revealed (and, with fog of war, those in sight). The New PC and New NPC buttons open the add form with
 * that type; Copy from map (GM) opens copying tokens from other maps. The button of the open form stays pressed.
 * While the map tracks turns, a turn bar heads the list (counter, and for the GM arrows to correct it and New turn),
 * and each row the viewer may mark gets a button for whether the token has acted this turn. While the map tracks
 * states, the states a token is in follow its name as small icons; hovering them lists the states. The stat/skill
 * search below the turn bar completes stat and skill names; when one is left, its value replaces the swatch of each
 * PC/NPC whose sheet has it and the viewer may see (the GM all, a player their own PCs). While the campaign tracks
 * experience and a skill is shown, each of those PCs/NPCs gets "- n +" after its name: the buttons add experience to
 * the skill (held back from the player when the GM adds it), and n counts what was added since the skill was chosen,
 * starting over when it is chosen again.
 */
@Component({
  selector: 'app-token-list',
  imports: [ExperienceStepper, Icon, StatesTip],
  template: `
    @if (turnsEnabled()) {
      <div class="turn-bar" role="group" aria-label="Turn">
        <span class="turn" aria-live="polite">Turn {{ turn() }}</span>
        @if (isGm()) {
          <span class="steps">
            <button
              type="button"
              class="step"
              aria-label="Next turn number"
              title="Count one turn more, without clearing who has acted"
              (click)="turnChange.emit(turn() + 1)"
            >
              <app-icon name="chevron-up" [size]="12" />
            </button>
            <button
              type="button"
              class="step"
              aria-label="Previous turn number"
              title="Count one turn less, without clearing who has acted"
              [disabled]="turn() <= 1"
              (click)="turnChange.emit(turn() - 1)"
            >
              <app-icon name="chevron-down" [size]="12" />
            </button>
          </span>
          <button
            type="button"
            class="small new-turn"
            title="Start the next turn: nobody has acted yet"
            (click)="nextTurn.emit()"
          >
            New turn
          </button>
        }
      </div>
    }

    @if (searchOffered()) {
      <input
        type="search"
        class="filter sheet-search"
        placeholder="Show a stat or skill"
        aria-label="Show a stat or skill"
        title="Shows the value of a stat or skill in front of each PC/NPC whose sheet has it"
        [attr.list]="datalistId"
        [value]="sheetQuery()"
        (focus)="sheetsWanted.emit(tokenIds())"
        (input)="sheetQuery.set(valueOf($event))"
      />
      <datalist [id]="datalistId">
        @for (e of searchEntries(); track e.label) {
          <option [value]="e.label"></option>
        }
      </datalist>
      @if (sheetQuery().trim()) {
        <p class="search-hint" aria-live="polite">
          @if (shownEntry(); as entry) {
            Showing {{ entry.label }}
          } @else if (searchMatches().length) {
            {{ searchMatches().length }} matches
          } @else {
            No stat or skill matches.
          }
        </p>
      }
    }

    @if (tokens().length > filterFrom) {
      <input
        type="search"
        class="filter"
        placeholder="Filter tokens"
        aria-label="Filter tokens"
        [value]="filter()"
        (input)="filter.set(valueOf($event))"
      />
    }

    @if (statesTipShown(); as tip) {
      <app-states-tip
        [states]="tip.states"
        [weapons]="tip.weapons"
        [wounds]="tip.wounds"
        [label]="tip.label"
        [owner]="tip.owner"
        [description]="tip.description"
        [anchor]="tip.anchor"
      />
    }

    @if (tokens().length === 0) {
      <p class="hint">No tokens on this map.</p>
    } @else {
      <div class="list">
        @for (group of groups(); track group.type) {
          @if (group.tokens.length) {
            <div class="group" role="list" [attr.aria-label]="group.label">
              <div class="group-head" (dblclick)="headDoubleClicked(group.type, $event)">
                <app-icon [name]="group.type === 'PC' ? 'pc' : 'npc'" [size]="14" />
                {{ group.label }} ({{ group.rows.length }})
                <button
                  type="button"
                  class="collapse"
                  [attr.aria-label]="(isCollapsed(group.type) ? 'Show ' : 'Hide ') + group.label"
                  [attr.aria-expanded]="!isCollapsed(group.type)"
                  [title]="(isCollapsed(group.type) ? 'Show ' : 'Hide ') + group.label"
                  (click)="toggleGroup(group.type)"
                >
                  <app-icon
                    [name]="isCollapsed(group.type) ? 'chevron-right' : 'chevron-down'"
                    [size]="12"
                  />
                </button>
                @if (isGm() && group.type === 'NPC') {
                  <label class="reveal-label" title="Only list the NPCs the players can see">
                    <app-icon class="reveal-icon" name="eye" [size]="12" />
                    <span class="reveal-filter">
                      <input
                        type="checkbox"
                        aria-label="Only NPCs visible to players"
                        [checked]="onlyRevealed()"
                        (change)="onlyRevealed.set(checked($event))"
                      />
                    </span>
                  </label>
                }
              </div>
              @for (t of isCollapsed(group.type) ? [] : group.rows; track t.id) {
                <div
                  role="listitem"
                  class="row"
                  [class.selected]="t.id === selectedId()"
                  [class.unrevealed]="isGm() && !t.revealed"
                  [class.acted]="turnsEnabled() && t.acted"
                  [attr.aria-current]="t.id === selectedId() ? 'true' : null"
                  (mouseenter)="showStates(t, $event)"
                  (mouseleave)="statesHover.set(null)"
                  (focusin)="showStates(t, $event)"
                  (focusout)="statesHover.set(null)"
                >
                  <button
                    type="button"
                    class="pick"
                    [attr.aria-label]="'Select ' + t.label"
                    (click)="picked.emit(t)"
                    (dblclick)="centered.emit(t)"
                  >
                    <span class="swatch-wrap">
                      @if (shownValue(t); as v) {
                        <span class="stat-value" [title]="v.label">{{ v.value }}</span>
                      } @else if (t.imageId) {
                        <img
                          class="swatch"
                          [src]="imageUrl()(t.imageId, thumbnailSize)"
                          alt=""
                          loading="lazy"
                          decoding="async"
                        />
                      } @else {
                        <span
                          class="swatch color-box"
                          [style.--color]="t.color"
                          [style.--color-solid]="solidColor(t.color)"
                        ></span>
                      }
                      @if (turnsEnabled() && t.acted) {
                        <span class="acted-badge" aria-hidden="true">
                          <app-icon name="check" [size]="8" />
                        </span>
                      }
                    </span>
                    <span class="name">{{ t.label }}</span>
                    @if (statesEnabled() && t.states.length) {
                      <span class="states" role="img" [attr.aria-label]="statesText(t)">
                        @for (s of statesOf(t); track s.id) {
                          <app-icon [name]="s.icon" [size]="12" />
                        }
                      </span>
                    }
                    @if (woundsShown() && t.wounds?.length) {
                      <span
                        class="states wounds"
                        role="img"
                        [class.down]="isDown(t)"
                        [attr.aria-label]="woundsText(t)"
                      >
                        <app-icon
                          [name]="isDown(t) ? 'blood-drop-full' : 'state-bleeding'"
                          [size]="12"
                        />
                      </span>
                    }
                  </button>
                  @if (experienceSkill(t); as skill) {
                    <app-experience-stepper
                      [value]="gainedOf(t)"
                      [skill]="skill.name"
                      [owner]="t.label"
                      [held]="isGm()"
                      (stepped)="step(t, skill.name, $event)"
                    />
                  }
                  @if (turnsEnabled() && canMark(t)) {
                    <button
                      type="button"
                      class="action acted-toggle"
                      [class.active]="t.acted"
                      [attr.aria-label]="(t.acted ? 'Not acted: ' : 'Acted: ') + t.label"
                      [attr.aria-pressed]="t.acted"
                      [title]="
                        t.acted
                          ? 'Has acted this turn. Click to undo.'
                          : 'Click when it has acted this turn.'
                      "
                      (click)="actedChange.emit({ tokenId: t.id, acted: !t.acted })"
                    >
                      <app-icon name="check" [size]="14" />
                    </button>
                  }
                  @if (isGm() && fogEnabled() && t.type === 'PC' && t.visionRadius === 0) {
                    <button
                      type="button"
                      class="action no-vision"
                      [attr.aria-label]="'Activate vision for ' + t.label"
                      [title]="
                        'Vision is inactive. Click to activate it (' +
                        defaultVision() +
                        ' squares).'
                      "
                      (click)="visionChange.emit({ tokenId: t.id, visionRadius: defaultVision() })"
                    >
                      <app-icon name="vision-off" [size]="14" />
                    </button>
                  }
                  @if (isGm() && t.type === 'NPC') {
                    <button
                      type="button"
                      class="action"
                      [attr.aria-label]="(t.revealed ? 'Hide ' : 'Reveal ') + t.label"
                      [title]="
                        t.revealed
                          ? 'Shown to the players. Click to hide it from them.'
                          : 'Hidden from the players. Click to reveal it to them.'
                      "
                      (click)="revealChange.emit({ tokenId: t.id, revealed: !t.revealed })"
                    >
                      <app-icon [name]="t.revealed ? 'eye' : 'eye-off'" [size]="14" />
                    </button>
                  }
                  @if (canEdit(t)) {
                    <button
                      type="button"
                      class="action"
                      [class.active]="t.id === editingId()"
                      [attr.aria-label]="'Edit ' + t.label"
                      [attr.aria-pressed]="t.id === editingId()"
                      title="Edit the name and look"
                      (click)="editRequested.emit(t)"
                    >
                      <app-icon name="edit" [size]="14" />
                    </button>
                  }
                  <button
                    type="button"
                    class="action"
                    [attr.aria-label]="'Center map on ' + t.label"
                    title="Center the map on it"
                    (click)="centered.emit(t)"
                  >
                    <app-icon name="locate" [size]="14" />
                  </button>
                  @if (canRemove()(t)) {
                    <button
                      type="button"
                      class="action trash"
                      [attr.aria-label]="'Delete ' + t.label"
                      title="Delete the token"
                      (click)="removed.emit(t)"
                    >
                      <app-icon name="trash" [size]="14" />
                    </button>
                  }
                </div>
              }
            </div>
          }
        }
        @if (filter() && shownCount() === 0) {
          <p class="hint">No token matches.</p>
        }
      </div>
    }

    @if (withoutPc()) {
      <p class="hint no-pc">
        You have no PC on this map yet: the GM gives you one{{
          newTypes().includes('PC') ? ', or add your own with + PC' : ''
        }}.
      </p>
    }
    @if (newTypes().length) {
      <div class="new" role="group" aria-label="New token">
        @for (type of newTypes(); track type) {
          <button
            type="button"
            class="small"
            [attr.aria-label]="'New ' + type"
            [class.active]="activeMode() === type"
            [attr.aria-pressed]="activeMode() === type"
            [title]="type === 'PC' ? 'Add a player character' : 'Add an NPC or monster'"
            (click)="newToken.emit(type)"
          >
            + <app-icon [name]="type === 'PC' ? 'pc' : 'npc'" [size]="14" /> {{ type }}
          </button>
        }
        @if (offerCopy()) {
          <button
            type="button"
            class="small"
            aria-label="Copy from map"
            [class.active]="activeMode() === 'COPY'"
            [attr.aria-pressed]="activeMode() === 'COPY'"
            [disabled]="!canCopy()"
            [title]="
              canCopy()
                ? 'Copy tokens from other maps onto this one'
                : 'There are no tokens on other maps to copy'
            "
            (click)="newToken.emit('COPY')"
          >
            + <app-icon name="map" [size]="14" /> From map
          </button>
        }
        <button
          type="button"
          class="small"
          aria-label="Import from sheet file"
          [class.active]="activeMode() === 'IMPORT'"
          [attr.aria-pressed]="activeMode() === 'IMPORT'"
          title="Add a PC or NPC from a sheet file (YAML), with the type, name and stats in it"
          (click)="sheetFile.click()"
        >
          + <app-icon name="import" [size]="14" /> From file
        </button>
        <input
          #sheetFile
          type="file"
          accept=".yaml,.yml,application/yaml,text/yaml"
          hidden
          (change)="fileChosen($event)"
        />
      </div>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    .new {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-sm);
    }
    .new button {
      flex: 1 1 auto;
      white-space: nowrap;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-xs);
    }
    .filter {
      padding: var(--space-xs) var(--space-sm);
      font-size: var(--text-sm);
    }
    .list {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      max-height: 14rem;
      overflow-y: auto;
    }
    /*
     * Only the list shrinks to fit the column, so the turn bar, filters and New buttons stay in view. The host keeps
     * at least their height (its automatic minimum), so a form below it starts after them instead of over them.
     */
    :host(.fill) .list {
      flex: 1 1 auto;
      max-height: none;
      min-height: 0;
    }
    .group {
      display: flex;
      flex-direction: column;
    }
    .group-head {
      white-space: nowrap;
      display: flex;
      align-items: center;
      gap: var(--space-xs);
      padding: 0 var(--space-xs) var(--space-2xs);
      font-size: var(--text-xs);
      color: var(--muted);
      user-select: none;
    }
    .collapse {
      display: inline-flex;
      padding: var(--space-2xs);
      border: none;
      background: none;
      color: var(--muted);
      opacity: 0;
    }
    .group:hover .collapse,
    .collapse:focus-visible {
      opacity: 1;
    }
    /* Centred over the eye buttons, which are followed by the edit, center and delete buttons in a GM's rows. */
    .reveal-filter {
      --action: calc(14px + 0.4rem + 2px);
      display: inline-flex;
      justify-content: center;
      width: var(--action);
      margin-right: calc(3 * var(--action) + 3 * 0.1rem + 0.2rem + 1px);
    }
    /* The filter's checkbox stays over the rows' eye buttons, with an eye before it to say what it filters by. */
    .reveal-label {
      display: inline-flex;
      align-items: center;
      margin-left: auto;
      color: var(--muted);
      cursor: pointer;
    }
    .reveal-filter input {
      margin: 0;
      width: 0.75rem;
      height: 0.75rem;
    }
    .row {
      display: flex;
      align-items: center;
      gap: var(--space-2xs);
      padding-right: var(--space-xs);
      border: 1px solid transparent;
      border-radius: var(--radius-sm);
    }
    .row:hover {
      background: #ffffff0d;
    }
    .row.selected {
      background: #5b7cfa33;
      border-color: var(--accent);
    }
    .row.unrevealed .pick {
      opacity: 0.55;
    }
    .row.acted .pick {
      opacity: 0.45;
    }
    .states {
      display: inline-flex;
      flex-shrink: 0;
      gap: 1px;
      margin-left: 0.2rem;
      color: #c9a4ef;
    }
    .states.wounds {
      color: #ffb3a7;
    }
    .states.wounds.down {
      color: var(--error-strong);
    }
    .turn-bar {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
      font-size: var(--text-sm);
    }
    .turn {
      font-weight: 600;
    }
    .steps {
      display: inline-flex;
      flex-direction: column;
    }
    .step {
      display: inline-flex;
      padding: 0 var(--space-2xs);
      line-height: 0;
      background: none;
      border-color: transparent;
      color: var(--muted);
    }
    .step:hover:not(:disabled) {
      color: var(--text);
    }
    .new-turn {
      margin-left: auto;
    }
    .swatch-wrap {
      position: relative;
      flex: none;
      display: inline-flex;
    }
    .acted-badge {
      position: absolute;
      top: -0.25rem;
      right: -0.3rem;
      display: inline-flex;
      padding: 1px;
      border-radius: 50%;
      background: #2e9e4f;
      color: #fff;
    }
    .action.acted-toggle.active {
      color: #4cc06d;
    }
    .pick {
      flex: 1;
      min-width: 0;
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      padding: var(--space-xs) var(--space-xs);
      text-align: left;
      font-size: var(--text-sm);
      background: none;
      border-color: transparent;
    }
    .action {
      flex: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: var(--space-xs);
      background: none;
      border-color: transparent;
      color: var(--muted);
    }
    .action:hover,
    .action.active {
      color: var(--text);
    }
    .search-hint {
      margin: -0.2rem 0 0;
      font-size: var(--text-xs);
      color: var(--muted);
    }
    .stat-value {
      flex: none;
      box-sizing: border-box;
      min-width: 1.6rem;
      height: 1rem;
      padding: 0 var(--space-xs);
      border-radius: var(--radius);
      background: #5b7cfa55;
      border: 1px solid var(--border-strong);
      font-size: var(--text-xs);
      font-weight: 600;
      line-height: calc(1rem - 2px);
      text-align: center;
      font-variant-numeric: tabular-nums;
    }
    .swatch {
      flex: none;
      width: 1rem;
      height: 1rem;
      border-radius: 50%;
      object-fit: cover;
      border: 1px solid var(--border-strong);
    }
    .name {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  `,
  host: {
    '[class.fill]': 'fill()',
  },
})
export class TokenList {
  /** For see-through colors in color boxes. */
  protected readonly solidColor = solidColor;

  /** Lets the list grow into the free height of the column before it scrolls, instead of stopping at 14rem. */
  readonly fill = input(false);
  readonly tokens = input.required<readonly Token[]>();
  readonly selectedId = input<string | null>(null);
  readonly participants = input<readonly Participant[]>([]);
  /** The viewer's participant id, for the tokens they may mark as acted. */
  readonly selfId = input<string | null>(null);
  readonly isGm = input(false);
  /** The GM looking at the board as the players see it, who is told that already and has no PC of their own. */
  readonly previewing = input(false);
  /** Vision only matters under fog of war, so a PC without it is flagged only then. */
  readonly fogEnabled = input(false);
  /** The vision, in squares, the map gives a PC when its vision is activated. */
  readonly defaultVision = input(DEFAULT_VISION_RADIUS);
  /** Whether the map tracks turns: shows the turn bar and who has acted. */
  readonly turnsEnabled = input(false);
  readonly turn = input(1);
  /** Whether the map tracks states: shows the states each token is in. */
  readonly statesEnabled = input(false);
  readonly campaignStates = input<readonly CampaignState[]>([]);
  /** Whether the campaign tracks hit points: shows which PCs/NPCs are wounded. */
  readonly woundsShown = input(false);
  /** Whether the viewer is told how many turns the states have left. */
  readonly showStateTurns = input(true);
  /** The token types the viewer may add: both for the GM, PC for a player when the GM allows it. */
  readonly newTypes = input<readonly TokenType[]>([]);
  /** Shows the Copy from map button (GM); it is greyed out unless {@link canCopy}. */
  readonly offerCopy = input(false);
  /** Whether other maps have tokens that could be copied onto this one. */
  readonly canCopy = input(false);
  /** The New PC, New NPC or Copy from map button whose form is open; pressing it again closes the form. */
  readonly activeMode = input<NewTokenMode | null>(null);
  readonly imageUrl = input<ImageUrlBuilder>(() => '');
  protected readonly thumbnailSize = THUMBNAIL_SIZE;
  /** Whether the viewer may delete the token: offers the delete button. */
  readonly canRemove = input<(token: Token) => boolean>(() => false);
  /** The token whose editor is open, for the pressed edit button. */
  readonly editingId = input<string | null>(null);
  readonly picked = output<Token>();
  /** The edit button: the GM on any token, a player on a PC they control. */
  readonly editRequested = output<Token>();
  readonly centered = output<Token>();
  readonly removed = output<Token>();
  /** GM only: shows an NPC to the players or hides it again. */
  readonly revealChange = output<{ tokenId: string; revealed: boolean }>();
  /** GM only: activates the vision of a PC that has none. */
  readonly visionChange = output<{ tokenId: string; visionRadius: number }>();
  /** Marks a token as having acted this turn, or not: the GM any token, a player those they control. */
  readonly actedChange = output<{ tokenId: string; acted: boolean }>();
  /** GM only: the New turn button. */
  readonly nextTurn = output<void>();
  /** GM only: corrects the turn counter, leaving who has acted alone. */
  readonly turnChange = output<number>();
  readonly newToken = output<NewTokenMode>();
  /** The Import button: a sheet file to add PCs/NPCs from. */
  readonly importFile = output<File>();
  /** The campaign's stats, offered by the stat/skill search. */
  readonly campaignStats = input<readonly CampaignStat[]>([]);
  /** The sheets the viewer may see (the GM all, a player those of the PCs they control), for the stat/skill search. */
  readonly sheets = input<readonly CharacterSheet[]>([]);
  /** The stat/skill search is in use and needs the sheets of these tokens. */
  readonly sheetsWanted = output<string[]>();
  /** Whether the campaign tracks experience in skills: the shown skill gets + and - for each PC/NPC with it. */
  readonly trackExperience = input(false);
  /** A + (add 1) or - (add -1) on the experience in the shown skill. */
  readonly experienceAdded = output<{ tokenId: string; skill: string; add: number }>();

  protected readonly datalistId = `sheet-search-${nextListId++}`;
  protected readonly sheetQuery = signal('');
  protected readonly tokenIds = computed(() => this.tokens().map((t) => t.id));

  /** The sheet of each token whose values the viewer may see: the GM every one, a player their own PCs'. */
  private readonly sheetByToken = computed(() => {
    const byToken = new Map<string, CharacterSheet>();
    const byCharacter = new Map(this.sheets().map((s) => [s.characterId, s]));
    for (const sheet of this.sheets()) {
      sheet.tokenIds.forEach((id) => byToken.set(id, sheet));
    }
    const result = new Map<string, CharacterSheet>();
    for (const t of this.tokens()) {
      const sheet =
        byToken.get(t.id) ?? (t.characterId ? byCharacter.get(t.characterId) : undefined);
      if (sheet && this.canEdit(t)) {
        result.set(t.id, sheet);
      }
    }
    return result;
  });

  /** The GM, once the map has PCs/NPCs, and a player with a PC on it, can show a stat or skill in front of them. */
  protected readonly searchOffered = computed(
    () =>
      this.campaignStats().some((s) => s.id) &&
      (this.isGm()
        ? this.tokens().length > 0
        : this.tokens().some((t) => t.type === 'PC' && this.canEdit(t))),
  );

  protected readonly searchEntries = computed(() =>
    sheetSearchEntries(this.campaignStats(), [...this.sheetByToken().values()]),
  );
  protected readonly searchMatches = computed(() =>
    matchSheetSearch(this.searchEntries(), this.sheetQuery()),
  );
  /** The stat or skill shown in front of the PCs/NPCs: when exactly one matches. */
  protected readonly shownEntry = computed(() => {
    const matches = this.searchMatches();
    return matches.length === 1 ? matches[0] : null;
  });

  /** The token's value of the shown stat or skill, or null to show its swatch. */
  protected shownValue(token: Token): { value: number; label: string } | null {
    const entry = this.shownEntry();
    const value = entry && sheetValue(this.sheetByToken().get(token.id), entry);
    return entry && value !== null ? { value, label: `${entry.label}: ${value}` } : null;
  }

  /** The skill whose experience the PCs/NPCs get + and - for, by name ignoring case. */
  private readonly experienceSkillKey = computed(() => {
    const entry = this.shownEntry();
    return this.trackExperience() && entry?.kind === 'skill' ? entry.name.toLowerCase() : null;
  });

  /** Experience added in the shown skill since it was chosen, by token; a new choice starts over. */
  private readonly gained = linkedSignal<string | null, ReadonlyMap<string, number>>({
    source: this.experienceSkillKey,
    computation: () => new Map(),
  });

  /** The shown skill on the token's sheet, when it gets + and -. */
  protected experienceSkill(token: Token): CharacterSheet['skills'][number] | null {
    const name = this.experienceSkillKey();
    const sheet = name && this.sheetByToken().get(token.id);
    return (sheet && sheet.skills.find((s) => s.name.toLowerCase() === name)) || null;
  }

  protected gainedOf(token: Token): number {
    return this.gained().get(token.id) ?? 0;
  }

  protected step(token: Token, skill: string, add: 1 | -1): void {
    const gained = this.gainedOf(token) + add;
    if (gained < 0) {
      return;
    }
    this.gained.update((map) => new Map(map).set(token.id, gained));
    this.experienceAdded.emit({ tokenId: token.id, skill, add });
  }

  constructor() {
    effect(() => {
      const ids = this.tokenIds();
      if (this.searchOffered() && this.sheetQuery().trim()) {
        untracked(() => this.sheetsWanted.emit(ids));
      }
    });
  }

  protected fileChosen(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) {
      this.importFile.emit(file);
    }
  }

  protected readonly filterFrom = FILTER_FROM;
  protected readonly filter = signal('');

  /** The groups whose rows are hidden with the button in their header, remembered across page loads. */
  private readonly collapsed = signal<ReadonlySet<TokenType>>(loadCollapsed());

  protected isCollapsed(type: TokenType): boolean {
    return this.collapsed().has(type);
  }

  /** Double-clicking a group header toggles it too, except on its own button and checkbox. */
  protected headDoubleClicked(type: TokenType, event: MouseEvent): void {
    if (!(event.target as HTMLElement).closest('button, input')) {
      this.toggleGroup(type);
    }
  }

  protected toggleGroup(type: TokenType): void {
    const next = new Set(this.collapsed());
    if (!next.delete(type)) {
      next.add(type);
    }
    this.collapsed.set(next);
    try {
      localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...next]));
    } catch {
      // Remembering the layout is a convenience only.
    }
  }

  protected readonly groups = computed(() => {
    const needle = this.tokens().length > FILTER_FROM ? this.filter().trim().toLowerCase() : '';
    const shown = this.tokens()
      .filter((t) => !needle || t.label.toLowerCase().includes(needle))
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
    const pcs = shown.filter((t) => t.type === 'PC');
    const npcs = shown.filter((t) => t.type === 'NPC');
    return [
      { type: 'PC' as const, label: 'PCs', tokens: pcs, rows: pcs },
      {
        type: 'NPC' as const,
        label: 'NPCs',
        tokens: npcs,
        rows: this.onlyRevealed() ? npcs.filter((t) => t.revealed) : npcs,
      },
    ];
  });

  /** GM only: lists just the NPCs the players can see. */
  protected readonly onlyRevealed = signal(false);

  protected readonly shownCount = computed(() =>
    this.groups().reduce((sum, group) => sum + group.tokens.length, 0),
  );

  protected canEdit(token: Token): boolean {
    return (
      this.isGm() || (!!token.ownerParticipantId && token.ownerParticipantId === this.selfId())
    );
  }

  /** The token whose row the pointer is on, and where the row is. */
  protected readonly statesHover = signal<{ tokenId: string; anchor: TipAnchor } | null>(null);
  /** Its name, who controls it and its description, then the weapons it has on, its states and wounds, beside the row. */
  protected readonly statesTipShown = computed(() => {
    const hover = this.statesHover();
    const token = hover && this.tokens().find((t) => t.id === hover.tokenId);
    if (!token) {
      return null;
    }
    return {
      weapons: token.weapons ?? [],
      states: this.statesEnabled() ? this.statesOf(token) : [],
      wounds: this.woundsShown() ? (token.wounds ?? []) : [],
      label: token.label,
      owner: controllerName(token, this.participants()),
      description: token.description,
      anchor: hover.anchor,
    };
  });

  protected isDown(token: Token): boolean {
    return (token.wounds ?? []).some((w) => w.down);
  }

  protected woundsText(token: Token): string {
    return (
      'Wounds: ' +
      (token.wounds ?? []).map((w) => `${w.name}${w.down ? ' (disabled)' : ''}`).join(', ')
    );
  }

  protected statesOf(token: Token): ShownState[] {
    return shownStates(token, this.campaignStates(), this.showStateTurns());
  }

  protected statesText(token: Token): string {
    return this.statesOf(token)
      .map((s) => (s.turnsLeft === null ? s.name : `${s.name} (${turnsLeftText(s.turnsLeft)})`))
      .join(', ');
  }

  /** A player who controls no PC on the shown map, told how they get one. */
  protected readonly withoutPc = computed(
    () =>
      !this.isGm() &&
      !this.previewing() &&
      !this.tokens().some((t) => t.type === 'PC' && t.ownerParticipantId === this.selfId()),
  );

  /**
   * Shows the token's card below the name part of its row, so the card hangs to the left of the action buttons and
   * the next rows' buttons stay in sight.
   */
  /** Beside the whole row, so the card covers none of the list. */
  protected showStates(token: Token, event: Event): void {
    const row = event.currentTarget as HTMLElement;
    const rect = row.getBoundingClientRect();
    this.statesHover.set({ tokenId: token.id, anchor: rect });
  }

  protected canMark(token: Token): boolean {
    return this.canEdit(token);
  }

  protected valueOf(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }
}
