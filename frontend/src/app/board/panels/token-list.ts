import { NgTemplateOutlet } from '@angular/common';
import { elevationDescription, elevationOf } from '../elevation';
import { CHOICE_HINT, DifficultyRings, ringPoint } from '../difficulty-ring';
import { ClickOnce } from '../../ui/click-once';
import { FileButton } from '../../ui/file-button';
import {
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { centerKeys, centerTitle } from '../center-hint';
import { SettingsService } from '../../core/settings.service';
import { THUMBNAIL_SIZE } from '../../core/api-urls';
import {
  CampaignStat,
  CampaignState,
  CharacterSheet,
  Combat,
  CombatLogLine,
  DEFAULT_VISION_RADIUS,
  GameTime,
  InitiativeRules,
  NewTokenMode,
  Participant,
  Resource,
  ResourceAmount,
  Rest,
  Token,
  TokenType,
} from '../../core/models';
import { lightState, timeRunning } from '../../core/game-time';
import { amountText, highestFor, isOverMax } from '../../core/resource-amounts';
import { ResourceChanges } from '../resource-changes';
import { offeredRests, RestButton } from './rest-button';
import { experienceStepNames } from '../../core/experience';
import { BoardActions } from '../../pages/board/board-actions';
import { Icon } from '../../ui/icon';
import { scrollToSelected } from '../../ui/scroll-into-list';
import { Stepper } from '../../ui/stepper';
import { StatesTip, TipAnchor } from '../states-tip';
import {
  matchSheetSearch,
  sheetAmount,
  SheetSearchEntry,
  sheetSearchEntries,
  sheetValue,
} from '../sheet-search';
import {
  controllerName,
  fightEntryNames,
  ShownState,
  shownStates,
  shownTurnsText,
} from '../token-states';
import { solidColor } from '../color';
import { ENTITY_ROW_STYLES, LIST_FILTER_FROM } from './entity-row-styles';
import { SheetSection } from './sheet-section';
import { CombatStart } from './combat-start';
import { CombatTracker } from './combat-tracker';
import { KeptTokenListChoices, NONE_GAINED, NpcFilter } from './token-list-choices';
import { valueOf } from '../../ui/dom-events';
import { RetryingPicture } from '../../ui/retrying-picture';
import { SteadyDoubleClick } from '../../ui/steady-double-click';
import { NUMBERED_ORDER } from '../../core/name-order';

let nextListId = 0;

/** For each choice of NPCs: what the checkbox says, and the choice a press of it goes on to. */
const NPC_FILTER_TEXTS: Readonly<
  Record<NpcFilter, { label: string; title: string; next: NpcFilter }>
> = {
  all: {
    label: 'Only NPCs visible to players',
    title: 'All NPCs are listed. Click to list only those the players can see.',
    next: 'revealed',
  },
  revealed: {
    label: 'Only NPCs visible to players',
    title:
      'Only the NPCs the players can see are listed. Click to list only those hidden from them.',
    next: 'hidden',
  },
  hidden: {
    label: 'Only NPCs hidden from players',
    title: 'Only the NPCs hidden from the players are listed. Click to list all.',
    next: 'all',
  },
};

/**
 * The tokens on the shown map, PCs first, then NPCs, each group sorted by name. Hovering a row shows the token's
 * description and who controls it; clicking it selects the token, and double-clicking it also centers the map on it.
 * The buttons at the end of the row activate vision of a PC without it (GM, under fog of war) and reveal or hide an NPC
 * (GM); those that open the editor (GM, or the player controlling the PC) and delete it show on a hovered row. Players
 * only get the NPCs the GM revealed (and, with fog of war, those in sight). The New PC and New NPC buttons open the add
 * form with that type; Copy from map (GM) opens copying tokens from other maps. The button of the open form stays
 * pressed. While the map tracks turns, a turn bar heads the list (counter, and for the GM arrows to correct it and New
 * turn), and each row the viewer may mark gets a button for whether the token has acted this turn. In a campaign that
 * uses initiative the GM may start a fight (Start fight, see {@link CombatStart}); while there is one, its tracker (see
 * {@link CombatTracker}) heads the list in place of the turn bar. While the map tracks
 * states, the states a token is in follow its name as small icons; hovering them lists the states. The stat/skill
 * search below the turn bar completes stat and skill names; when one is left, its value replaces the swatch of each
 * PC/NPC whose sheet has it and the viewer may see (the GM all, a player their own PCs), and a click on the value rolls
 * it from that sheet, as a click on it on the sheet does. While the campaign tracks
 * experience and a skill is shown, each of those PCs/NPCs gets "− n +" after its name: the buttons add experience to
 * the skill (held back from the player when the GM adds it), and n counts what was added since the skill was chosen,
 * starting over when it is chosen again.
 */
@Component({
  selector: 'app-token-list',
  imports: [
    SteadyDoubleClick,
    ClickOnce,
    CombatStart,
    CombatTracker,
    FileButton,
    Icon,
    NgTemplateOutlet,
    RestButton,
    SheetSection,
    StatesTip,
    Stepper,
    RetryingPicture,
  ],
  template: `
    @if (combat(); as fight) {
      <app-combat-tracker
        [combat]="fight"
        [round]="turn()"
        [tokens]="tokens()"
        [selfId]="selfId()"
        [isGm]="isGm()"
        [rules]="initiative()"
        [log]="combatLog()"
        (addRequested)="joining.set(true)"
      />
      @if (isGm() && joining() && initiative(); as rules) {
        <app-combat-start
          [tokens]="tokens()"
          [rules]="rules"
          [inFight]="inFight()"
          (closed)="joining.set(false)"
        />
      }
    } @else if (turnsEnabled()) {
      <div class="turn-bar" role="group" aria-label="Turn">
        <span class="turn" aria-live="polite">Turn {{ turn() }}</span>
        @if (isGm()) {
          <span class="steps">
            <button
              type="button"
              class="step"
              aria-label="Next turn number"
              title="Count one turn more, without clearing who has acted"
              (click)="actions.setTurn(turn() + 1)"
            >
              <app-icon name="chevron-up" [size]="12" />
            </button>
            <button
              type="button"
              class="step"
              aria-label="Previous turn number"
              title="Count one turn less, without clearing who has acted"
              [disabled]="turn() <= 1"
              (click)="actions.setTurn(turn() - 1)"
            >
              <app-icon name="chevron-down" [size]="12" />
            </button>
          </span>
          <button
            type="button"
            class="small new-turn"
            title="Start the next turn: nobody has acted yet"
            (click)="actions.nextTurn()"
          >
            New turn
          </button>
        }
        @if (offerFight()) {
          <button
            type="button"
            class="small start-fight"
            [class.active]="starting()"
            [attr.aria-pressed]="starting()"
            title="Start a fight: initiative decides who acts when"
            (click)="starting.set(!starting())"
          >
            Start fight
          </button>
        }
        <ng-container *ngTemplateOutlet="restButton" />
      </div>
    } @else if (offerFight() || restOffered()) {
      <div class="turn-bar">
        @if (offerFight()) {
          <button
            type="button"
            class="small start-fight"
            [class.active]="starting()"
            [attr.aria-pressed]="starting()"
            title="Start a fight: initiative decides who acts when, and the map counts its rounds"
            (click)="starting.set(!starting())"
          >
            Start fight
          </button>
        }
        <ng-container *ngTemplateOutlet="restButton" />
      </div>
    }
    <ng-template #restButton>
      @if (restOffered() && mapId(); as map) {
        <app-rest-button
          class="rest"
          [rests]="rests()"
          [resources]="resources()"
          [pcs]="pcNames()"
          [mapId]="map"
          [time]="time()"
        />
      }
    </ng-template>
    @if (offerFight() && starting() && initiative(); as rules) {
      <app-combat-start [tokens]="tokens()" [rules]="rules" (closed)="starting.set(false)" />
    }

    @if (searchOffered()) {
      <input
        type="search"
        class="filter sheet-search"
        placeholder="Show a stat, skill or resource"
        aria-label="Show a stat, skill or resource"
        title="Shows the value of a stat, skill or resource for each PC/NPC whose sheet has it"
        [attr.list]="datalistId"
        [value]="sheetQuery()"
        (focus)="actions.ensureSheets(tokenIds())"
        (input)="setSheetQuery(valueOf($event))"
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
            No stat, skill or resource matches.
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
        [resources]="tip.resources"
        [label]="tip.label"
        [owner]="tip.owner"
        [height]="tip.height"
        [light]="tip.light"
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
            <app-sheet-section
              #section
              look="group"
              [heading]="group.label"
              [rememberIn]="foldsKey"
              [rememberAs]="group.type"
            >
              <span sectionHeading class="group-heading">
                <app-icon [name]="group.type === 'PC' ? 'pc' : 'npc'" [size]="14" />
                {{ group.label }} ({{ group.count }})
              </span>
              @if (isGm() && group.type === 'NPC') {
                <label
                  sectionActions
                  class="reveal-label"
                  [class.on]="npcFilter() !== 'all'"
                  [title]="npcFilterText().title"
                >
                  <app-icon
                    class="reveal-icon"
                    [name]="npcFilter() === 'hidden' ? 'eye-off' : 'eye'"
                    [size]="12"
                  />
                  <span class="reveal-filter">
                    <input
                      type="checkbox"
                      [attr.aria-label]="npcFilterText().label"
                      [checked]="npcFilter() !== 'all'"
                      (change)="nextNpcFilter($event)"
                    />
                  </span>
                </label>
              }
              <div class="rows" role="list" [attr.aria-label]="group.label">
                @for (t of section.folded() ? [] : group.rows; track t.id) {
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
                    @let shown = shownValue(t);
                    @if (shown) {
                      <span class="swatch-wrap value-wrap">
                        <button
                          type="button"
                          class="stat-value"
                          appClickOnce
                          [attr.aria-label]="'Roll ' + shown.name + ' for ' + t.label"
                          [title]="
                            'Roll ' +
                            shown.name +
                            ' (' +
                            shown.value +
                            ')' +
                            (rings.offered() ? hint : '')
                          "
                          (click)="
                            $event.shiftKey ? chooseShown(t, shown.name, $event) : rollShown(t)
                          "
                          (contextmenu)="chooseShown(t, shown.name, $event)"
                        >
                          {{ shown.value }}
                        </button>
                        @if (turnsEnabled() && t.acted) {
                          <span class="acted-badge" aria-hidden="true">
                            <app-icon name="check" [size]="8" />
                          </span>
                        }
                      </span>
                    }
                    <button
                      type="button"
                      class="pick"
                      [attr.aria-label]="'Select ' + t.label"
                      [title]="centerTitle(t.label, centerKey())"
                      [attr.aria-keyshortcuts]="centerKeys(centerKey())"
                      (click)="actions.pickToken(t)"
                      (appSteadyDoubleClick)="actions.centerToken(t)"
                    >
                      @if (!shown) {
                        <span class="swatch-wrap">
                          @if (t.imageId) {
                            <img
                              class="swatch"
                              [appPicture]="actions.imageUrl(t.imageId, thumbnailSize)"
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
                      }
                      <span class="name">{{ t.label }}</span>
                      @if (statesEnabled() && t.states.length) {
                        <span class="states" role="img" [attr.aria-label]="statesText(t)">
                          @for (s of statesOf(t); track s.id) {
                            <app-icon [name]="s.icon" [size]="12" />
                          }
                        </span>
                      }
                      @if (woundsShown() && t.wounds.length) {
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
                    @if (canEdit(t) || canRemove()(t)) {
                      <span class="extra">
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
                        @if (canRemove()(t)) {
                          <button
                            type="button"
                            class="action trash"
                            [attr.aria-label]="'Delete ' + t.label"
                            title="Delete the token. Ctrl+Delete (Cmd+Delete on a Mac) deletes the selected one."
                            (click)="actions.removeToken(t.id)"
                          >
                            <app-icon name="trash" [size]="14" />
                          </button>
                        }
                      </span>
                    }
                    @if (experienceSkill(t); as skill) {
                      @let xp = experienceStepNames(skill.name, isGm(), t.label);
                      <app-stepper
                        class="xp"
                        [value]="gainedOf(t)"
                        [label]="xp.label"
                        [less]="xp.less"
                        [more]="xp.more"
                        [accent]="isGm()"
                        (valueChange)="setGained(t, skill.name, $event)"
                      />
                    }
                    @if (shownAmount(t); as amount) {
                      <app-stepper
                        class="amount"
                        [class.over]="isOverMax(amount)"
                        [value]="amount.current"
                        [max]="highestFor(amount, isGm())"
                        [less]="'Less ' + amount.name + ' for ' + t.label"
                        [more]="'More ' + amount.name + ' for ' + t.label"
                        (valueChange)="changeResource(t, amount, $event)"
                      >
                        <span class="count" [attr.aria-label]="amount.name + ' of ' + t.label">{{
                          amountText(amount)
                        }}</span>
                      </app-stepper>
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
                        (click)="actions.setActed(t.id, !t.acted)"
                      >
                        <app-icon name="check" [size]="14" />
                      </button>
                    }
                    @if (isGm() && fogEnabled() && t.type === 'PC' && t.visionRadius === 0) {
                      <button
                        type="button"
                        class="action no-vision"
                        [attr.aria-label]="'Activate vision for ' + t.label"
                        [title]="visionTitle(t)"
                        (click)="actions.activateVision([t.id])"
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
                        (click)="actions.setTokenRevealed(t.id, !t.revealed)"
                      >
                        <app-icon [name]="t.revealed ? 'eye' : 'eye-off'" [size]="14" />
                      </button>
                    }
                    @let shared = sharedOf(t);
                    @if (shared.length) {
                      <span
                        class="shared"
                        role="group"
                        [attr.aria-label]="'Resources of ' + t.label"
                      >
                        @for (amount of shared; track amount.id) {
                          @if (canEdit(t)) {
                            <app-stepper
                              class="pill"
                              [class.over]="isOverMax(amount)"
                              [value]="amount.current"
                              [max]="highestFor(amount, isGm())"
                              [less]="'Less ' + amount.name + ' for ' + t.label"
                              [more]="'More ' + amount.name + ' for ' + t.label"
                              (valueChange)="changeResource(t, amount, $event)"
                            >
                              <span class="pill-text"
                                >{{ amount.name }} {{ amountText(amount) }}</span
                              >
                            </app-stepper>
                          } @else {
                            <span class="pill" [class.over]="isOverMax(amount)">
                              <span class="pill-text"
                                >{{ amount.name }} {{ amountText(amount) }}</span
                              >
                            </span>
                          }
                        }
                      </span>
                    }
                  </div>
                }
              </div>
            </app-sheet-section>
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
          appFileButton
          accept=".yaml,.yml,application/yaml,text/yaml"
          fileInputName="sheetFile"
          aria-label="Import from sheet file"
          [class.active]="activeMode() === 'IMPORT'"
          [attr.aria-pressed]="activeMode() === 'IMPORT'"
          title="Add a PC or NPC from a sheet file (YAML), with the type, name and stats in it"
          (picked)="fileChosen($event)"
        >
          + <app-icon name="import" [size]="14" /> From file
        </button>
      </div>
    }
  `,
  styles: [
    ENTITY_ROW_STYLES,
    `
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
      .group-heading {
        display: inline-flex;
        align-items: center;
        gap: var(--space-xs);
      }
      .rows {
        display: flex;
        flex-direction: column;
      }
      /* Centered over the eye buttons, the last in a GM's rows of NPCs. */
      .reveal-filter {
        --action: calc(14px + 2 * var(--space-xs) + 2px);
        display: inline-flex;
        justify-content: center;
        width: var(--action);
        margin-right: 1px;
      }
      /*
       * The filter's checkbox stays over the rows' eye buttons, with an eye before it, crossed out for the hidden ones,
       * to say what it filters by.
       */
      .reveal-label {
        display: inline-flex;
        align-items: center;
        margin-left: auto;
        color: var(--muted);
        cursor: pointer;
      }
      .reveal-label.on {
        color: var(--text);
      }
      .reveal-filter input {
        margin: 0;
        width: 0.75rem;
        height: 0.75rem;
      }
      .row.acted .pick {
        opacity: 0.45;
      }
      /* The states' and wounds' own colors, used nowhere else: lilac states, and a pale red for wounds, lighter
         than the strong red of a PC/NPC that is down. */
      .states {
        display: inline-flex;
        flex-shrink: 0;
        gap: 1px;
        margin-left: 0.2rem;
        color: #c9a4ef;
      }
      .states.wounds {
        color: var(--hurt);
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
      .start-fight {
        margin-left: auto;
      }
      .new-turn + .start-fight {
        margin-left: 0;
      }
      .swatch-wrap {
        position: relative;
        flex: none;
        display: inline-flex;
      }
      /* A shade darker than --success, so the white tick on it shows. */
      .acted-badge {
        position: absolute;
        top: -0.25rem;
        right: -0.3rem;
        display: inline-flex;
        padding: 1px;
        border-radius: 50%;
        background: color-mix(in srgb, var(--success) 75%, black);
        color: #fff;
      }
      .action.acted-toggle.active {
        color: var(--success);
      }
      .search-hint {
        margin: -0.2rem 0 0;
        font-size: var(--text-xs);
        color: var(--muted);
      }
      /*
       * The shown value stands where the swatch was, before the pick button (a button of its own, as it rolls), with
       * the room around it that the swatch has in the button.
       */
      .value-wrap {
        margin-left: calc(var(--space-xs) + 1px);
      }
      .value-wrap + .pick {
        padding-left: calc(var(--space-sm) - var(--space-2xs) - 1px);
      }
      .row.acted .value-wrap {
        opacity: 0.45;
      }
      .row.unrevealed .value-wrap {
        opacity: 0.55;
      }
      .stat-value {
        flex: none;
        min-width: 1.6rem;
        height: 1rem;
        padding: 0 var(--space-xs);
        border-radius: var(--radius);
        background: color-mix(in srgb, var(--accent) 33%, transparent);
        border: 1px solid var(--border-strong);
        font-size: var(--text-xs);
        font-weight: 600;
        line-height: calc(1rem - 2px);
        text-align: center;
        font-variant-numeric: tabular-nums;
      }
      /* Tokens are round. */
      .swatch {
        border-radius: 50%;
      }
      .amount .count {
        min-width: 2.2rem;
        text-align: center;
        font-variant-numeric: tabular-nums;
      }
      .over .count,
      .over .pill-text {
        color: var(--warning);
      }
      /* The resources everyone sees go on a line of their own under the PC's name. */
      .row:has(.shared) {
        flex-wrap: wrap;
      }
      .shared {
        flex-basis: 100%;
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-2xs) var(--space-sm);
        padding: 0 0 var(--space-2xs) calc(1rem + 2 * var(--space-xs));
      }
      .pill {
        font-size: var(--text-xs);
        color: var(--muted);
      }
      .pill-text {
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      .rest {
        margin-left: auto;
      }
      .new-turn ~ .rest,
      .start-fight ~ .rest {
        margin-left: 0;
      }
    `,
  ],
  host: {
    '[class.fill]': 'fill()',
  },
})
export class TokenList {
  /** For see-through colors in color boxes. */
  protected readonly solidColor = solidColor;
  protected readonly centerTitle = centerTitle;
  protected readonly centerKeys = centerKeys;
  private readonly settings = inject(SettingsService);
  /** The key that centers the map on the selected token, as set on the settings page. */
  protected readonly centerKey = computed(() => this.settings.shortcuts().center);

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

  /** What the button that activates a PC's vision does, by where the PC stands. */
  protected visionTitle(token: Token): string {
    const range = `(${this.defaultVision()} squares)`;
    switch (this.actions.visionPlace(token.id)) {
      case 'PARTY':
        return `Vision is inactive. Click to bring ${token.label} to the party and activate it ${range}.`;
      case 'CORNER':
        return `Vision is inactive. Drag ${token.label} to the start first, or click to activate it here ${range}: the players explore the corner.`;
      default:
        return `Vision is inactive. Click to activate it ${range}.`;
    }
  }
  /** Whether the map tracks turns: shows the turn bar and who has acted. */
  readonly turnsEnabled = input(false);
  /** The fight on the map, shown in place of the turn bar; null when there is none. */
  readonly combat = input<Combat | null>(null);
  /** The fight's log, oldest first. */
  readonly combatLog = input<readonly CombatLogLine[]>([]);
  /** The campaign's initiative rules: the GM may start a fight. Null while the campaign does not use initiative. */
  readonly initiative = input<InitiativeRules | null>(null);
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
  /** Shows the Copy from map button (GM); it is grayed out unless {@link canCopy}. */
  readonly offerCopy = input(false);
  /** Whether other maps have tokens that could be copied onto this one. */
  readonly canCopy = input(false);
  /** The New PC, New NPC or Copy from map button whose form is open; pressing it again closes the form. */
  readonly activeMode = input<NewTokenMode | null>(null);
  protected readonly thumbnailSize = THUMBNAIL_SIZE;
  /** Whether the viewer may delete the token: offers the delete button. */
  readonly canRemove = input<(token: Token) => boolean>(() => false);
  /** The token whose editor is open, for the pressed edit button. */
  readonly editingId = input<string | null>(null);
  /** The edit button: the GM on any token, a player on a PC they control. */
  readonly editRequested = output<Token>();
  readonly newToken = output<NewTokenMode>();
  /** The Import button: a sheet file to add PCs/NPCs from. */
  readonly importFile = output<File>();
  /** The campaign's stats, offered by the stat/skill search. */
  readonly campaignStats = input<readonly CampaignStat[]>([]);
  /** The sheets the viewer may see (the GM all, a player those of the PCs they control), for the stat/skill search. */
  readonly sheets = input<readonly CharacterSheet[]>([]);
  /** Whether the campaign tracks experience in skills: the shown skill gets + and - for each PC/NPC with it. */
  readonly trackExperience = input(false);
  /** The campaign's resources, offered by the search, and what its rests bring back. */
  readonly resources = input<readonly Resource[]>([]);
  /** The campaign's rests, which the GM gives the PCs on the map with Rest. */
  readonly rests = input<readonly Rest[]>([]);
  /**
   * The campaign's in-game time: while it is kept, a rest with a length moves it on, and on a dark map the tip tells
   * what a light that burns down has left.
   */
  readonly time = input<GameTime | null>(null);
  /** Whether the map is dark, where lights count. */
  readonly dark = input(false);
  private readonly timeNow = computed(() => {
    const time = this.time();
    return timeRunning(time) ? time.now : null;
  });
  /** The shown map, which Rest is for. */
  readonly mapId = input<string | null>(null);

  /**
   * Picks (selects), centers on and removes tokens; for the GM also shows an NPC to the players or hides it again,
   * activates the vision of a PC that has none, and runs the turns (New turn, and correcting the counter, which leaves
   * who has acted alone). Marks a token as having acted (the GM any token, a player those they control), loads the
   * sheets the stat/skill search needs and adds the experience of a + (add 1) or - (add -1) by the shown skill.
   */
  protected readonly actions = inject(BoardActions);
  protected readonly rings = inject(DifficultyRings);
  protected readonly hint = CHOICE_HINT;

  protected readonly datalistId = `sheet-search-${nextListId++}`;

  /** GM: Start fight is open. */
  protected readonly starting = signal(false);
  /** GM: + Add to fight is open. */
  protected readonly joining = signal(false);
  /** The GM may start a fight: the campaign uses initiative and the map has none. */
  protected readonly offerFight = computed(
    () => this.isGm() && !!this.initiative() && !this.combat(),
  );
  /** The tokens in the fight, which + Add to fight leaves out. */
  protected readonly inFight = computed(() =>
    (this.combat()?.entries ?? []).flatMap((e) => e.tokenIds),
  );
  private readonly kept = inject(KeptTokenListChoices);
  /** What the viewer has chosen here, kept while another section or page is shown. */
  private readonly choices = computed(() => this.kept.of(this.selfId()));
  protected readonly sheetQuery = computed(() => this.choices().sheetQuery());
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

  /**
   * The GM, once the map has PCs/NPCs, and a player with a PC on it, can show a stat, skill or resource for them; the
   * skills are on the sheets, so the search is there without stats too.
   */
  protected readonly searchOffered = computed(() =>
    this.isGm()
      ? this.tokens().length > 0
      : this.tokens().some((t) => t.type === 'PC' && this.canEdit(t)),
  );

  protected readonly searchEntries = computed(() =>
    sheetSearchEntries(this.campaignStats(), [...this.sheetByToken().values()], this.resources()),
  );
  protected readonly searchMatches = computed(() =>
    matchSheetSearch(this.searchEntries(), this.sheetQuery()),
  );
  /** The stat or skill shown in front of the PCs/NPCs: when exactly one matches. */
  protected readonly shownEntry = computed(() => {
    const matches = this.searchMatches();
    return matches.length === 1 ? matches[0] : null;
  });

  /**
   * The token's value of the shown stat or skill, or null to show its swatch: with the stat's or skill's name. The
   * viewer may roll every value shown, as they see only the sheets of the tokens they control.
   */
  protected shownValue(token: Token): { value: number; name: string } | null {
    const entry = this.shownEntry();
    const value = entry && sheetValue(this.sheetByToken().get(token.id), entry);
    return entry && value !== null ? { value, name: this.entryName(entry) } : null;
  }

  /**
   * How much the token's character has of the shown resource: from its sheet, which the viewer may see, or for a PC
   * without one, the amount everyone sees.
   */
  protected shownAmount(token: Token): ResourceAmount | null {
    const entry = this.shownEntry();
    if (entry?.kind !== 'resource' || !this.canEdit(token)) {
      return null;
    }
    return (
      sheetAmount(this.sheetByToken().get(token.id), entry) ??
      token.resources?.find((r) => r.id === entry.id) ??
      null
    );
  }

  /** The resources everyone sees of a PC, but the one shown by the search, which has its own − and +. */
  protected sharedOf(token: Token): readonly ResourceAmount[] {
    const entry = this.shownEntry();
    const shown = entry?.kind === 'resource' && this.canEdit(token) ? entry.id : null;
    return (token.resources ?? []).filter((r) => r.id !== shown);
  }

  protected readonly amountText = amountText;
  protected readonly isOverMax = isOverMax;
  protected readonly highestFor = highestFor;
  private readonly resourceChanges = inject(ResourceChanges);

  /** − or + on a resource: adds the difference, so that a change someone else made at the same time is kept. */
  protected changeResource(token: Token, amount: ResourceAmount, value: number): void {
    void this.resourceChanges.change(token.id, token.label, amount, {
      add: value - amount.current,
    });
  }

  /** GM, outside a fight: Rest, when one of the campaign's rests brings something back. */
  protected readonly restOffered = computed(
    () =>
      this.isGm() &&
      !this.combat() &&
      offeredRests(this.rests(), this.resources(), this.time()).some((o) => !o.problem),
  );

  /** The PCs on the map, each character once, by name: those a rest is for. */
  protected readonly pcNames = computed(() => {
    const seen = new Set<string>();
    return this.tokens()
      .filter((t) => t.type === 'PC')
      .filter((t) => {
        const key = t.characterId ?? t.id;
        return !seen.has(key) && !!seen.add(key);
      })
      .map((t) => t.label)
      .sort(NUMBERED_ORDER.compare);
  });

  /** A stat by its name ("Styrka"), as the sheet's roll buttons name it; a skill by its own. */
  private entryName(entry: SheetSearchEntry): string {
    return entry.kind === 'stat'
      ? (this.campaignStats().find((s) => s.id === entry.statId)?.name ?? entry.label)
      : entry.label;
  }

  /**
   * A right-click (or Shift+click) on a shown value: opens the ring of difficulties at the pointer, as on the sheet.
   * Without a choice to make (no difficulties, no modifier), it rolls as a click does.
   */
  protected chooseShown(token: Token, label: string, event: MouseEvent): void {
    const entry = this.shownEntry();
    if (!entry || entry.kind === 'resource') {
      return;
    }
    const kind = entry.kind === 'stat' ? 'STAT' : 'SKILL';
    const name = entry.kind === 'stat' ? entry.statId : entry.name;
    event.preventDefault();
    if (!this.rings.openFor({ tokenId: token.id, kind, name, label, ...ringPoint(event) })) {
      this.rollShown(token);
    }
  }

  /** Rolls the shown stat or skill from the token's sheet, as a click on it on the sheet does. */
  protected rollShown(token: Token): void {
    const entry = this.shownEntry();
    if (entry && entry.kind !== 'resource') {
      this.actions.sheetRoll(
        token.id,
        entry.kind === 'stat' ? 'STAT' : 'SKILL',
        entry.kind === 'stat' ? entry.statId : entry.name,
      );
    }
  }

  /** The skill whose experience the PCs/NPCs get + and - for, by name ignoring case. */
  private readonly experienceSkillKey = computed(() => {
    const entry = this.shownEntry();
    return this.trackExperience() && entry?.kind === 'skill' ? entry.name.toLowerCase() : null;
  });

  /** Experience added in the shown skill since it was chosen, by token. */
  private readonly gained = computed(() => {
    const gained = this.choices().gained();
    return gained.skill === this.experienceSkillKey() ? gained.byToken : NONE_GAINED.byToken;
  });

  /** What is typed in the search; when that chooses another skill, the experience added counts from 0 again. */
  protected setSheetQuery(query: string): void {
    const skill = this.experienceSkillKey();
    this.choices().sheetQuery.set(query);
    if (this.experienceSkillKey() !== skill) {
      this.choices().gained.set(NONE_GAINED);
    }
  }

  /** The shown skill on the token's sheet, when it gets + and -. */
  protected experienceSkill(token: Token): CharacterSheet['skills'][number] | null {
    const name = this.experienceSkillKey();
    const sheet = name && this.sheetByToken().get(token.id);
    return (sheet && sheet.skills.find((s) => s.name.toLowerCase() === name)) || null;
  }

  protected gainedOf(token: Token): number {
    return this.gained().get(token.id) ?? 0;
  }

  protected readonly experienceStepNames = experienceStepNames;

  /** Counts the experience added in the shown skill (one more or one less), and adds the difference to the sheet. */
  protected setGained(token: Token, skill: string, gained: number): void {
    const add = gained - this.gainedOf(token);
    if (gained < 0 || add === 0) {
      return;
    }
    this.choices().gained.set({
      skill: this.experienceSkillKey(),
      byToken: new Map(this.gained()).set(token.id, gained),
    });
    void this.actions.addExperience(token.id, skill, add);
  }

  constructor() {
    // The selected PC/NPC's row is scrolled into view, unless its group is folded or the filters hide it.
    scrollToSelected(this.selectedId, inject(ElementRef));
    effect(() => {
      const ids = this.tokenIds();
      if (this.searchOffered() && this.sheetQuery().trim()) {
        untracked(() => this.actions.ensureSheets(ids));
      }
    });
  }

  protected fileChosen(files: File[]): void {
    const [file] = files;
    if (file) {
      this.importFile.emit(file);
    }
  }

  protected readonly filterFrom = LIST_FILTER_FROM;
  protected readonly filter = signal('');

  /** Where the folded groups (PC, NPC) are remembered in this browser. */
  protected readonly foldsKey = 'rrpg.tokenListCollapsed';

  protected readonly groups = computed(() => {
    const needle =
      this.tokens().length > LIST_FILTER_FROM ? this.filter().trim().toLowerCase() : '';
    const shown = this.tokens()
      .filter((t) => !needle || t.label.toLowerCase().includes(needle))
      .sort((a, b) => NUMBERED_ORDER.compare(a.label, b.label));
    const pcs = shown.filter((t) => t.type === 'PC');
    const npcs = shown.filter((t) => t.type === 'NPC');
    // The GM's filter stays as it was while the GM looks at the board as a player, who has none.
    const filter = this.isGm() ? this.npcFilter() : 'all';
    const rows =
      filter === 'all' ? npcs : npcs.filter((t) => t.revealed === (filter === 'revealed'));
    return [
      { type: 'PC' as const, label: 'PCs', tokens: pcs, rows: pcs, count: `${pcs.length}` },
      {
        type: 'NPC' as const,
        label: 'NPCs',
        tokens: npcs,
        rows,
        // The filter is kept, so the heading tells that it leaves NPCs out.
        count: rows.length < npcs.length ? `${rows.length} of ${npcs.length}` : `${npcs.length}`,
      },
    ];
  });

  /** GM only: which NPCs are listed. */
  protected readonly npcFilter = computed(() => this.choices().npcFilter());
  protected readonly npcFilterText = computed(() => NPC_FILTER_TEXTS[this.npcFilter()]);

  /** A press of the NPCs' checkbox: lists those shown to the players, then those hidden from them, then all again. */
  protected nextNpcFilter(event: Event): void {
    const next = NPC_FILTER_TEXTS[this.npcFilter()].next;
    this.choices().npcFilter.set(next);
    // The browser unchecks it on the second press, while it stays checked for the third state.
    (event.target as HTMLInputElement).checked = next !== 'all';
  }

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
      resources: token.resources ?? [],
      label: token.label,
      owner: controllerName(token, this.participants()),
      height:
        elevationDescription(elevationOf(token), this.actions.square(), this.actions.gridShape()) ??
        '',
      light: this.dark() ? (lightState(token.light, this.timeNow()) ?? '') : '',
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
    return shownStates(
      token,
      this.campaignStates(),
      this.showStateTurns(),
      fightEntryNames(this.combat(), this.tokens()),
    );
  }

  protected statesText(token: Token): string {
    return this.statesOf(token)
      .map((s) => {
        const left = shownTurnsText(s);
        return left === null ? s.name : `${s.name} (${left})`;
      })
      .join(', ');
  }

  /** A player who controls no PC on the shown map, told how they get one. */
  protected readonly withoutPc = computed(
    () =>
      !this.isGm() &&
      !this.previewing() &&
      !this.tokens().some((t) => t.type === 'PC' && t.ownerParticipantId === this.selfId()),
  );

  /** Shows the token's card beside the whole row, so the card covers none of the list. */
  protected showStates(token: Token, event: Event): void {
    const row = event.currentTarget as HTMLElement;
    const rect = row.getBoundingClientRect();
    this.statesHover.set({ tokenId: token.id, anchor: rect });
  }

  protected canMark(token: Token): boolean {
    return this.canEdit(token);
  }

  protected readonly valueOf = valueOf;
}
