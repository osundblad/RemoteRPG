import {
  afterNextRender,
  Component,
  computed,
  ElementRef,
  inject,
  Injectable,
  input,
  OnDestroy,
  output,
  signal,
  viewChildren,
} from '@angular/core';
import { BoardStore } from '../core/board.store';
import { DEFAULT_TESTS, SheetRollKind, TestRules } from '../core/models';
import { placeInViewport } from '../ui/viewport';
import { closeFromBackdrop, suppressContextMenu } from './backdrop';
import { polar, ringSector } from './ring-geometry';

/** Radii of the ring of difficulties, and of the arc of modifiers outside it, in pixels, as the ring of states. */
const INNER = 36;
const OUTER = 100;
const MODS_RADIUS = 124;
const MOD_BUTTON = 26;
const HALF = MODS_RADIUS + MOD_BUTTON;
/** The modifiers offered on the arc; 0 is the difficulty itself. */
export const RING_MODS = [-5, -4, -3, -2, -1, 1, 2, 3, 4, 5] as const;
/** How long the pointer rests on a difficulty before its modifiers appear. */
export const MODS_HOVER_MS = 500;
/** What the ring's one slice says when the campaign has no difficulties, only a modifier. */
export const PLAIN_ROLL = 'Roll';

/** Whether a formula of the rules reads $mod, the modifier the roller gives a roll. */
export function readsMod(rules: TestRules): boolean {
  const formulas = [
    rules.skillRoll,
    rules.skillTarget,
    rules.statRoll,
    rules.statTarget,
    ...rules.levels.flatMap((l) => [l.when, l.confirm?.roll ?? '', l.confirm?.target ?? '']),
    ...rules.difficulties.flatMap((d) => [d.target, d.first?.roll ?? '', d.first?.target ?? '']),
  ];
  return formulas.some((f) => /\$mod\b/.test(f));
}

/** A modifier as the dice log writes it: +2, −2 (a true minus sign). */
export function signedMod(mod: number): string {
  return mod > 0 ? `+${mod}` : mod < 0 ? `−${-mod}` : '±0';
}

/** A test from a sheet whose difficulty is being chosen: what to roll, whose, and where the ring opens. */
export interface RingRequest {
  tokenId: string;
  kind: SheetRollKind;
  name: string;
  /** What is rolled, as the ring's caption says it: "Lyssna". */
  label: string;
  /** Where the ring is centered, in viewport pixels. */
  x: number;
  y: number;
}

/** A test asked to be rolled with a choice of how hard (a right-click, or a Shift+click): what, and the event. */
export interface RollChoiceAsked {
  name: string;
  event: MouseEvent;
}

/** What a test's tooltip adds when the campaign offers a choice of how hard to roll it. */
export const CHOICE_HINT = '; right-click to choose how hard';

/** How hard a test is rolled: one of the campaign's difficulties by name (null: its first) and a modifier. */
export interface RingChoice {
  difficulty: string | null;
  mod: number;
}

/** Where a mouse event asks for the ring: at the pointer, or (from the keyboard's menu key) the middle of its target. */
export function ringPoint(event: MouseEvent): { x: number; y: number } {
  if (event.clientX || event.clientY) {
    return { x: event.clientX, y: event.clientY };
  }
  const target = event.currentTarget ?? event.target;
  if (target instanceof Element) {
    const box = target.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  }
  return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
}

/**
 * The ring of difficulties of the viewer's tests from the sheets: whether the campaign offers a choice (more than one
 * difficulty, or tests that read a modifier), and the ring open now, which the board page shows.
 */
@Injectable({ providedIn: 'root' })
export class DifficultyRings {
  private readonly store = inject(BoardStore);

  /** The campaign's test rules. */
  readonly rules = computed(() => this.store.board()?.settings.tests ?? DEFAULT_TESTS);
  /** The names of the campaign's difficulties, the first the one used unless another is chosen. */
  readonly difficulties = computed(() => this.rules().difficulties.map((d) => d.name));
  /** Whether the campaign's tests read a modifier. */
  readonly takesMod = computed(() => readsMod(this.rules()));
  /** Whether there is anything to choose before a roll, so that a right-click on a test opens the ring. */
  readonly offered = computed(() => this.difficulties().length > 1 || this.takesMod());

  private readonly request = signal<RingRequest | null>(null);
  /** The test whose ring is open, or null. */
  readonly open = this.request.asReadonly();

  /**
   * Opens the ring for a test, when there is something to choose: says whether it did, so that the caller can keep
   * the browser's own menu otherwise.
   */
  openFor(request: RingRequest): boolean {
    if (!this.offered()) {
      return false;
    }
    this.request.set(request);
    return true;
  }

  close(): void {
    this.request.set(null);
  }
}

interface Slice {
  /** The difficulty, by name; null for the first (or for a campaign without difficulties). */
  difficulty: string | null;
  name: string;
  path: string;
  /** Where the slice's name goes, from the top left of the menu. */
  x: number;
  y: number;
  /** The middle of the slice, in degrees clockwise from the top. */
  angle: number;
}

/**
 * The ring of the campaign's difficulties around the pointer, opened by a right-click (or Shift+click) on a skill or
 * stat of a sheet, as the ring of states opens on a PC/NPC: a click on a difficulty rolls the test that hard. Resting
 * on one for half a second shows modifiers outside it (−5 to +5), which roll it that hard with that modifier; without
 * difficulties, the ring is one slice that rolls the test, with its modifiers. With the keyboard, the arrows go round
 * and Enter rolls. Escape or a click elsewhere closes it.
 */
@Component({
  selector: 'app-difficulty-ring',
  host: { '(contextmenu)': 'suppressContextMenu($event)' },
  template: `
    <div
      class="menu-backdrop"
      (pointerdown)="backdropPressed($event)"
      (wheel)="closed.emit()"
    ></div>
    <!-- eslint-disable-next-line @angular-eslint/template/interactive-supports-focus -- the keys come from its items, which take the focus -->
    <div
      class="menu"
      role="menu"
      [attr.aria-label]="'How hard to roll ' + label()"
      [style.left.px]="position().left"
      [style.top.px]="position().top"
      [style.width.px]="size"
      [style.height.px]="size"
      (keydown)="onKey($event)"
      (pointerleave)="clearTimer()"
    >
      <svg [attr.viewBox]="'0 0 ' + size + ' ' + size" [attr.width]="size" [attr.height]="size">
        @for (slice of slices(); track slice.name; let i = $index) {
          <path
            #slice
            class="slice"
            role="menuitem"
            tabindex="-1"
            [class.hovered]="hovered() === i"
            [attr.d]="slice.path"
            [attr.aria-label]="'Roll ' + label() + ', ' + slice.name"
            (pointerenter)="hover(i)"
            (focus)="hovered.set(i)"
            (click)="choose(slice, 0)"
          />
        }
      </svg>
      @for (slice of slices(); track slice.name) {
        <span class="name" [style.left.px]="slice.x" [style.top.px]="slice.y">{{
          slice.name
        }}</span>
      }
      @if (modsFor(); as slice) {
        @for (mod of mods; track mod; let j = $index) {
          <button
            type="button"
            class="mod"
            role="menuitem"
            [style.left.px]="modPosition(slice, j).x"
            [style.top.px]="modPosition(slice, j).y"
            [attr.aria-label]="'Roll ' + label() + ', ' + slice.name + ' ' + signed(mod)"
            (click)="choose(slice, mod)"
          >
            {{ signed(mod) }}
          </button>
        }
      }
      <div class="caption" [style.top.px]="captionTop">
        <strong>{{ label() }}</strong>
        @if (hoveredSlice(); as slice) {
          <span>{{ slice.name }}{{ modsShown() ? ', rest for a modifier' : '' }}</span>
        }
      </div>
    </div>
  `,
  styles: `
    .menu {
      position: fixed;
      z-index: calc(var(--z-menu) + 1);
      pointer-events: none;
    }
    svg {
      position: absolute;
      inset: 0;
      overflow: visible;
    }
    /* As the ring of states: strong edges, as it may lie over the map. */
    .slice {
      pointer-events: auto;
      fill: var(--overlay);
      stroke: var(--field-border);
      stroke-width: 1;
      cursor: pointer;
      outline: none;
    }
    .slice.hovered {
      fill: color-mix(in srgb, var(--accent) 35%, var(--overlay));
      stroke: #ffffffcc;
    }
    .name {
      position: absolute;
      transform: translate(-50%, -50%);
      max-width: ${OUTER - INNER - 6}px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: var(--text-xs);
      font-weight: 600;
      color: #fff;
    }
    .mod {
      pointer-events: auto;
      position: absolute;
      width: ${MOD_BUTTON}px;
      height: ${MOD_BUTTON}px;
      padding: 0;
      transform: translate(-50%, -50%);
      border-radius: 50%;
      font-size: var(--text-xs);
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      background: var(--overlay);
      border: 1px solid #ffffff88;
    }
    .mod:hover,
    .mod:focus-visible {
      background: color-mix(in srgb, var(--accent) 60%, var(--overlay));
      border-color: #fff;
    }
    .caption {
      position: absolute;
      left: 50%;
      transform: translate(-50%, -100%);
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: var(--space-xs) var(--space-sm);
      white-space: nowrap;
      background: var(--overlay);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius);
      font-size: var(--text-sm);
    }
    .caption span {
      color: var(--muted);
      font-size: var(--text-xs);
    }
  `,
})
export class DifficultyRing implements OnDestroy {
  /** The campaign's difficulties by name, the first the default; empty when it has none. */
  readonly difficulties = input.required<readonly string[]>();
  /** Whether the campaign's tests read a modifier, so that the ring offers them. */
  readonly takesMod = input(false);
  /** What is rolled: "Lyssna". */
  readonly label = input('');
  /** Where the ring is centered, in viewport pixels. */
  readonly x = input.required<number>();
  readonly y = input.required<number>();
  readonly chosen = output<RingChoice>();
  readonly closed = output<void>();

  protected readonly suppressContextMenu = suppressContextMenu;
  protected readonly size = HALF * 2;
  protected readonly mods = RING_MODS;
  protected readonly signed = signedMod;
  protected readonly captionTop = HALF - MODS_RADIUS - MOD_BUTTON / 2 - 4;
  protected readonly hovered = signal<number | null>(null);
  /** The slice whose modifiers are showing. */
  private readonly modsIndex = signal<number | null>(null);
  private hoverTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly sliceElements = viewChildren<ElementRef<SVGPathElement>>('slice');

  /** Centered on the pointer, and moved so that the whole ring is in the window, even by the edge of a side panel. */
  protected readonly position = computed(() =>
    placeInViewport(
      { width: this.size, height: this.size },
      { left: this.x() - HALF, top: this.y() - HALF },
      0,
    ),
  );

  protected readonly slices = computed<Slice[]>(() => {
    const names = this.difficulties();
    const entries = names.length
      ? names.map((name, i) => ({ difficulty: i === 0 ? null : name, name }))
      : [{ difficulty: null, name: PLAIN_ROLL }];
    const step = 360 / entries.length;
    return entries.map((entry, i) => {
      const angle = i * step + step / 2;
      const middle =
        entries.length === 1
          ? { x: 0, y: -(INNER + OUTER) / 2 }
          : polar((INNER + OUTER) / 2, angle);
      return {
        ...entry,
        path: ringSector(i * step, (i + 1) * step, INNER, OUTER, HALF),
        x: middle.x + HALF,
        y: middle.y + HALF,
        angle: entries.length === 1 ? 0 : angle,
      };
    });
  });

  protected readonly hoveredSlice = computed(() => {
    const index = this.hovered();
    return index === null ? null : (this.slices()[index] ?? null);
  });

  protected readonly modsShown = computed(() => this.takesMod());

  protected readonly modsFor = computed(() => {
    const index = this.modsIndex();
    return index === null || !this.takesMod() ? null : (this.slices()[index] ?? null);
  });

  constructor() {
    afterNextRender(() => this.sliceElements()[0]?.nativeElement.focus());
  }

  ngOnDestroy(): void {
    this.clearTimer();
  }

  protected backdropPressed(event: PointerEvent): void {
    closeFromBackdrop(event, () => this.closed.emit());
  }

  /** The modifiers sit on an arc outside the slice, centered on it. */
  protected modPosition(slice: Slice, index: number): { x: number; y: number } {
    const spread = ((MOD_BUTTON + 2) / MODS_RADIUS) * (180 / Math.PI);
    const angle = slice.angle + (index - (RING_MODS.length - 1) / 2) * spread;
    const p = polar(MODS_RADIUS, angle);
    return { x: p.x + HALF, y: p.y + HALF };
  }

  protected hover(index: number): void {
    this.hovered.set(index);
    if (this.modsIndex() === index) {
      return;
    }
    this.modsIndex.set(null);
    this.clearTimer();
    if (this.takesMod()) {
      this.hoverTimer = setTimeout(() => this.modsIndex.set(index), MODS_HOVER_MS);
    }
  }

  protected choose(slice: Slice, mod: number): void {
    this.chosen.emit({ difficulty: slice.difficulty, mod });
  }

  /**
   * The keys go from the slice that has the focus: the pointer may rest on another, as when the ring, moved into the
   * window by its edge, opens under it.
   */
  protected onKey(event: KeyboardEvent): void {
    if (event.repeat && (event.key === 'Enter' || event.key === ' ')) {
      // Still held from opening the ring, or from a choice in it: that is no other choice
      event.preventDefault();
      return;
    }
    const slices = this.slices();
    const focused = this.sliceElements().findIndex((e) => e.nativeElement === event.target);
    const index = focused >= 0 ? focused : (this.hovered() ?? 0);
    if (event.key === 'Escape') {
      event.preventDefault();
      this.closed.emit();
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault();
      this.focusSlice((index + 1) % slices.length);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      this.focusSlice((index - 1 + slices.length) % slices.length);
    } else if ((event.key === 'Enter' || event.key === ' ') && event.target instanceof SVGElement) {
      event.preventDefault();
      const slice = slices[index];
      if (slice) {
        this.choose(slice, 0);
      }
    }
  }

  private focusSlice(index: number): void {
    this.hovered.set(index);
    this.sliceElements()[index]?.nativeElement.focus();
  }

  /** Leaving the ring keeps the modifiers that are showing, so they can still be reached. */
  protected clearTimer(): void {
    if (this.hoverTimer !== null) {
      clearTimeout(this.hoverTimer);
      this.hoverTimer = null;
    }
  }
}
