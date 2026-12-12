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
import { RouterLink } from '@angular/router';
import {
  Creature,
  CreatureForm,
  ImportableToken,
  NewTokenMode,
  Participant,
  RolledNpc,
  SheetInput,
  TokenType,
} from '../../core/models';
import { errorText } from '../../core/api-error';
import { BoardStore } from '../../core/board.store';
import { CreatureLibrary } from '../../core/creature-library';
import {
  creatureChoices,
  creatureMisfits,
  creatureNamed,
  creatureSummary,
  formChoices,
  formLabel,
  NpcForm,
  typedCreatureName,
} from '../../core/creatures';
import { expandRange, isRange } from '../../core/range-names';
import { MAX_COUNT } from '../../pages/board/board-tokens';
import { Icon } from '../../ui/icon';
import { sheetFromYaml } from '../../core/sheet-yaml';
import { SettingsService } from '../../core/settings.service';
import { BoardActions } from '../../pages/board/board-actions';
import { ImageColorSelector } from '../image-color-selector';
import { lengthText } from '../distances';
import { tokenSizeChoices } from '../token-size-choices';
import { InfoTip } from '../../ui/info-tip';
import { SegmentedControl } from '../../ui/segmented-control';
import { StickyActions } from '../../ui/sticky-actions';
import { checkedOf, valueOf } from '../../ui/dom-events';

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
                text='A name the creature library has (the book lists them) adds that creature, with its sheet and look; a form of the campaign&apos;s table projects (rolled each time, under the creatures) rolls a new NPC for each one added. Count adds several, numbered on from those on the map (Orc 5, Orc 6); a name like "Orc [2-5]" adds Orc 2 to Orc 5.'
              />
            }
          </span>
          <div class="name-row">
            <input
              #nameInput
              maxlength="50"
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
                aria-label="Creature library"
                title="Creature library: NPCs kept with their sheet and look"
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
                aria-label="Creature library"
              >
                @if (formOptions().length) {
                  <li class="group" role="presentation">Library</li>
                }
                @for (c of choices(); track c.id; let i = $index) {
                  <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -- the options are picked from the keyboard in the name field (arrows and Enter) -->
                  <li
                    role="option"
                    [id]="listId + '-' + i"
                    [class.active]="i === highlighted()"
                    [attr.aria-selected]="i === highlighted()"
                    (mousedown)="$event.preventDefault()"
                    (click)="pick(c)"
                  >
                    @if (c.imageId) {
                      <img class="picture" [src]="actions.imageUrl(c.imageId)" alt="" />
                    } @else {
                      <span class="picture" [style.background]="c.color"></span>
                    }
                    <span class="name ellipsis">{{ c.name }}</span>
                    <span class="more">{{ summary(c) }}</span>
                  </li>
                } @empty {
                  <li class="none">
                    {{
                      library.creatures().length
                        ? 'No creature has that in its name.'
                        : 'No creatures yet. Right-click an NPC on the map and choose Save to library, or upload sheet files under Campaign › Creatures.'
                    }}
                  </li>
                }
                @if (formOptions().length) {
                  <li class="group" role="presentation">Rolled each time</li>
                  @for (
                    f of formOptions();
                    track f.form.projectId + '/' + f.form.name;
                    let j = $index
                  ) {
                    @let i = choices().length + j;
                    <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -- the options are picked from the keyboard in the name field (arrows and Enter) -->
                    <li
                      role="option"
                      [id]="listId + '-' + i"
                      [class.active]="i === highlighted()"
                      [attr.aria-selected]="i === highlighted()"
                      title="Each Add rolls new NPCs from this form"
                      (mousedown)="$event.preventDefault()"
                      (click)="pickForm(f)"
                    >
                      <span class="picture die"><app-icon name="dice" [size]="14" /></span>
                      <span class="name form-name ellipsis">{{ f.label }}</span>
                      <span class="more rolled ellipsis"
                        >{{ f.rolledName ? '→ ' + f.rolledName + ' · ' : '' }}{{ f.project }}</span
                      >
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
              ><app-icon name="dice" [size]="14" /> Rolled each time: {{ f.label }} ({{
                f.project
              }})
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
        @if (rollProblem(); as problem) {
          <p class="problem" role="alert">
            {{ problem.text }}
            <a [routerLink]="['/generator', problem.form.projectId]">Edit in Tables</a>
          </p>
        }
        @if (creature(); as c) {
          <p class="picked">
            <span class="chip" [title]="c.form ? 'Each Add rolls new NPCs from its form' : ''"
              >Sheet: {{ c.name }} ({{ c.form ? 'library, rolled each time' : 'library' }})
              <button
                type="button"
                class="drop"
                aria-label="Drop the library sheet"
                title="Add a plain NPC, without the library's sheet"
                (click)="dropCreature()"
              >
                ×
              </button>
            </span>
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
        <div class="field" title="How many squares across each token added is">
          <span
            >Size (squares)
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
            maxlength="2000"
            [value]="description()"
            (input)="description.set(valueOf($event))"
          ></textarea>
        </label>
        @if (creature() && description().trim()) {
          <p class="hint">The players see the description once the NPC is revealed.</p>
        } @else if (rolledForm() && !description().trim()) {
          <p class="hint">Left empty, each NPC has the description its form rolls.</p>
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
          <button type="button" (click)="cancelled.emit()">Cancel</button>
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
          <p class="hint" role="status">{{ text }}</p>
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
    /* A form's name is shown whole; what it names its NPCs and its project give way first. */
    .choices .name.form-name {
      flex: 0 1 auto;
    }
    .choices .more.rolled {
      flex: 1 1 0;
      min-width: 0;
      text-align: right;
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
    .choices .name {
      flex: 1;
      min-width: 0;
    }
    .choices .more {
      flex: none;
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .picked {
      margin: 0;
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
  readonly isGm = input.required<boolean>();
  readonly players = input.required<readonly Participant[]>();
  /** Tokens on other maps that are not already on this one (GM only). */
  readonly importable = input<readonly ImportableToken[]>([]);
  /**
   * Adds the new PCs/NPCs, copies the tokens the GM chose onto this map, and searches the token images for reusing an
   * existing picture.
   */
  protected readonly actions = inject(BoardActions);
  /** Cancel was pressed: the form is to close without adding anything. */
  readonly cancelled = output<void>();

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
  /** The form the NPCs are rolled from: the one picked, or that of the creature picked; null: none. */
  protected readonly rolledForm = computed<CreatureForm | null>(
    () => this.form()?.form ?? this.creature()?.form ?? null,
  );
  /** What went wrong rolling the form (its sample or an Add), with the form to edit in Tables; null: nothing. */
  protected readonly rollProblem = signal<{ text: string; form: CreatureForm } | null>(null);
  /** Whether Add is rolling the form. */
  protected readonly adding = signal(false);
  /** What the last Add rolled, or null. */
  protected readonly added = signal<string | null>(null);
  /** Bumped by each pick and drop, so a sample rolled for a form picked before is dropped. */
  private sampling = 0;
  /** Whether the name field offers the library: the GM adding NPCs, not from a sheet file. */
  protected readonly libraryShown = computed(
    () => this.isGm() && this.type() === 'NPC' && !this.importing(),
  );
  protected readonly listShown = computed(() => this.libraryShown() && this.listOpen());
  /** The creatures for what is typed, at most 50 (see {@link creatureChoices}). */
  protected readonly choices = computed(() =>
    creatureChoices(this.library.creatures(), this.label(), this.library.recent()).slice(0, 50),
  );
  /**
   * The NPC forms for what is typed, rolled each time: those of the campaign's table projects that no creature rolls;
   * all of them while a form is picked (its name field is only a name for the NPCs).
   */
  protected readonly formOptions = computed(() =>
    formChoices(
      this.library.forms(),
      this.library.creatures(),
      this.form() ? '' : this.label(),
    ).slice(0, 50),
  );
  /** How many options the list has: the creatures, then the forms. */
  private readonly optionCount = computed(() => this.choices().length + this.formOptions().length);
  /** The name field's placeholder: the name the picked form gives its NPCs, when one is picked. */
  protected readonly namePlaceholder = computed(() => {
    const form = this.form();
    return form ? (form.rolledName ?? `Named by ${form.label}`) : '';
  });
  /** How many a range in the name adds ("Orc [2-5]": 4), which then sets the count; null without one. */
  protected readonly rangeCount = computed(() => {
    const names = expandRange(this.label());
    return isRange(names, this.label()) ? names.length : null;
  });
  /** What of the sheet file, or of the creature's sheet, cannot be used in this campaign. */
  protected readonly leftOut = computed(() => {
    const creature = this.creature();
    const board = this.store.board();
    if (!creature || !board) {
      return this.sheetIgnored();
    }
    return creatureMisfits(creature.sheet, board.stats, board.hitPoints, board.fields ?? []);
  });
  protected readonly summary = creatureSummary;

  /** How many squares across the tokens added are: 1 again with each button that opens the form. */
  protected readonly size = linkedSignal<NewTokenStart | null, number>({
    source: this.start,
    computation: () => 1,
  });
  /** The sizes to pick from, with how wide each is on this map. */
  protected readonly sizeChoices = computed(() => tokenSizeChoices(this.actions.square()));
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
        untracked(() => {
          void this.library.load().catch(() => undefined);
          void this.library.loadProjects().catch(() => undefined);
        });
      }
    });
  }

  /**
   * The name typed: a creature whose name it is (without a range) is picked, unless its chip's × dropped it; another
   * name drops the creature picked. The list shows the creatures whose name holds the text, when there are any.
   */
  protected nameTyped(text: string): void {
    this.label.set(text);
    this.highlighted.set(-1);
    const typed = typedCreatureName(text).toLowerCase();
    if (this.dropped() !== null && this.dropped() !== typed) {
      this.dropped.set(null);
    }
    const named = this.libraryShown() ? creatureNamed(this.library.creatures(), typed) : undefined;
    if (named && this.dropped() === null) {
      if (this.creature()?.id !== named.id) {
        this.takeLook(named);
      }
    } else if (!named) {
      this.creature.set(null);
    }
    // With a form picked the name is the NPCs' own; a form is never picked by typing its name.
    this.listOpen.set(!!typed && !this.form() && this.optionCount() > 0);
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
      const creature = i >= 0 ? this.choices()[i] : undefined;
      const form = i >= 0 ? this.formOptions()[i - this.choices().length] : undefined;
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
      void this.library.load().catch(() => undefined);
      void this.library.loadProjects().catch(() => undefined);
    }
    this.nameInput()?.nativeElement.focus();
  }

  /** Picks a creature of the list: its name, sheet, look and description. */
  protected pick(creature: Creature): void {
    this.label.set(creature.name);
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
    void this.sample(form.form);
  }

  /** The form chip's ×: back to adding plain NPCs. */
  protected dropForm(): void {
    this.sampling++;
    this.form.set(null);
    this.rollProblem.set(null);
  }

  /** Rolls the form once, without adding anything: shows what is wrong with it, and takes the size and color it gives. */
  private async sample(form: CreatureForm): Promise<void> {
    const sampling = ++this.sampling;
    this.rollProblem.set(null);
    const rolled = await this.rollNpcs(form, 1);
    if (sampling !== this.sampling) {
      return; // another form or creature picked, or the form dropped
    }
    if ('problem' in rolled) {
      this.rollProblem.set({ text: rolled.problem, form });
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
   * Rolls the form {@code times} times and reads the NPCs it made, or what went wrong: the server's error, or what is
   * wrong with the first text that is not a sheet.
   */
  private async rollNpcs(
    form: CreatureForm,
    times: number,
  ): Promise<
    { npcs: RolledNpc[]; looks: { size?: number; color?: string }[] } | { problem: string }
  > {
    let texts: string[];
    try {
      texts = await this.library.roll(form, times);
    } catch (e) {
      return { problem: errorText(e, 'Could not roll the form.') };
    }
    const npcs: RolledNpc[] = [];
    const looks: { size?: number; color?: string }[] = [];
    for (const text of texts) {
      const read = sheetFromYaml(text);
      if (!read.ok) {
        return {
          problem: `${formLabel(form.name)} did not make a sheet: ${read.problems.join(', ')}.`,
        };
      }
      npcs.push({
        name: read.name,
        sheet: read.sheet,
        description: read.sheet.description ?? null,
      });
      looks.push(read.look);
    }
    return { npcs, looks };
  }

  /** The chip's ×: the NPCs are added without the creature's sheet; its look stays to change or keep. */
  protected dropCreature(): void {
    this.dropped.set(typedCreatureName(this.label()).toLowerCase());
    this.creature.set(null);
  }

  /** The count typed, from 1 to {@link MAX_COUNT}. */
  protected countTyped(text: string): void {
    const value = Math.floor(Number(text));
    this.count.set(Number.isFinite(value) ? Math.max(1, Math.min(MAX_COUNT, value)) : 1);
  }

  /** Takes the creature's sheet, size, color, picture and description; one that rolls a form rolls a sample. */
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
    this.description.set(creature.sheet.description ?? '');
    if (creature.form) {
      void this.sample(creature.form);
    }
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

  /** Whether Add to board (or Enter in the name) adds: a name is typed, and an import has read its sheet. */
  protected readonly canSubmit = computed(
    () => (!!this.label().trim() || !!this.form()) && (!this.importing() || !!this.sheet()),
  );

  /**
   * Adds the token, or the NPCs: each with its own copy of the creature's sheet when one is picked, which then stays
   * picked (with its name and look) for adding more of it. A form picked, or that of the creature picked, is rolled
   * once for every NPC first, which then each get the sheet they rolled.
   */
  protected async submit(): Promise<void> {
    const gm = this.isGm();
    const npc = gm && this.type() === 'NPC';
    const creature = npc ? this.creature() : null;
    const form = npc ? this.rolledForm() : null;
    const count = npc ? (this.rangeCount() ?? this.count()) : 1;
    let rolled: RolledNpc[] | undefined;
    if (form) {
      this.adding.set(true);
      this.rollProblem.set(null);
      const made = await this.rollNpcs(form, count).finally(() => this.adding.set(false));
      if ('problem' in made) {
        this.rollProblem.set({ text: made.problem, form });
        return;
      }
      rolled = made.npcs;
    }
    const label = this.label().trim();
    void this.actions.addToken({
      type: gm ? this.type() : 'PC',
      label,
      description: this.description().trim() || null,
      color: this.color(),
      ownerParticipantId:
        gm && this.type() === 'PC' && this.ownerChoice() ? this.ownerChoice() : null,
      image: gm ? this.image : null,
      imageId: gm ? this.imageId : null,
      sheet: creature && !form ? creature.sheet : this.sheet(),
      size: this.size(),
      count,
      ...(rolled ? { rolled } : {}),
    });
    if (rolled && form) {
      this.added.set(addedText(label, rolled, formLabel(form.name)));
    }
    if (creature || this.form()) {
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

/** What an Add that rolled a form added: "Added Orch ×3, rolled from orch normal · HP 9–14". */
export function addedText(label: string, rolled: readonly RolledNpc[], form: string): string {
  const names = [...new Set(rolled.map((r) => label || r.name?.trim() || 'NPC'))];
  const who = names.length === 1 ? names[0] : `${rolled.length} NPCs`;
  const many = names.length === 1 && rolled.length > 1 ? ` ×${rolled.length}` : '';
  const hp = rolled.flatMap((r) => (r.sheet.hp.total === null ? [] : [r.sheet.hp.total]));
  const low = Math.min(...hp);
  const high = Math.max(...hp);
  const hpText = !hp.length ? '' : low === high ? ` · HP ${low}` : ` · HP ${low}–${high}`;
  return `Added ${who}${many}, rolled from ${form}${hpText}.`;
}
