import {
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import {
  Creature,
  ImportableToken,
  NewTokenMode,
  Participant,
  RolledNpc,
  SheetInput,
  TableForm,
  TokenType,
} from '../../core/models';
import { errorText } from '../../core/api-error';
import { THUMBNAIL_SIZE } from '../../core/api-urls';
import { BoardStore } from '../../core/board.store';
import { Brought, broughtParts, CreatureBodies } from '../../core/creature-bodies';
import { hasDice, rollsName } from '../../core/creature-form';
import { CreatureLibrary } from '../../core/creature-library';
import {
  copyOf,
  creatureChoices,
  creatureNamed,
  creatureSummary,
  formChoices,
  formTitle,
  freshSheet,
  NpcForm,
  rangeText,
  tableLeftOut,
  typedCreatureName,
} from '../../core/creatures';
import { expandRange, isRange } from '../../core/range-names';
import { Found } from '../../core/search';
import { MAX_COUNT } from '../../pages/board/board-tokens';
import { Icon } from '../../ui/icon';
import { sheetFromYaml } from '../../core/sheet-yaml';
import { SettingsService } from '../../core/settings.service';
import { BoardActions } from '../../pages/board/board-actions';
import { isHexes } from '../../core/hexes';
import { ImageColorSelector } from '../image-color-selector';
import { lengthText } from '../distances';
import { tokenSizeChoices } from '../token-size-choices';
import { InfoTip } from '../../ui/info-tip';
import { SegmentedControl } from '../../ui/segmented-control';
import { StickyActions } from '../../ui/sticky-actions';
import { checkedOf, valueOf } from '../../ui/dom-events';
import { LimitsService } from '../../core/limits';

/**
 * How the token form was opened: the button pressed, the sheet file of an import, and the player a new PC is for (who
 * is then picked under Controlled by).
 */
export interface NewTokenStart {
  mode: NewTokenMode;
  file?: File;
  owner?: string;
}

/**
 * Form for adding a token of the type picked with the New PC or New NPC button. The game master also picks the owner
 * and picture; a player (when the GM allows it) can only name and color a PC token, which the server assigns to them.
 * A sheet file comes with From file beside New PC/NPC (an import: the type, name and sheet from the file), not in
 * this form. Started with Copy from map, the GM gets a list of tokens on other maps to copy onto this one instead.
 *
 * For a new NPC the GM's name field also offers the creature library: typing lists the creatures whose name holds the
 * text, and the book lists them all, those used lately first. A creature picked, or one whose name is typed in full,
 * comes with its sheet and fills in its look and description; its chip's × drops the sheet. Count adds several NPCs,
 * numbered on from those of the map. After adding, a creature stays picked, so Add to board adds more of it.
 *
 * Under the creatures the list offers the NPC forms of the campaign's table projects, rolled each time: picking one
 * rolls a sample (showing what is wrong with the form, if anything), and each Add rolls the form once per NPC, each
 * named as the form names it unless a name is typed. A library creature that rolls a form is added the same way, with
 * its name and look.
 */
@Component({
  selector: 'app-add-token-panel',
  imports: [Icon, ImageColorSelector, InfoTip, RouterLink, SegmentedControl, StickyActions],
  template: `
    @if (copying()) {
      <fieldset class="import">
        <legend class="title ellipsis">Copy from other maps</legend>
        @for (t of importable(); track t.id) {
          <label class="field check">
            <input
              type="checkbox"
              [checked]="chosen().has(t.id)"
              (change)="toggle(t.id, checkedOf($event))"
            />
            {{ t.label }} ({{ t.type }}) &mdash; {{ t.mapName }}
          </label>
        } @empty {
          <p class="hint">There are no tokens on other maps to copy.</p>
        }
        <button type="button" [disabled]="!chosen().size" (click)="importChosen()">
          Copy to this map
        </button>
      </fieldset>
    } @else {
      <fieldset>
        <legend class="title ellipsis">New {{ type() }}</legend>
        @if (importProblems().length) {
          <ul class="problems problem" role="alert">
            @for (p of importProblems(); track $index) {
              <li>{{ p }}</li>
            }
          </ul>
        }
        @if (importing()) {
          @if (sheetName(); as file) {
            <p class="sheet">Sheet: {{ file }}</p>
          }
        }
        @if (leftOut().length) {
          <p class="hint" role="status">Left out: {{ leftOut().join(', ') }}.</p>
        }
        @if (importing()) {
          @if (isGm()) {
            <label class="field"
              >Type
              <select (change)="type.set(valueOf($event) === 'NPC' ? 'NPC' : 'PC')">
                <option value="PC" [selected]="type() === 'PC'">PC</option>
                <option value="NPC" [selected]="type() === 'NPC'">NPC</option>
              </select>
            </label>
          }
        }
        <div class="field">
          <span
            >Name
            @if (isGm() && type() === 'NPC') {
              <app-info-tip
                tipId="npc-range-info"
                label="About adding NPCs"
                text="A name of one of the campaign's creatures (the book lists them) adds that creature, with its sheet and look; a form of the campaign's table projects (rolled each time, under the creatures) rolls a new NPC for each one added. Count adds several, numbered on from those on the map (Orc 5, Orc 6); a name like &quot;Orc [2-5]&quot; adds Orc 2 to Orc 5."
              />
            }
          </span>
          <div class="name-row">
            <input
              #nameInput
              [attr.maxlength]="limits().tokenNameLength"
              aria-label="Name"
              autocomplete="off"
              [attr.role]="libraryShown() ? 'combobox' : null"
              [attr.aria-autocomplete]="libraryShown() ? 'list' : null"
              [attr.aria-expanded]="libraryShown() ? listShown() : null"
              [attr.aria-controls]="libraryShown() ? listId : null"
              [attr.aria-activedescendant]="
                listShown() && highlighted() >= 0 ? listId + '-' + highlighted() : null
              "
              [value]="label()"
              [placeholder]="namePlaceholder()"
              [attr.aria-describedby]="isGm() && type() === 'NPC' ? 'npc-range-info' : null"
              (input)="nameTyped(valueOf($event))"
              (keydown)="nameKey($event)"
              (blur)="listOpen.set(false)"
            />
            @if (libraryShown()) {
              <button
                type="button"
                class="library"
                aria-label="Creatures"
                title="Creatures: the campaign's, kept with their sheet and look, and the forms of its table projects"
                [class.active]="listShown()"
                [attr.aria-expanded]="listShown()"
                [attr.aria-controls]="listId"
                (mousedown)="$event.preventDefault()"
                (click)="toggleList()"
              >
                <app-icon name="creatures" [size]="16" />
              </button>
            }
            @if (listShown()) {
              <ul
                class="plain-list choices floating"
                role="listbox"
                [id]="listId"
                aria-label="Creatures"
              >
                @if (formOptions().length) {
                  <li class="group" role="presentation">This campaign</li>
                }
                @for (found of choices(); track found.item.id; let i = $index) {
                  @let c = found.item;
                  @let spread = library.spread(c.form);
                  <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -- the options are picked from the keyboard in the name field (arrows and Enter) -->
                  <li
                    role="option"
                    [id]="listId + '-' + i"
                    [class.active]="i === highlighted()"
                    [class.broken]="!!spread?.problem"
                    [attr.aria-selected]="i === highlighted()"
                    [attr.title]="spread?.problem ? 'Problem: ' + spread?.problem : null"
                    (mousedown)="$event.preventDefault()"
                    (click)="pick(c)"
                  >
                    @if (c.imageId) {
                      <img
                        class="picture"
                        [src]="actions.imageUrl(c.imageId, thumbnailSize)"
                        alt=""
                      />
                    } @else {
                      <span class="picture" [style.background]="c.color"></span>
                    }
                    <span class="name ellipsis">{{ c.name }}</span>
                    @if (rolls(c.form)) {
                      <span class="rolls" title="Rolled for each NPC added"
                        ><app-icon name="dice" [size]="12"
                      /></span>
                    }
                    <span class="more">{{
                      spread?.problem ? 'Problem' : (found.line ?? summary(c, spread))
                    }}</span>
                  </li>
                } @empty {
                  <li class="none">{{ noChoices() }}</li>
                }
                @if (formOptions().length) {
                  <li class="group" role="presentation">Table projects</li>
                  @for (
                    found of formOptions();
                    track found.item.form.projectId + '/' + found.item.form.name;
                    let j = $index
                  ) {
                    @let f = found.item;
                    @let i = choices().length + j;
                    @let copy = copyOf(f, library.creatures());
                    <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -- the options are picked from the keyboard in the name field (arrows and Enter) -->
                    <li
                      role="option"
                      [id]="listId + '-' + i"
                      [class.active]="i === highlighted()"
                      [attr.aria-selected]="i === highlighted()"
                      [title]="'Each Add rolls new NPCs from ' + f.label + ' (' + f.project + ')'"
                      (mousedown)="$event.preventDefault()"
                      (click)="pickForm(f)"
                    >
                      <span class="picture die"><app-icon name="dice" [size]="14" /></span>
                      <span class="name form-name ellipsis">{{ formTitle(f) }}</span>
                      <span class="more rolled ellipsis">{{ formMore(found, copy) }}</span>
                    </li>
                  }
                }
              </ul>
            }
          </div>
        </div>
        @if (form(); as f) {
          <p class="picked">
            <span class="chip" title="Each Add rolls new NPCs from this form"
              ><app-icon name="dice" [size]="14" />
              <span class="ellipsis">{{ f.label }} · {{ f.project }}</span>
              <button
                type="button"
                class="drop"
                aria-label="Drop the form"
                title="Add a plain NPC, without rolling the form"
                (click)="dropForm()"
              >
                ×
              </button>
            </span>
          </p>
        }
        @if (creature(); as c) {
          <p class="picked">
            <span
              class="chip"
              [title]="
                rolls(c.form) ? 'Rolled anew for each NPC added' : 'Every NPC added is the same'
              "
            >
              @if (c.imageId) {
                <img
                  class="chip-picture"
                  [src]="actions.imageUrl(c.imageId, thumbnailSize)"
                  alt=""
                />
              } @else {
                <span class="chip-picture" [style.background]="c.color"></span>
              }
              <span class="ellipsis">{{ c.name }}</span>
              <button
                type="button"
                class="drop"
                aria-label="Drop the creature"
                title="Add a plain NPC, without the creature's sheet"
                (click)="dropCreature()"
              >
                ×
              </button>
            </span>
          </p>
        }
        @if (rollProblem(); as problem) {
          <p class="problem" role="alert">
            {{ problem.text }}
            @if (problem.table) {
              <a
                class="button small"
                [routerLink]="['/generator', problem.table.projectId]"
                [queryParams]="{ open: problem.table.name }"
                >Edit in Tables</a
              >
            } @else if (problem.creatureId) {
              <a
                class="button small"
                routerLink="/campaign"
                [queryParams]="{ creature: problem.creatureId }"
                >Edit on Campaign page</a
              >
            }
          </p>
        }
        @if (isGm() && type() === 'NPC') {
          <label
            class="field count"
            [title]="
              rangeCount()
                ? 'The range in the name sets how many'
                : 'How many to add, numbered on from those on the map (Orc 5, Orc 6, ...)'
            "
            >Count
            <input
              type="number"
              min="1"
              [max]="maxCount"
              [value]="rangeCount() ?? count()"
              [disabled]="!!rangeCount()"
              (input)="countTyped(valueOf($event))"
              (keydown.enter)="canSubmit() && !adding() && submit()"
            />
          </label>
        }
        <div class="field" [title]="'How many ' + cells() + ' across each token added is'">
          <span
            >Size ({{ cells() }})
            @if (lengthText(size(), actions.square()); as length) {
              <span class="length">· {{ length }}</span>
            }
          </span>
          <app-segmented-control
            label="Token size"
            [options]="sizeChoices()"
            [value]="size()"
            (picked)="size.set($event)"
          />
        </div>
        @if (isGm() && type() === 'PC') {
          <label class="field"
            >Controlled by
            <select (change)="owner.set(valueOf($event))">
              <option value="" [selected]="ownerChoice() === ''">Nobody (GM only)</option>
              @for (p of players(); track p.id) {
                <option [value]="p.id" [selected]="ownerChoice() === p.id">
                  {{ p.displayName }}
                </option>
              }
            </select>
          </label>
        }
        <label class="field"
          >Description
          <textarea
            rows="4"
            [attr.maxlength]="limits().descriptionLength"
            [value]="description()"
            (input)="description.set(valueOf($event))"
          ></textarea>
        </label>
        @if ((creature() || form()) && !description().trim()) {
          <p class="hint">Left empty, each NPC has the description its form rolls.</p>
        }
        @if (isGm() && type() === 'NPC') {
          <p class="hint">
            New NPCs are hidden from the players until you click the crossed-out eye on their row.
          </p>
        }
        <app-image-color-selector
          imageType="TOKEN"
          imageTitle="Image (optional)"
          colorTitle="Shown with the initials when the token has no image"
          [showImage]="isGm()"
          [loadImages]="actions.loadTokenImages"
          [imageUrl]="actions.imageUrl"
          [resetKey]="resetKey()"
          [currentImageId]="creatureImageId()"
          [clearable]="!!creatureImageId()"
          [color]="color()"
          (fileChosen)="image = $event; imageId = null; creatureImageId.set(null)"
          (imageChosen)="imageId = $event.id; image = null; creatureImageId.set(null)"
          (cleared)="imageId = null; creatureImageId.set(null)"
          (colorChange)="color.set($event)"
        />
        @if (!isGm()) {
          <p class="hint">The token is yours: only you (and the game master) can move it.</p>
        }
        <div class="actions" appStickyActions>
          <button type="button" (click)="canceled.emit()">Cancel</button>
          <button
            type="button"
            class="primary"
            [disabled]="!canSubmit() || adding()"
            (click)="submit()"
          >
            {{ adding() ? 'Rolling...' : 'Add to board' }}
          </button>
        </div>
        @if (added(); as text) {
          <p class="hint added" role="status">{{ text }}</p>
        }
      </fieldset>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    fieldset {
      margin-top: 0.2rem;
    }
    legend.title {
      max-width: 100%;
      font-weight: 600;
    }
    .problems {
      margin: 0;
      padding-left: var(--space-lg);
    }
    .sheet {
      margin: 0;
      font-size: var(--text-sm);
      overflow-wrap: anywhere;
    }
    .name-row {
      position: relative;
      display: flex;
      gap: var(--space-xs);
    }
    .name-row input {
      flex: 1;
      min-width: 0;
    }
    .library {
      flex: none;
      padding: 0 var(--space-xs);
    }
    .library.active {
      background: var(--accent-fill);
    }
    /* The library under the name field, as wide as the row (a global .floating card, with smaller corners). */
    .choices {
      position: absolute;
      z-index: var(--z-dropdown);
      top: 100%;
      left: 0;
      right: 0;
      max-height: 16rem;
      overflow-y: auto;
      margin: var(--space-2xs) 0 0;
      padding: var(--space-xs) 0;
      border-radius: var(--radius-sm);
    }
    .choices li {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      padding: var(--space-xs) var(--space-sm);
      cursor: pointer;
    }
    .choices li.active {
      background: var(--accent-fill);
    }
    /* A creature whose form can't be rolled: still picked, to see why. */
    .choices li.broken {
      opacity: 0.6;
    }
    .choices li.none {
      color: var(--muted);
      cursor: default;
    }
    .choices li.group {
      padding-block: var(--space-2xs);
      color: var(--muted);
      font-size: var(--text-sm);
      cursor: default;
    }
    /* A name is shown whole as far as it can be; the line after it gives way first. */
    .choices .name {
      flex: 0 1 auto;
      min-width: 3rem;
    }
    .choices .more {
      flex: 1 1 0;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      text-align: right;
    }
    .choices .rolls {
      display: inline-flex;
      flex: none;
      color: var(--muted);
    }
    .choices .die {
      display: grid;
      place-items: center;
      background: var(--panel-sunken);
    }
    .choices .picture {
      flex: none;
      width: 1.5rem;
      height: 1.5rem;
      border-radius: 50%;
      object-fit: cover;
    }
    .choices .more {
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .picked {
      margin: 0;
    }
    /* The picked creature's picture, or its color without one. */
    .chip-picture {
      flex: none;
      width: 1.1rem;
      height: 1.1rem;
      border-radius: 50%;
      object-fit: cover;
    }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs);
      padding: 0 0 0 var(--space-sm);
      border: 1px solid var(--border);
      border-radius: var(--radius-lg);
      font-size: var(--text-sm);
    }
    .chip .drop {
      padding: 0 var(--space-xs);
      border: none;
      background: none;
    }
    .count input {
      width: 5rem;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: var(--space-sm);
    }
  `,
})
export class AddTokenPanel {
  protected readonly limits = inject(LimitsService).limits;
  readonly isGm = input.required<boolean>();
  readonly players = input.required<readonly Participant[]>();
  /** Tokens on other maps that are not already on this one (GM only). */
  readonly importable = input<readonly ImportableToken[]>([]);
  /**
   * Adds the new PCs/NPCs, copies the tokens the GM chose onto this map, and searches the token images for reusing an
   * existing picture.
   */
  protected readonly actions = inject(BoardActions);
  /** The creatures' pictures are shown small: a small copy is asked for, the one the token list shows too. */
  protected readonly thumbnailSize = THUMBNAIL_SIZE;
  /** Cancel was pressed: the form is to close without adding anything. */
  readonly canceled = output<void>();

  protected readonly chosen = signal(new Set<string>());

  protected toggle(id: string, on: boolean): void {
    this.chosen.update((set) => {
      const next = new Set(set);
      if (on) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  }

  protected readonly checkedOf = checkedOf;
  protected readonly valueOf = valueOf;

  protected importChosen(): void {
    const ids = [...this.chosen()];
    if (ids.length) {
      this.actions.importTokens(ids);
      this.chosen.set(new Set());
    }
  }

  /**
   * Set by the New PC, New NPC and Copy from map buttons; each press is a new object, so pressing the same button again
   * counts.
   */
  readonly start = input<NewTokenStart | null>(null);

  private readonly nameInput = viewChild<ElementRef<HTMLInputElement>>('nameInput');

  /** Copying tokens from other maps instead of adding a new one (GM only). */
  protected readonly copying = computed(() => this.isGm() && this.start()?.mode === 'COPY');
  /** Adding PCs/NPCs from a sheet file, chosen with the Import button. */
  protected readonly importing = computed(() => this.start()?.mode === 'IMPORT');
  /** The type to add, from the button that opened the form; going to copy and back keeps the one before. */
  protected readonly type = linkedSignal<{ mode: NewTokenMode } | null, TokenType>({
    source: this.start,
    computation: (start, previous) =>
      start?.mode === 'PC' || start?.mode === 'NPC' ? start.mode : (previous?.value ?? 'PC'),
  });
  /**
   * The sheet read from the imported or uploaded file, and the file's name; every token added gets a copy of it.
   */
  protected readonly sheet = signal<SheetInput | null>(null);
  protected readonly sheetName = signal<string | null>(null);
  protected readonly importProblems = signal<string[]>([]);
  /** What the sheet file had that could not be used. */
  protected readonly sheetIgnored = signal<string[]>([]);
  protected readonly label = signal('');
  protected readonly description = signal('');
  /** New tokens start with the first color of the token palette. */
  protected readonly color = signal(inject(SettingsService).tokenPaletteColors()[0]);
  /** null = untouched: default to the first player; '' = the GM explicitly chose "nobody". */
  protected readonly owner = linkedSignal<NewTokenStart | null, string | null>({
    source: this.start,
    computation: (start, previous) => start?.owner ?? previous?.value ?? null,
  });
  protected readonly ownerChoice = computed(() => this.owner() ?? this.players()[0]?.id ?? '');
  /** The creature library (GM), and the board's lists that tell what of a creature's sheet the campaign lacks. */
  protected readonly library = inject(CreatureLibrary);
  private readonly store = inject(BoardStore);
  /** The hit location tables NPCs name that the campaign lacks, copied from its table projects before they come. */
  private readonly bodies = inject(CreatureBodies);
  protected readonly listId = 'creature-choices';
  protected readonly maxCount = MAX_COUNT;
  /** The library creature the NPCs are added as; its sheet goes to each of them. */
  protected readonly creature = signal<Creature | null>(null);
  /** The name (in lower case) whose creature the GM dropped with the chip's ×, so typing it does not pick it again. */
  private readonly dropped = signal<string | null>(null);
  /** Whether the library's list is open under the name field. */
  protected readonly listOpen = signal(false);
  /** The option marked with the arrow keys; none (-1) until one is pressed, so Enter adds the name as typed. */
  protected readonly highlighted = signal(-1);
  /** How many NPCs to add, numbered on from those of the map. */
  protected readonly count = signal(1);
  /** The picture the creature picked came with, shown in the picture field until another is chosen. */
  protected readonly creatureImageId = signal<string | null>(null);
  /** The form picked from the list: each Add rolls it once for every NPC; null: none. */
  protected readonly form = signal<NpcForm | null>(null);
  /** What the NPCs are rolled from: the creature picked, or the table project's form picked; null: neither. */
  private readonly source = computed<RollSource | null>(() => {
    const creature = this.creature();
    if (creature) {
      return { creature };
    }
    const form = this.form();
    return form ? { table: form } : null;
  });
  /** What went wrong rolling what is picked (its sample or an Add), and where to fix it; null: nothing. */
  protected readonly rollProblem = signal<RollProblem | null>(null);
  /** Whether Add is rolling the form. */
  protected readonly adding = signal(false);
  /** What the last Add rolled, or null. */
  protected readonly added = signal<string | null>(null);
  /** Bumped by each pick and drop, so a sample rolled for what was picked before is dropped. */
  private sampling = 0;
  /** Whether the name field offers the library: the GM adding NPCs, not from a sheet file. */
  protected readonly libraryShown = computed(
    () => this.isGm() && this.type() === 'NPC' && !this.importing(),
  );
  protected readonly listShown = computed(() => this.libraryShown() && this.listOpen());
  /**
   * The creatures for what is typed (see {@link creatureChoices}); all of them while one is picked or a form, as the
   * name typed then names the NPCs.
   */
  protected readonly choices = computed(() =>
    creatureChoices(
      this.library.creatures(),
      this.picked() ? '' : this.label(),
      this.library.recent(),
    ),
  );
  /** The table projects' NPC forms for what is typed, rolled each time; all of them while something is picked. */
  protected readonly formOptions = computed(() =>
    formChoices(this.library.forms(), this.picked() ? '' : this.label()),
  );
  /** What the list says when it offers none of the campaign's creatures. */
  protected readonly noChoices = computed(() => {
    const creatures = this.library.creatures().length;
    if (!creatures && !this.library.forms().length) {
      return 'No creatures yet. Make some on Campaign › Creatures, or link a table project there.';
    }
    if (!this.formOptions().length) {
      return 'Nothing matches that.';
    }
    return creatures
      ? 'No creature of the campaign matches that.'
      : 'None saved in this campaign yet.';
  });
  /** The names (ignoring case) that more than one of the projects' forms give their NPCs. */
  private readonly sharedTitles = computed(() => {
    const seen = new Set<string>();
    const shared = new Set<string>();
    for (const form of this.library.forms()) {
      const title = formTitle(form).toLocaleLowerCase();
      (seen.has(title) ? shared : seen).add(title);
    }
    return shared;
  });
  /** Whether the forms come from more than one table project. */
  private readonly manyProjects = computed(
    () => new Set(this.library.forms().map((f) => f.project)).size > 1,
  );
  /** Whether a creature or a form is picked. */
  private readonly picked = computed(() => !!this.creature() || !!this.form());
  /** How many options the list has: the creatures, then the forms. */
  private readonly optionCount = computed(() => this.choices().length + this.formOptions().length);
  /**
   * The name field's placeholder: the name the picked form, or creature whose form rolls names, gives its NPCs (one
   * it rolled, for a creature).
   */
  protected readonly namePlaceholder = computed(() => {
    const form = this.form();
    if (form) {
      return form.rolledName ?? `Named by ${form.label}`;
    }
    const creature = this.creature();
    return creature && rollsName(creature.form)
      ? (this.library.spread(creature.form)?.name ?? `Named by ${creature.name}`)
      : '';
  });
  /** How many a range in the name adds ("Orc [2-5]": 4), which then sets the count; null without one. */
  protected readonly rangeCount = computed(() => {
    const names = expandRange(this.label());
    return isRange(names, this.label()) ? names.length : null;
  });
  /**
   * What of the sheet file, or of the creature's sheet, cannot be used in this campaign: a hit location table it names
   * that does not come along from the campaign's table projects first.
   */
  protected readonly leftOut = computed(() => {
    const creature = this.creature();
    const board = this.store.board();
    if (!creature || !board) {
      return this.sheetIgnored();
    }
    const spread = this.library.spread(creature.form);
    const table = tableLeftOut(spread?.table ?? null);
    return [...(table ? [table] : []), ...(spread?.misfits ?? [])];
  });
  protected readonly summary = creatureSummary;
  protected readonly rolls = hasDice;
  protected readonly formTitle = formTitle;
  protected readonly copyOf = copyOf;

  /**
   * What a form's line says after its name, short as the list is narrow: the line of its text that was found (when
   * only its text holds what is typed), else its file's name when another form gives the same name; its project when
   * the forms come from more than one; and the creature copied from it. Hovering the line gives the file and project.
   */
  protected formMore(found: Found<NpcForm>, copy: Creature | undefined): string {
    const form = found.item;
    const shared =
      !!form.rolledName && this.sharedTitles().has(form.rolledName.toLocaleLowerCase());
    return [
      found.line ?? (shared ? form.label : null),
      this.manyProjects() ? form.project : null,
      copy ? 'in campaign as ' + copy.name : null,
    ]
      .filter((part) => !!part)
      .join(' · ');
  }

  /** How many squares across the tokens added are: 1 again with each button that opens the form. */
  protected readonly size = linkedSignal<NewTokenStart | null, number>({
    source: this.start,
    computation: () => 1,
  });
  /** The sizes to pick from, with how wide each is on this map. */
  protected readonly sizeChoices = computed(() =>
    tokenSizeChoices(this.actions.square(), this.actions.gridShape()),
  );
  /** What sizes are counted in: squares, or hexes on a hex map. */
  protected readonly cells = computed(() =>
    isHexes(this.actions.gridShape()) ? 'hexes' : 'squares',
  );
  protected readonly lengthText = lengthText;

  /** A new picture to upload, or an existing token image to reuse; only one is kept at a time (GM only). */
  protected image: File | null = null;
  protected imageId: string | null = null;
  /** Bumped after each add, so the image selector forgets the name it was showing. */
  protected readonly resetKey = signal(0);
  /** Bumped by every button press and upload, so a file read after another one was chosen is dropped. */
  private reading = 0;

  constructor() {
    // A player cannot choose a type: make sure a leftover GM choice never applies.
    effect(() => {
      if (!this.isGm()) {
        this.type.set('PC');
      }
    });
    effect(() => {
      if (this.start() && !this.copying()) {
        this.nameInput()?.nativeElement.focus();
      }
    });
    effect(() => {
      const start = this.start();
      untracked(() => {
        this.clearSheet();
        this.creature.set(null);
        this.form.set(null);
        this.rollProblem.set(null);
        this.added.set(null);
        this.creatureImageId.set(null);
        this.dropped.set(null);
        this.listOpen.set(false);
        this.count.set(1);
        if (start?.mode === 'IMPORT' && start.file) {
          void this.readSheet(start.file);
        }
      });
    });
    // The library is read as the GM opens the form for NPCs, so typing a creature's name finds it.
    effect(() => {
      if (this.start() && this.libraryShown()) {
        untracked(() => this.readLibrary());
      }
    });
    // The creature picked as the library has it now: saved on the Campaign page meanwhile, it is rolled again.
    effect(() => {
      const creatures = this.library.creatures();
      untracked(() => {
        const picked = this.creature();
        const now = picked && creatures.find((c) => c.id === picked.id);
        if (!picked || now === picked) {
          return;
        }
        if (!now) {
          this.dropCreature();
          return;
        }
        this.creature.set(now);
        if (now.form !== picked.form) {
          void this.sample();
        }
      });
    });
  }

  /**
   * The name typed: a creature whose whole name it is (without a range) is picked, unless its chip's × dropped it; any
   * other name names the NPCs of what is picked, which stays. With nothing picked, the list shows the creatures and
   * forms whose name holds the text, when there are any; a form is never picked by typing its name.
   */
  protected nameTyped(text: string): void {
    this.label.set(text);
    this.highlighted.set(-1);
    const typed = typedCreatureName(text).toLowerCase();
    if (this.dropped() !== null && this.dropped() !== typed) {
      this.dropped.set(null);
    }
    const named = this.libraryShown() ? creatureNamed(this.library.creatures(), typed) : undefined;
    if (named && this.dropped() === null && this.creature()?.id !== named.id) {
      this.takeLook(named);
    }
    this.listOpen.set(!!typed && !this.picked() && this.optionCount() > 0);
  }

  /** Arrows mark a creature of the list, Enter picks the one marked or adds, Escape closes the list. */
  protected nameKey(event: KeyboardEvent): void {
    const count = this.optionCount();
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && this.libraryShown()) {
      event.preventDefault();
      this.listOpen.set(true);
      if (count) {
        const step = event.key === 'ArrowDown' ? 1 : -1;
        this.highlighted.update((i) =>
          i < 0 && step < 0 ? count - 1 : (i + step + count) % count,
        );
      }
    } else if (event.key === 'Enter') {
      const i = this.listShown() ? this.highlighted() : -1;
      const creature = i >= 0 ? this.choices()[i]?.item : undefined;
      const form = i >= 0 ? this.formOptions()[i - this.choices().length]?.item : undefined;
      if (creature || form) {
        event.preventDefault();
        if (creature) {
          this.pick(creature);
        } else {
          this.pickForm(form!);
        }
      } else if (this.canSubmit() && !this.adding()) {
        this.listOpen.set(false);
        void this.submit();
      }
    } else if (event.key === 'Escape' && this.listShown()) {
      event.stopPropagation();
      this.listOpen.set(false);
    }
  }

  /** The book: opens the library's list (reading it again), or closes it. */
  protected toggleList(): void {
    const open = !this.listOpen();
    this.listOpen.set(open);
    this.highlighted.set(-1);
    if (open) {
      this.readLibrary();
    }
    this.nameInput()?.nativeElement.focus();
  }

  /** Reads the library and the table projects again, and rolls the creatures with dice for their lines. */
  private readLibrary(): void {
    void this.library
      .load()
      .then((creatures) => this.library.measure(creatures.map((c) => c.form)))
      .catch(() => undefined);
    void this.library.loadProjects().catch(() => undefined);
  }

  /** Picks a creature of the list: its name (none when its form rolls one), look and description. */
  protected pick(creature: Creature): void {
    this.label.set(rollsName(creature.form) ? '' : creature.name);
    this.dropped.set(null);
    this.takeLook(creature);
    this.listOpen.set(false);
    this.highlighted.set(-1);
    this.nameInput()?.nativeElement.focus();
  }

  /**
   * Picks a form of the list: the name field empties, to name the NPCs or leave them named as the form names them, and
   * a sample is rolled, showing what is wrong with the form and taking the look it gives.
   */
  protected pickForm(form: NpcForm): void {
    this.creature.set(null);
    this.dropped.set(null);
    this.form.set(form);
    this.label.set('');
    this.description.set('');
    this.image = null;
    this.imageId = null;
    this.creatureImageId.set(null);
    this.listOpen.set(false);
    this.highlighted.set(-1);
    this.added.set(null);
    this.nameInput()?.nativeElement.focus();
    void this.sample();
  }

  /** The form chip's ×: back to adding plain NPCs. */
  protected dropForm(): void {
    this.sampling++;
    this.form.set(null);
    this.rollProblem.set(null);
  }

  /**
   * Rolls what is picked once, without adding anything: shows what is wrong with it, and takes the size and color a
   * table project's form gives.
   */
  private async sample(): Promise<void> {
    const sampling = ++this.sampling;
    this.rollProblem.set(null);
    const source = this.source();
    if (!source) {
      return;
    }
    const rolled = await this.rollNpcs(source, 1);
    if (sampling !== this.sampling) {
      return; // another form or creature picked, or the form dropped
    }
    if ('problem' in rolled) {
      this.rollProblem.set(rolled.problem);
      return;
    }
    if (!this.form()) {
      return; // a creature of the library, whose look stays
    }
    const look = rolled.looks[0];
    if (look?.size !== undefined) {
      this.size.set(look.size);
    }
    if (look?.color) {
      this.color.set(look.color);
    }
  }

  /**
   * Rolls the creature's or the table project's form {@code times} times and reads the NPCs it made (without
   * experience), or what went wrong: why the form can't be rolled (which blocks Add until it is fixed), the server's
   * error, or what is wrong with the first text that is not a sheet.
   */
  private async rollNpcs(
    source: RollSource,
    times: number,
  ): Promise<
    { npcs: RolledNpc[]; looks: { size?: number; color?: string }[] } | { problem: RollProblem }
  > {
    const problem = (text: string, blocks: boolean): { problem: RollProblem } => ({
      problem: {
        text,
        blocks,
        table: 'table' in source ? source.table.form : null,
        creatureId: 'creature' in source ? source.creature.id : null,
      },
    });
    const title = 'creature' in source ? source.creature.name : source.table.label;
    let texts: string[];
    try {
      if ('creature' in source && !hasDice(source.creature.form)) {
        // Without dice every NPC is the form as written: nothing to ask the server.
        texts = Array.from({ length: times }, () => source.creature.form);
      } else if ('creature' in source) {
        const [roll] = await this.library.rollForms([source.creature.form], times);
        if (!roll?.rolls) {
          return problem(
            `${title} can't be rolled: ${roll?.problem ?? 'it rolled nothing'}.`,
            true,
          );
        }
        texts = roll.rolls;
      } else {
        texts = await this.library.rollTable(source.table.form, times);
      }
    } catch (e) {
      // The server turns a table project's form down when it is wrong: it then can't be added until it is fixed.
      const wrong = e instanceof HttpErrorResponse && e.status === 400;
      return problem(errorText(e, `Could not roll ${title}.`), wrong);
    }
    const npcs: RolledNpc[] = [];
    const looks: { size?: number; color?: string }[] = [];
    for (const text of texts) {
      // A blank form is an NPC without values, not a broken one.
      const read = sheetFromYaml(text.trim() ? text : '{}');
      if (!read.ok) {
        return problem(`${title} did not make a sheet: ${read.problems.join(', ')}.`, true);
      }
      npcs.push({
        name: read.name,
        sheet: freshSheet(read.sheet),
        description: read.sheet.description ?? null,
      });
      looks.push(read.look);
    }
    return { npcs, looks };
  }

  /** The chip's ×: the NPCs are added without the creature's sheet; its look stays to change or keep. */
  protected dropCreature(): void {
    this.sampling++;
    this.dropped.set(typedCreatureName(this.label()).toLowerCase());
    this.creature.set(null);
    this.rollProblem.set(null);
  }

  /** The count typed, from 1 to {@link MAX_COUNT}. */
  protected countTyped(text: string): void {
    const value = Math.floor(Number(text));
    this.count.set(Number.isFinite(value) ? Math.max(1, Math.min(MAX_COUNT, value)) : 1);
  }

  /** Takes the creature, its size, color, picture and description, and rolls a sample of it. */
  private takeLook(creature: Creature): void {
    this.sampling++;
    this.form.set(null);
    this.rollProblem.set(null);
    this.creature.set(creature);
    this.size.set(creature.size);
    this.color.set(creature.color);
    this.image = null;
    this.imageId = creature.imageId;
    this.creatureImageId.set(creature.imageId);
    this.description.set(creature.description ?? '');
    void this.sample();
  }

  /** Forgets the sheet file, its problems and what it left out. */
  protected clearSheet(): void {
    this.reading++;
    this.sheet.set(null);
    this.sheetName.set(null);
    this.importProblems.set([]);
    this.sheetIgnored.set([]);
  }

  /** Reads an imported sheet file: the sheet, and the type, name and description in it. */
  private async readSheet(file: File): Promise<void> {
    const reading = ++this.reading;
    const read = sheetFromYaml(await file.text());
    if (reading !== this.reading) {
      return; // another button was pressed or file chosen meanwhile
    }
    if (!read.ok) {
      this.importProblems.set(read.problems);
      return;
    }
    if (read.type) {
      this.type.set(this.isGm() ? read.type : 'PC');
    }
    if (read.name) {
      this.label.set(read.name);
    }
    if (read.sheet.description) {
      this.description.set(read.sheet.description);
    }
    if (read.look.size !== undefined) {
      this.size.set(read.look.size);
    }
    if (read.look.color) {
      this.color.set(read.look.color);
    }
    this.sheet.set(read.sheet);
    this.sheetName.set(file.name);
    const ignored = [
      ...read.ignored,
      // A picture is named as a file beside the sheet in a ZIP archive, which a single file has not.
      ...(read.look.picture ? [`picture ${read.look.picture} (not in this file)`] : []),
    ];
    this.sheetIgnored.set(
      !this.isGm() && read.type === 'NPC' ? ['type NPC (players add PCs)', ...ignored] : ignored,
    );
  }

  /**
   * Whether Add to board (or Enter in the name) adds: a name is typed or something picked, an import has read its
   * sheet, and what is picked can be rolled.
   */
  protected readonly canSubmit = computed(
    () =>
      (!!this.label().trim() || this.picked()) &&
      (!this.importing() || !!this.sheet()) &&
      !this.rollProblem()?.blocks,
  );

  /**
   * Adds the token, or the NPCs. A creature or form picked is rolled once for every NPC first, which then each get
   * the sheet they rolled; it stays picked (with its name and look) for adding more. Without a name typed, a creature
   * names them, else each has the name its form rolls. The hit location table they name, when the campaign lacks it
   * and a table project of the campaign has it, is copied into the campaign before they are added, nothing asked.
   */
  protected async submit(): Promise<void> {
    const gm = this.isGm();
    const npc = gm && this.type() === 'NPC';
    const source = npc ? this.source() : null;
    const count = npc ? (this.rangeCount() ?? this.count()) : 1;
    const campaign = this.store.me()?.sessionId;
    const left = () => this.store.me()?.sessionId !== campaign;
    let rolled: RolledNpc[] | undefined;
    let brought: Brought | undefined;
    if (source) {
      this.adding.set(true);
      this.rollProblem.set(null);
      try {
        const made = await this.rollNpcs(source, count);
        if ('problem' in made) {
          this.rollProblem.set(made.problem);
          return;
        }
        if (left()) {
          return; // they were for that campaign, and so are the tables they name
        }
        rolled = made.npcs;
        brought = await this.bodies.bring(rolled.map((r) => r.sheet.hp.table ?? ''));
      } finally {
        this.adding.set(false);
      }
      if (left()) {
        return;
      }
    }
    const creature = source && 'creature' in source ? source.creature : null;
    const label =
      this.label().trim() || (creature && !rollsName(creature.form) ? creature.name : '');
    const made = rolled;
    void this.actions
      .addToken({
        type: gm ? this.type() : 'PC',
        label,
        description: this.description().trim() || null,
        color: this.color(),
        ownerParticipantId:
          gm && this.type() === 'PC' && this.ownerChoice() ? this.ownerChoice() : null,
        image: gm ? this.image : null,
        imageId: gm ? this.imageId : null,
        sheet: this.sheet(),
        size: this.size(),
        count,
        ...(made ? { rolled: made } : {}),
      })
      .then((labels) => {
        if (made && labels.length) {
          const tables = brought ? broughtParts(brought, this.store.board()?.hitPoints) : [];
          this.added.set(addedText(labels, made, tables));
        }
      });
    if (source) {
      // A picture file chosen stays for the next ones too: the campaign keeps a file it has already only once.
      if (creature?.id) {
        this.library.used(creature.id);
      }
      return;
    }
    this.label.set('');
    this.description.set('');
    this.image = null;
    this.imageId = null;
    this.creatureImageId.set(null);
    this.resetKey.update((n) => n + 1);
  }
}

/**
 * What an Add that rolled NPCs added, named as the board named them, with what it says of the hit location tables they
 * brought ({@code tables}, see {@link broughtParts}): "Added Orch 4–6 · HP 9–14.", "Added Kentaur 1–2 · HP 20–26 · with
 * the hit location table Kentaurer (from Drakar & Demoner)."
 */
export function addedText(
  labels: readonly string[],
  rolled: readonly RolledNpc[],
  tables: readonly string[] = [],
): string {
  const hp = rolled.flatMap((r) => (r.sheet.hp.total === null ? [] : [r.sheet.hp.total]));
  const hpText = hp.length ? ` · HP ${rangeText([Math.min(...hp), Math.max(...hp)])}` : '';
  return `Added ${[namesText(labels) + hpText, ...tables].join(' · ')}.`;
}

/**
 * The names of NPCs added, short: "Orch 4–6" for a run of numbers after one name, else the names, or the first two
 * and how many more.
 */
export function namesText(labels: readonly string[]): string {
  const numbered = labels.map((l) => /^(.*\S)\s+(\d+)$/.exec(l.trim()));
  const base = numbered[0]?.[1];
  const run =
    labels.length > 1 &&
    numbered.every((m, i) => m && m[1] === base && Number(m[2]) === Number(numbered[0]![2]) + i);
  if (run) {
    return `${base} ${numbered[0]![2]}–${numbered.at(-1)![2]}`;
  }
  if (labels.length <= 3) {
    return labels.length > 1
      ? `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}`
      : (labels[0] ?? '');
  }
  return `${labels[0]}, ${labels[1]} and ${labels.length - 2} more`;
}

/** What NPCs are rolled from: a creature of the library, or a table project's form. */
type RollSource = { creature: Creature } | { table: NpcForm };

/**
 * What went wrong rolling a creature or form: why, whether it blocks adding (the form is wrong, not the connection),
 * and where to fix it: the table project's form, or the creature on the Campaign page.
 */
interface RollProblem {
  text: string;
  blocks: boolean;
  table: TableForm | null;
  creatureId: string | null;
}
