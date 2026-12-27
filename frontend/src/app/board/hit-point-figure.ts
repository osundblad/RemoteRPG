import { NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { BoardStore } from '../core/board.store';
import { SheetCommands } from '../core/commands/sheet-commands';
import { TableCommands } from '../core/commands/table-commands';
import { armorPoints, armorTitle } from '../core/gear';
import { usedArea } from '../core/hit-figure';
import { HitRollChoice } from '../core/hit-roll-choice';
import { locationHit, rollsOf, tableOf } from '../core/hit-tables';
import { CharacterSheet, HitLocationBox } from '../core/models';
import { ClickOnce } from '../ui/click-once';
import { DieFace } from '../ui/die-face';
import { Icon } from '../ui/icon';
import { SegmentedControl, SegmentOption } from '../ui/segmented-control';
import { placeInViewport } from '../ui/viewport';
import { closeFromBackdrop, suppressContextMenu } from './backdrop';
import { errorText } from '../core/api-error';
import { hitLocationLabel } from '../core/rolls';
import { MIN_CURRENT_HP } from './panels/sheet/sheet-rules';

/** Above this max HP a location shows just its numbers: the damage boxes would not fit. */
export const MAX_DAMAGE_BOXES = 50;
/** Damage boxes come in groups of this many, and a group is never split over two lines. */
export const DAMAGE_BOX_GROUP = 5;
const TOTAL = 'total';
/** How far from the token's center the figure opens, in pixels. */
const TOKEN_GAP = 32;
/** How long a hit location roll in the Dice log may take to come back before the figure gives up on it, in ms. */
const ROLL_WAIT_MS = 5000;

/** How many values a random 32-bit unsigned integer can take. */
const UINT32_VALUES = 2 ** 32;

/**
 * A roll of a die with {@code sides} sides, from 1 to sides, made in the browser, every face as likely. A random value
 * in the last, partial run of {@code sides} values is drawn again: taken modulo sides, it would favor the low faces.
 * A die that is no whole number from 1 to 2^32 is refused, as none of its runs would be whole and it would be drawn for
 * ever (the server keeps hit dice from 2 to 100).
 */
export function rollDie(sides: number): number {
  if (!Number.isInteger(sides) || sides < 1 || sides > UINT32_VALUES) {
    throw new RangeError(`A die has from 1 to ${UINT32_VALUES} sides, not ${sides}`);
  }
  const fair = UINT32_VALUES - (UINT32_VALUES % sides);
  const random = new Uint32Array(1);
  do {
    crypto.getRandomValues(random);
  } while (random[0] >= fair);
  return (random[0] % sides) + 1;
}

/** Total HP or a hit location of the sheet; max null when the sheet has no max HP for it. */
export interface FigureEntry {
  key: string;
  locationId: string | null;
  name: string;
  box: HitLocationBox | null;
  max: number | null;
  current: number;
  /** The armor points there, with the gear that is on; null when the campaign has no armor there. */
  ap: number | null;
  /** What the armor points come from, e.g. "Armor points: 2 base, Leather armor +2". */
  apTitle: string;
  /** The rolls of the hit die that hit the location, e.g. "1-3" or "20"; empty for Total HP. */
  rolls: string;
}

/** "3" or "-3" is damage, "+3" healing; anything else is null. */
export function parseHpChange(text: string): number | null {
  const match = /^([+-]?)\s*(\d+)$/.exec(text.trim());
  if (!match) {
    return null;
  }
  const amount = Number(match[2]);
  return match[1] === '+' ? amount : -amount;
}

/**
 * The hit points of a PC or NPC drawn as the figure of its hit locations (laid out by the GM), with Total HP in its own
 * box of the figure when the GM placed it there, and anything not in the figure below it. Each has a box per max HP: crossing off the next box takes a point of damage,
 * clicking a crossed box heals back to it. The field takes damage (3) or healing (+3) for the chosen one. Changes are
 * saved at once; Escape or a click elsewhere closes it. It opens beside the token, and its title bar drags it elsewhere
 * (inside the window) until it closes.
 *
 * A table rolled for in several ways (melee, ranged, ...) has them to pick from above the figure, the one last picked
 * in this browser at first; the rolls shown, and the roll button's die, are those of the one picked. When the GM
 * placed a roll button in the table's figure, it rolls that die: in the Dice log, for all to see (a GM's roll for an
 * NPC hidden from the players), or, when the campaign says so, only here. The roll shows under the die, the button
 * lighting up and the number landing as a new roll in the Dice log does, and the location it hits lights up the same
 * way and is chosen, with the focus in the field for its damage.
 */
@Component({
  selector: 'app-hit-point-figure',
  imports: [ClickOnce, Icon, NgTemplateOutlet, DieFace, SegmentedControl],
  host: {
    '(document:keydown.escape)': 'closed.emit()',
    '(contextmenu)': 'suppressContextMenu($event)',
  },
  template: `
    <div
      class="menu-backdrop"
      (pointerdown)="backdropPressed($event)"
      (wheel)="closed.emit()"
    ></div>
    <div
      #card
      class="card floating"
      role="dialog"
      [attr.aria-label]="'Hit points of ' + label()"
      [style.left.px]="position().left"
      [style.top.px]="position().top"
    >
      <header
        title="Drag to move"
        (pointerdown)="startDrag($event)"
        (pointermove)="dragTo($event)"
        (pointerup)="endDrag($event)"
        (pointercancel)="endDrag($event)"
      >
        <strong>{{ label() }}</strong>
        <button
          type="button"
          class="icon"
          aria-label="Close"
          title="Close (Escape)"
          (pointerdown)="$event.stopPropagation()"
          (click)="closed.emit()"
        >
          <app-icon name="close" [size]="16" />
        </button>
      </header>
      @if (!sheet()) {
        <p class="muted">{{ problem() ?? 'Loading...' }}</p>
      } @else if (!entries().length) {
        <p class="muted">
          No max hit points on this sheet yet. Add them in the sheet of the selected PC or NPC.
        </p>
      } @else {
        @if (rollOptions().length) {
          <app-segmented-control
            class="hit-rolls"
            label="Hit roll"
            [options]="rollOptions()"
            [value]="rollIndex()"
            (picked)="pickRoll($event)"
          />
        }
        @if (placed().length) {
          <div
            class="grid"
            [style.grid-template-columns]="'repeat(' + area().w * 2 + ', calc(var(--cell) / 2))'"
            [style.grid-template-rows]="'repeat(' + area().h * 2 + ', calc(var(--cell) / 2))'"
          >
            @for (entry of placed(); track entry.key) {
              <div
                class="place"
                [style.grid-column]="
                  (entry.box!.x - area().x) * 2 + 1 + ' / span ' + entry.box!.w * 2
                "
                [style.grid-row]="(entry.box!.y - area().y) * 2 + 1 + ' / span ' + entry.box!.h * 2"
              >
                <ng-container *ngTemplateOutlet="part; context: { $implicit: entry }" />
              </div>
            }
            @if (rollBox(); as box) {
              <div
                class="place"
                [style.grid-column]="(box.x - area().x) * 2 + 1 + ' / span ' + box.w * 2"
                [style.grid-row]="(box.y - area().y) * 2 + 1 + ' / span ' + box.h * 2"
              >
                <button
                  type="button"
                  class="roll"
                  appClickOnce
                  [disabled]="rolling()"
                  [attr.aria-label]="rollLabel()"
                  [title]="rollLabel() + (rollsInLog() ? ', in the Dice log' : ', here only')"
                  (click)="rollLocation()"
                >
                  <!-- Made anew for each result, so that it lights up and lands again also on the same number -->
                  @for (run of resultRun(); track run.result) {
                    @if (run.result > 0) {
                      <span class="lit" aria-hidden="true"></span>
                    }
                  }
                  <app-die-face [sides]="hitRoll()!.die" [size]="40" />
                  <span class="rolled" aria-live="polite">
                    @for (run of resultRun(); track run.result) {
                      <span [class.landed]="run.result > 0 && !rolling()">{{
                        rolling() ? '...' : (rolled() ?? 'Roll')
                      }}</span>
                    }
                  </span>
                </button>
              </div>
            }
          </div>
        }
        @if (others().length) {
          <div class="others">
            @for (entry of others(); track entry.key) {
              <div class="place other">
                <ng-container *ngTemplateOutlet="part; context: { $implicit: entry }" />
              </div>
            }
          </div>
        }
        @if (chosen(); as entry) {
          <label class="change">
            <span>{{ entry.name }}</span>
            <input
              #field
              type="text"
              inputmode="numeric"
              placeholder="3 damage, +3 heals"
              [attr.aria-label]="'Damage to ' + entry.name + ', or + and healing'"
              (keydown.enter)="enterTyped($event, entry, field)"
            />
          </label>
        }
        @if (problem(); as text) {
          <p class="problem" role="alert">{{ text }}</p>
        }
      }
    </div>

    <ng-template #part let-entry>
      <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -- a bigger target for the mouse; the name button in it does the same from the keyboard -->
      <div
        class="part"
        [class.chosen]="chosenKey() === entry.key"
        [class.none]="entry.max === null"
        [class.hurt]="entry.max !== null && entry.current < entry.max"
        [class.down]="entry.max !== null && entry.current <= 0"
        [class.maimed]="entry.max !== null && entry.locationId && entry.current <= -entry.max"
        (click)="choose(entry)"
      >
        @if (hitKey() === entry.key) {
          <!-- Made anew for each result, so that the location hit lights up again also on the same number -->
          @for (run of resultRun(); track run.result) {
            <span class="lit" aria-hidden="true"></span>
          }
        }
        <div class="title">
          <button
            type="button"
            class="name"
            [disabled]="entry.max === null"
            [attr.aria-pressed]="chosenKey() === entry.key"
            [title]="'Type damage or healing for ' + entry.name"
            (click)="choose(entry); $event.stopPropagation()"
          >
            {{ entry.name }}
          </button>
          @if (entry.ap) {
            <span class="ap" [title]="entry.apTitle">{{ entry.ap }} AP</span>
          }
          @if (entry.max !== null && entry.current <= 0) {
            <app-icon
              name="blood-drop-full"
              [size]="12"
              [attr.title]="entry.locationId && entry.current <= -entry.max ? 'Maimed' : 'Down'"
            />
          }
        </div>
        <div class="hp-line">
          <span class="numbers">{{
            entry.max === null ? '-' : entry.current + '/' + entry.max
          }}</span>
          @if (entry.rolls) {
            <span class="rolls" [title]="'Hit on ' + entry.rolls + rollNote()">{{
              entry.rolls
            }}</span>
          }
        </div>
        @if (entry.max !== null) {
          @if (entry.max <= maxBoxes) {
            <span class="pips">
              @for (group of pipGroupsOf(entry); track group[0]) {
                <span class="pip-group">
                  @for (i of group; track i) {
                    <button
                      type="button"
                      class="pip"
                      [class.crossed]="i <= entry.max - entry.current"
                      [attr.aria-label]="pipLabel(entry, i)"
                      [title]="pipLabel(entry, i)"
                      (click)="pip(entry, i); $event.stopPropagation()"
                    ></button>
                  }
                </span>
              }
            </span>
          }
        }
      </div>
    </ng-template>
  `,
  styles: `
    .card {
      position: fixed;
      z-index: calc(var(--z-menu) + 1);
      --cell: 3rem;
      padding: var(--space-sm);
      max-width: calc(100vw - 16px);
      max-height: calc(100vh - 16px);
      overflow: auto;
    }
    /* The title bar, which drags the figure. */
    header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-sm);
      margin-bottom: 0.4rem;
      cursor: move;
      touch-action: none;
      user-select: none;
    }
    header button {
      cursor: pointer;
    }
    .muted {
      max-width: 18rem;
      margin: 0;
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .grid {
      display: grid;
      width: max-content;
    }
    .others {
      display: flex;
      flex-wrap: wrap;
      gap: 0;
      margin-top: 0.4rem;
      max-width: calc(var(--cell) * 8);
    }
    .other {
      width: calc(var(--cell) * 2);
      height: calc(var(--cell) * 2);
    }
    .place {
      padding: 2px;
      min-width: 0;
      min-height: 0;
    }
    .part {
      position: relative;
      display: flex;
      flex-direction: column;
      gap: var(--space-2xs);
      height: 100%;
      padding: var(--space-xs);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius);
      background: var(--tint-hover);
      overflow: hidden auto;
      container-type: inline-size;
      font-size: var(--text-xs);
      line-height: 1.15;
      cursor: pointer;
    }
    .part.chosen {
      outline: 2px solid var(--accent);
    }
    .part.none {
      opacity: 0.45;
      cursor: default;
    }
    .part.hurt {
      background: color-mix(in srgb, var(--warning) 15%, transparent);
    }
    .part.down {
      background: color-mix(in srgb, var(--error-strong) 20%, transparent);
      border-color: color-mix(in srgb, var(--error-strong) 67%, transparent);
    }
    .part.maimed {
      background: color-mix(in srgb, var(--danger) 40%, transparent);
      border-color: var(--error-strong);
    }
    .title {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
      color: var(--error-strong);
    }
    .name {
      all: unset;
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-weight: 600;
      color: var(--text);
      cursor: pointer;
    }
    /* all: unset above takes the global focus ring away; this puts it back, inside the part, which clips its edges. */
    .name:focus-visible {
      outline: 2px solid var(--accent-text);
    }
    .hp-line {
      display: flex;
      justify-content: space-between;
      gap: var(--space-xs);
    }
    .numbers {
      color: var(--muted);
    }
    .rolls {
      color: var(--muted);
      white-space: nowrap;
    }
    .ap {
      flex: none;
      color: var(--accent-text);
      font-weight: 600;
    }
    .pips {
      display: flex;
      flex-wrap: wrap;
      gap: 2px 5px;
    }
    .pip-group {
      display: flex;
      gap: 2px;
    }
    /* Narrower than a group of five boxes (5 x 9px + 4 x 2px): no groups, just boxes. */
    @container (width < 53px) {
      .pips {
        column-gap: 2px;
      }
      .pip-group {
        display: contents;
      }
    }
    /* A bright edge, so an empty box shows on every background a part can have (hurt, down, maimed). */
    .pip {
      width: 9px;
      height: 9px;
      padding: 0;
      border: 1px solid #ffffffaa;
      border-radius: var(--radius-sm);
      background: transparent;
      cursor: pointer;
    }
    .pip.crossed {
      background: var(--error-strong);
      border-color: var(--error);
    }
    .roll {
      position: relative;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: var(--space-2xs);
      width: 100%;
      height: 100%;
      padding: var(--space-2xs);
      border: 1px dashed var(--border-strong);
      color: var(--text);
    }
    /*
     * A result just come back lights the button and the location hit up, and lands, as a new roll does in the Dice log
     * (styles.css).
     */
    .lit {
      position: absolute;
      inset: 0;
      border-radius: inherit;
      pointer-events: none;
      animation: roll-lit 1.6s ease-out forwards;
    }
    .rolled {
      font-size: var(--text-sm);
      font-weight: 700;
    }
    .landed {
      display: inline-block;
      animation: roll-land 0.45s cubic-bezier(0.3, 1.4, 0.6, 1);
    }
    @media (prefers-reduced-motion: reduce) {
      .landed {
        animation: none;
      }
    }
    .change {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      margin-top: var(--space-sm);
      font-size: var(--text-sm);
    }
    .change input {
      flex: 1;
      min-width: 0;
    }
    .problem {
      margin: 0.4rem 0 0;
      max-width: 22rem;
    }
    .hit-rolls {
      margin-bottom: var(--space-sm);
    }
  `,
})
export class HitPointFigure {
  private readonly store = inject(BoardStore);
  private readonly sheetCommands = inject(SheetCommands);
  private readonly tableCommands = inject(TableCommands);
  private readonly rollChoice = inject(HitRollChoice);

  readonly tokenId = input.required<string>();
  readonly label = input.required<string>();
  /** Where the token is (viewport pixels): the figure opens beside it. */
  readonly x = input.required<number>();
  readonly y = input.required<number>();
  readonly closed = output<void>();

  protected backdropPressed(event: PointerEvent): void {
    closeFromBackdrop(event, () => this.closed.emit());
  }

  protected readonly suppressContextMenu = suppressContextMenu;

  protected readonly maxBoxes = MAX_DAMAGE_BOXES;
  protected readonly sheet = signal<CharacterSheet | null>(null);
  protected readonly problem = signal<string | null>(null);
  protected readonly chosenKey = signal<string | null>(null);
  /** The last hit location roll; null before the first. */
  protected readonly rolled = signal<number | null>(null);
  /** How many roll results have come back: each new one lights the button (and the location hit) up again. */
  protected readonly results = signal(0);
  /**
   * One item, new with each result: a block repeated over it is made anew, so that what lights up and lands does so
   * again also on the same number. Tracked by its result rather than as itself: Angular warns (in development) when a
   * block tracked as itself is made anew, which here is the point.
   */
  protected readonly resultRun = computed(() => [{ result: this.results() }]);
  /** The key of the part the last roll hit, which lights up with the button; null when it hit none. */
  protected readonly hitKey = signal<string | null>(null);
  /** Where the figure was dragged (its top left corner in the window); null while it stays beside the token. */
  private readonly dragged = signal<{ left: number; top: number } | null>(null);
  /** The pointer dragging the title bar, and where it holds the figure; null when it is not dragged. */
  private drag: { pointerId: number; x: number; y: number } | null = null;
  /** The id of the roll in the Dice log being waited for; null when none is. */
  private readonly waitingFor = signal<string | null>(null);
  /** The hit roll the last roll was made with, whose ranges its result is looked up in. */
  private rolledWith = 0;
  protected readonly rolling = computed(() => this.waitingFor() !== null);
  private readonly cardElement = viewChild<ElementRef<HTMLElement>>('card');
  private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');
  private readonly size = signal({ width: 0, height: 0 });
  /** Saves one change at a time, in order. */
  private saving: Promise<unknown> = Promise.resolve();

  private readonly hitPoints = computed(() => this.store.board()?.hitPoints ?? null);

  /** Total HP and the locations the campaign uses, as far as the sheet has them or the figure shows them. */
  protected readonly entries = computed<FigureEntry[]>(() => {
    const sheet = this.sheet();
    const hp = this.hitPoints();
    if (!sheet || !hp?.enabled) {
      return [];
    }
    const entries: FigureEntry[] = [];
    const armor = !!hp.armorEnabled;
    const apOf = (base: number, number: number | null) => {
      const ap = armorPoints(sheet, base, number);
      return { ap: ap.change, apTitle: armorTitle(base, ap) };
    };
    const noAp = { ap: null, apTitle: '' };
    const table = tableOf(hp, sheet);
    if (hp.hitLocationsUsed) {
      const byId = new Map(sheet.locations.map((l) => [l.locationId, l]));
      for (const location of table?.locations ?? []) {
        const values = location.id ? byId.get(location.id) : undefined;
        if (location.id && (values || location.box)) {
          entries.push({
            key: location.id,
            locationId: location.id,
            name: location.name,
            box: location.box,
            max: values?.max ?? null,
            current: values?.current ?? 0,
            rolls: rollsOf(location, this.rollIndex()),
            ...(armor && values ? apOf(values.ap ?? 0, location.number) : noAp),
          });
        }
      }
    }
    if (!entries.some((e) => e.max !== null) && !(hp.totalHpUsed && sheet.total)) {
      return [];
    }
    if (hp.totalHpUsed && sheet.total) {
      const box =
        hp.hitLocationsUsed && entries.some((e) => e.box) ? (table?.totalBox ?? null) : null;
      entries.push({
        key: TOTAL,
        locationId: null,
        name: 'Total HP',
        box,
        rolls: '',
        ...sheet.total,
        ...(armor && !hp.hitLocationsUsed ? apOf(sheet.totalAp ?? 0, null) : noAp),
      });
    }
    return entries;
  });

  protected readonly placed = computed(() => this.entries().filter((e) => e.box));
  protected readonly others = computed(() => this.entries().filter((e) => !e.box));
  /** The table the sheet uses. */
  protected readonly table = computed(() => tableOf(this.hitPoints(), this.sheet()));
  /** The table's hit roll picked (in this browser, for every figure of the table): the last one used, or its first. */
  protected readonly rollIndex = computed(() => {
    const table = this.table();
    return table ? Math.min(this.rollChoice.indexOf(table), table.rolls.length - 1) : 0;
  });
  protected readonly hitRoll = computed(() => this.table()?.rolls[this.rollIndex()] ?? null);
  /** The table's hit rolls to pick from: only with hit locations and when there are several. */
  protected readonly rollOptions = computed<SegmentOption<number>[]>(() => {
    const rolls = this.table()?.rolls ?? [];
    if (!this.hitPoints()?.hitLocationsUsed || rolls.length < 2) {
      return [];
    }
    return rolls.map((r, i) => ({
      value: i,
      label: r.name,
      text: r.name,
      title: `Show the rolls of ${r.name}, and roll it`,
    }));
  });
  /** The name of the roll picked, in brackets, when there are several to pick from; else nothing. */
  protected readonly rollNote = computed(() =>
    this.rollOptions().length ? ` (${this.hitRoll()?.name})` : '',
  );
  /** What the roll button does, e.g. "Roll a hit location on a D20" or "Roll a Ranged hit location on a D6". */
  protected readonly rollLabel = computed(() => {
    const roll = this.hitRoll();
    const kind = this.rollOptions().length ? `${roll?.name} ` : '';
    return `Roll a ${kind}hit location on a D${roll?.die}`;
  });
  /** Where the roll button sits: only with hit locations, some of them in the figure, and the button placed. */
  protected readonly rollBox = computed(() => {
    const hp = this.hitPoints();
    const box = this.table()?.rollBox ?? null;
    return hp?.hitLocationsUsed && box && this.placed().some((e) => e.locationId) ? box : null;
  });
  protected readonly rollsInLog = computed(() => this.hitPoints()?.hitRollsInLog !== false);
  /** The part of the grid the placed boxes cover: the figure is drawn without the empty grid around it. */
  protected readonly area = computed(() => {
    const box = this.rollBox();
    return usedArea(box ? [...this.placed(), { box }] : this.placed());
  });
  protected readonly chosen = computed(() => {
    const entries = this.entries().filter((e) => e.max !== null);
    return entries.find((e) => e.key === this.chosenKey()) ?? entries[0] ?? null;
  });

  /**
   * Beside the token, to its right or else its left, and level with it, inside the window; once dragged, where it was
   * dragged, inside the window too.
   */
  protected readonly position = computed(() => {
    const size = this.size();
    const dragged = this.dragged();
    return placeInViewport(
      size,
      dragged ?? {
        left: { after: this.x() + TOKEN_GAP, before: this.x() - TOKEN_GAP - size.width },
        top: this.y() - size.height / 2,
      },
    );
  });

  constructor() {
    effect(() => {
      const tokenId = this.tokenId();
      untracked(() => void this.load(tokenId));
    });
    // A roll in the Dice log comes back with the id it was sent with.
    effect(() => {
      const id = this.waitingFor();
      const roll = id ? this.store.rolls().find((r) => r.id === id) : undefined;
      if (roll) {
        untracked(() => {
          this.waitingFor.set(null);
          this.showRoll(roll.results[0]?.total ?? null);
        });
      }
    });
    // One the server did not make never does; a notice has said why.
    effect(() => {
      const id = this.waitingFor();
      if (id && this.store.refusedRolls().includes(id)) {
        untracked(() => this.waitingFor.set(null));
      }
    });
    effect(() => {
      const changed = this.store.changedSheet();
      if (changed && changed.tokenIds.includes(untracked(this.tokenId))) {
        untracked(() => this.sheet.set(changed));
      }
    });
    const destroyed = inject(DestroyRef);
    afterNextRender(() => {
      const element = this.cardElement()?.nativeElement;
      if (!element) {
        return;
      }
      const measure = () =>
        this.size.set({ width: element.offsetWidth, height: element.offsetHeight });
      measure();
      // Measured again as it changes size, where the browser can tell (jsdom cannot); no longer once it is closed.
      if (typeof ResizeObserver === 'undefined') {
        return;
      }
      const observer = new ResizeObserver(measure);
      observer.observe(element);
      destroyed.onDestroy(() => observer.disconnect());
    });
  }

  protected startDrag(event: PointerEvent): void {
    if (event.button !== 0 || this.drag) {
      return;
    }
    event.preventDefault();
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    const { left, top } = this.position();
    this.drag = { pointerId: event.pointerId, x: event.clientX - left, y: event.clientY - top };
  }

  protected dragTo(event: PointerEvent): void {
    if (this.drag?.pointerId === event.pointerId) {
      this.dragged.set({ left: event.clientX - this.drag.x, top: event.clientY - this.drag.y });
    }
  }

  /** Lets go: the figure stays where it is shown, which is short of where it was dragged at the window's edges. */
  protected endDrag(event: PointerEvent): void {
    if (this.drag?.pointerId === event.pointerId) {
      this.drag = null;
      if (this.dragged()) {
        this.dragged.set(this.position());
      }
    }
  }

  private async load(tokenId: string): Promise<void> {
    this.sheet.set(null);
    this.problem.set(null);
    try {
      const sheet = await this.sheetCommands.loadSheet(tokenId);
      if (this.tokenId() === tokenId) {
        this.sheet.set(sheet);
      }
    } catch (e) {
      // A failure for a token shown before is not this one's.
      if (this.tokenId() === tokenId) {
        this.problem.set(errorText(e, 'Could not load the sheet.'));
      }
    }
  }

  /** The box numbers 1 to max HP, in groups of {@link DAMAGE_BOX_GROUP}. */
  protected pipGroupsOf(entry: FigureEntry): number[][] {
    const max = entry.max ?? 0;
    return Array.from({ length: Math.ceil(max / DAMAGE_BOX_GROUP) }, (_, g) =>
      Array.from(
        { length: Math.min(DAMAGE_BOX_GROUP, max - g * DAMAGE_BOX_GROUP) },
        (_, i) => g * DAMAGE_BOX_GROUP + i + 1,
      ),
    );
  }

  protected pipLabel(entry: FigureEntry, i: number): string {
    const crossed = i <= entry.max! - entry.current;
    return crossed
      ? `${entry.name}: heal to ${entry.max! - i + 1}`
      : `${entry.name}: take damage down to ${entry.max! - i}`;
  }

  protected choose(entry: FigureEntry): void {
    if (entry.max === null) {
      return;
    }
    this.chosenKey.set(entry.key);
    setTimeout(() => this.field()?.nativeElement.focus());
  }

  /** Picks another of the table's hit rolls, here and in every figure and sheet of the table; its rolls show. */
  protected pickRoll(index: number): void {
    const table = this.table();
    if (table) {
      this.rollChoice.pick(table, index);
      this.rolled.set(null);
      this.hitKey.set(null);
      this.problem.set(null);
    }
  }

  /**
   * Rolls the die of the hit roll picked for a hit location: in the Dice log, where the result comes back (see the
   * constructor), or only here, as the campaign says.
   */
  protected rollLocation(): void {
    const roll = this.hitRoll();
    if (!roll || this.rolling()) {
      return;
    }
    this.rolledWith = this.rollIndex();
    if (!this.rollsInLog()) {
      this.showRoll(rollDie(roll.die));
      return;
    }
    const id = crypto.randomUUID();
    this.waitingFor.set(id);
    this.problem.set(null);
    const map = this.store.activeMap();
    const token = map?.tokens.find((t) => t.id === this.tokenId());
    // The GM's roll for an NPC is for the GM's eyes, as the NPC's hit points are, and so is one on a map the players
    // are not shown: the line names who is hit.
    const hidden = this.store.isGm() && (token?.type === 'NPC' || !map?.revealed);
    this.tableCommands.rollLabeled(
      `d${roll.die}`,
      hidden,
      id,
      hitLocationLabel(this.label(), this.rollNote()),
    );
    setTimeout(() => {
      if (this.waitingFor() === id) {
        this.waitingFor.set(null);
        this.problem.set('The roll did not come back. Try again.');
      }
    }, ROLL_WAIT_MS);
  }

  /** Shows the roll under the die and chooses the location it hits, with the focus in the field for its damage. */
  private showRoll(value: number | null): void {
    this.rolled.set(value);
    if (value === null) {
      return;
    }
    this.results.update((n) => n + 1);
    const table = this.table();
    const location = table && locationHit(table, this.rolledWith, value);
    this.hitKey.set(location?.id ?? null);
    const entry = location && this.entries().find((e) => e.locationId === location.id);
    if (entry && entry.max !== null) {
      this.problem.set(null);
      this.choose(entry);
    } else if (location) {
      this.problem.set(`${location.name} is hit, but has no max HP on this sheet.`);
    } else {
      this.problem.set(`No hit location on a ${value}.`);
    }
  }

  /** Box {@code i}: crossing it off takes damage up to it; a crossed one heals back to it. */
  protected pip(entry: FigureEntry, i: number): void {
    const damage = entry.max! - entry.current;
    this.choose(entry);
    this.set(entry, entry.max! - (i <= damage ? i - 1 : i));
  }

  /** Enter still held from rolling, which puts the cursor in the field, is not one typed there. */
  protected enterTyped(event: Event, entry: FigureEntry, field: HTMLInputElement): void {
    if (!(event as KeyboardEvent).repeat) {
      this.applyTyped(entry, field);
    }
  }

  private applyTyped(entry: FigureEntry, field: HTMLInputElement): void {
    const change = parseHpChange(field.value);
    if (change === null) {
      this.problem.set('Type damage such as 3, or +3 to heal.');
      return;
    }
    field.value = '';
    this.set(entry, entry.current + change);
  }

  private set(entry: FigureEntry, value: number): void {
    const current = Math.max(MIN_CURRENT_HP, Math.min(entry.max!, value));
    this.problem.set(null);
    if (current === entry.current) {
      return;
    }
    const tokenId = this.tokenId();
    this.saving = this.saving.then(async () => {
      try {
        const sheet = await this.sheetCommands.setCurrentHp(tokenId, entry.locationId, current);
        if (this.tokenId() === tokenId) {
          this.sheet.set(sheet);
        }
      } catch (e) {
        this.problem.set(errorText(e, 'Could not change the HP.'));
      }
    });
  }
}
