import {
  afterNextRender,
  Component,
  computed,
  ElementRef,
  input,
  OnDestroy,
  output,
  signal,
  viewChildren,
} from '@angular/core';
import { CampaignState, TokenState } from '../core/models';
import { Icon } from '../ui/icon';
import { stateIcon } from '../ui/icons';
import { placeInViewport } from '../ui/viewport';
import { closeFromBackdrop, suppressContextMenu } from './backdrop';

/** Radii of the ring of states, and of the arc of turn numbers outside it, in pixels. */
const INNER = 36;
const OUTER = 100;
const TURNS_RADIUS = 124;
const TURN_BUTTON = 24;
/** Turn numbers offered in the arc; more can be set with the digit keys. */
export const MENU_TURNS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
/** How long the pointer rests on a state before its turn numbers appear. */
export const TURNS_HOVER_MS = 500;
const HALF = TURNS_RADIUS + TURN_BUTTON;

/**
 * A state set or cleared: {@code turns} for a number of turns (null until cleared), counted on the turns of the fight's
 * entry {@code turnOf} rather than the PC/NPC's own (null).
 */
export interface StateChange {
  stateId: string;
  on: boolean;
  turns: number | null;
  turnOf: string | null;
}

/** The fight's entry whose turn it is, on whose turns a state can count down: its id and name. */
export interface TurnOf {
  entryId: string;
  name: string;
}

interface Slice {
  state: CampaignState & { id: string };
  path: string;
  /** Where the slice's icon goes, from the centre. */
  x: number;
  y: number;
  /** The middle of the slice, in degrees clockwise from the top. */
  angle: number;
  active: boolean;
  turnsLeft: number | null;
  timed: boolean;
}

/** A point at {@code radius} and {@code degrees} clockwise from the top, from the centre of the menu. */
function polar(radius: number, degrees: number): { x: number; y: number } {
  const radians = (degrees * Math.PI) / 180;
  return { x: Math.sin(radians) * radius, y: -Math.cos(radians) * radius };
}

/** An annular sector from {@code from} to {@code to} degrees, clockwise from the top. */
function sector(from: number, to: number): string {
  const sweep = Math.min(to - from, 359.99);
  const end = from + sweep;
  const large = sweep > 180 ? 1 : 0;
  const a = polar(OUTER, from);
  const b = polar(OUTER, end);
  const c = polar(INNER, end);
  const d = polar(INNER, from);
  const f = (n: number) => (n + HALF).toFixed(2);
  return (
    `M${f(a.x)} ${f(a.y)}A${OUTER} ${OUTER} 0 ${large} 1 ${f(b.x)} ${f(b.y)}` +
    `L${f(c.x)} ${f(c.y)}A${INNER} ${INNER} 0 ${large} 0 ${f(d.x)} ${f(d.y)}Z`
  );
}

/**
 * The states of one PC or NPC as a ring around it: a click toggles a state (until cleared). Resting on a state that
 * can last turns for half a second shows turn numbers outside it, which set the state for that many turns; with the
 * keyboard, a digit does the same. During another's turn in a fight ({@link turnOf}), a toggle under the ring has
 * the turns set count down on that one's turns rather than the PC/NPC's own ("until the end of the caster's next
 * turn"). Escape or a click elsewhere closes it.
 */
@Component({
  selector: 'app-state-menu',
  imports: [Icon],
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
      [attr.aria-label]="'States of ' + tokenLabel()"
      [style.left.px]="position().left"
      [style.top.px]="position().top"
      [style.width.px]="size"
      [style.height.px]="size"
      (keydown)="onKey($event)"
      (pointerleave)="cancelHover()"
    >
      <svg [attr.viewBox]="'0 0 ' + size + ' ' + size" [attr.width]="size" [attr.height]="size">
        @for (slice of slices(); track slice.state.id; let i = $index) {
          <path
            #slice
            class="slice"
            role="menuitemcheckbox"
            tabindex="-1"
            [class.active]="slice.active"
            [class.hovered]="hovered() === i"
            [attr.d]="slice.path"
            [attr.aria-checked]="slice.active"
            [attr.aria-label]="label(slice)"
            (pointerenter)="hover(i)"
            (focus)="hovered.set(i)"
            (click)="toggle(slice)"
          />
        }
      </svg>
      @for (slice of slices(); track slice.state.id) {
        <span class="icon" [style.left.px]="slice.x" [style.top.px]="slice.y">
          <app-icon [name]="iconOf(slice.state.icon)" [size]="20" />
          @if (slice.turnsLeft !== null) {
            <span class="left">{{ slice.turnsLeft }}</span>
          }
        </span>
      }
      @if (turnsFor(); as slice) {
        @for (n of turns; track n; let j = $index) {
          <button
            type="button"
            class="turn"
            role="menuitem"
            [style.left.px]="turnPosition(slice, j).x"
            [style.top.px]="turnPosition(slice, j).y"
            [attr.aria-label]="turnLabel(slice, n)"
            [class.current]="slice.turnsLeft === n"
            (click)="setTurns(slice, n)"
          >
            {{ n }}
          </button>
        }
      }
      @if (turnOf(); as of) {
        @if (turnsAvailable()) {
          <button
            type="button"
            class="turn-of"
            [style.top.px]="turnOfTop"
            [attr.aria-pressed]="onTheirTurns()"
            [title]="turnOfTitle(of)"
            (click)="onTheirTurns.set(!onTheirTurns())"
          >
            On {{ of.name }}'s turns
          </button>
        }
      }
      <div class="caption" [style.top.px]="captionTop">
        @if (hoveredSlice(); as slice) {
          <strong>{{ slice.state.name }}</strong>
          @if (slice.timed) {
            <span>{{ slice.active ? 'click to clear' : 'click to set' }}, rest for turns</span>
          } @else {
            <span>{{ slice.active ? 'click to clear' : 'click to set' }}</span>
          }
        } @else {
          <strong>{{ tokenLabel() }}</strong>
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
    /*
     * The ring lies on the map picture, so its edges are strong ones that show on any picture. The purple of a state
     * that is on (and of a turn number picked) is the purple of the state badges on the board's tokens, and the yellow
     * of the turns left their numbers': they are the states' own colors, not the app's.
     */
    .slice {
      pointer-events: auto;
      fill: var(--overlay);
      stroke: var(--field-border);
      stroke-width: 1;
      cursor: pointer;
      outline: none;
    }
    .slice.active {
      fill: #5b2a86f0;
    }
    .slice.hovered {
      fill: color-mix(in srgb, var(--accent) 35%, var(--overlay));
      stroke: #ffffffcc;
    }
    .slice.active.hovered {
      fill: #7a3db8f0;
    }
    .icon {
      position: absolute;
      transform: translate(-50%, -50%);
      color: #fff;
      line-height: 0;
    }
    .left {
      position: absolute;
      right: -0.55rem;
      bottom: -0.35rem;
      font-size: var(--text-xs);
      font-weight: 700;
      line-height: 1;
      color: #ffd60a;
      text-shadow:
        0 0 2px #000,
        0 0 2px #000;
    }
    .turn {
      pointer-events: auto;
      position: absolute;
      width: ${TURN_BUTTON}px;
      height: ${TURN_BUTTON}px;
      padding: 0;
      transform: translate(-50%, -50%);
      border-radius: 50%;
      font-size: var(--text-xs);
      font-weight: 700;
      background: var(--overlay);
      border: 1px solid #ffffff88;
    }
    .turn:hover,
    .turn:focus-visible,
    .turn.current {
      background: #5b2a86;
      border-color: #fff;
    }
    /* Under the ring and its turn numbers, as the caption is above them. */
    .turn-of {
      pointer-events: auto;
      position: absolute;
      left: 50%;
      transform: translateX(-50%);
      max-width: ${HALF * 2}px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      padding: var(--space-2xs) var(--space-sm);
      border-radius: 999px;
      font-size: var(--text-xs);
      background: var(--overlay);
      border: 1px solid var(--border-strong);
    }
    .turn-of[aria-pressed='true'] {
      background: #5b2a86;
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
export class StateMenu implements OnDestroy {
  readonly states = input.required<readonly CampaignState[]>();
  /** The states the token is in now. */
  readonly tokenStates = input.required<readonly TokenState[]>();
  readonly tokenLabel = input('');
  /** Where the token's centre is, in viewport pixels. */
  readonly x = input.required<number>();
  readonly y = input.required<number>();
  /** Whether the map tracks turns, so states can be set for a number of them. */
  readonly turnsAvailable = input(false);
  /** The fight's entry whose turn it is, when it is not the PC/NPC's own: turns set may count down on its turns. */
  readonly turnOf = input<TurnOf | null>(null);
  readonly changed = output<StateChange>();
  readonly closed = output<void>();

  protected backdropPressed(event: PointerEvent): void {
    closeFromBackdrop(event, () => this.closed.emit());
  }

  protected readonly suppressContextMenu = suppressContextMenu;

  protected readonly size = HALF * 2;
  protected readonly turns = MENU_TURNS;
  protected readonly captionTop = HALF - TURNS_RADIUS - TURN_BUTTON / 2 - 4;
  protected readonly turnOfTop = HALF + TURNS_RADIUS + TURN_BUTTON / 2 + 4;
  /** Whether the turns set count down on {@link turnOf}'s turns. */
  protected readonly onTheirTurns = signal(false);
  protected readonly hovered = signal<number | null>(null);
  /** The slice whose turn numbers are showing. */
  protected readonly turnsIndex = signal<number | null>(null);
  private hoverTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly sliceElements = viewChildren<ElementRef<SVGPathElement>>('slice');

  /** Centred on the token, and moved so that the whole menu is in the window, even for a token near its edge. */
  protected readonly position = computed(() =>
    placeInViewport(
      { width: this.size, height: this.size },
      { left: this.x() - HALF, top: this.y() - HALF },
      0,
    ),
  );

  protected readonly slices = computed<Slice[]>(() => {
    const states = this.states().filter((s): s is CampaignState & { id: string } => !!s.id);
    const step = 360 / Math.max(states.length, 1);
    const current = new Map(this.tokenStates().map((s) => [s.stateId, s]));
    return states.map((state, i) => {
      const angle = i * step + step / 2;
      const middle = polar((INNER + OUTER) / 2, angle);
      const on = current.get(state.id);
      return {
        state,
        path: sector(i * step, (i + 1) * step),
        x: middle.x + HALF,
        y: middle.y + HALF,
        angle,
        active: !!on,
        turnsLeft: on?.turnsLeft ?? null,
        timed: state.hasDuration && this.turnsAvailable(),
      };
    });
  });

  protected readonly hoveredSlice = computed(() => {
    const index = this.hovered();
    return index === null ? null : (this.slices()[index] ?? null);
  });

  protected readonly turnsFor = computed(() => {
    const index = this.turnsIndex();
    const slice = index === null ? null : this.slices()[index];
    return slice?.timed ? slice : null;
  });

  constructor() {
    afterNextRender(() => this.sliceElements()[0]?.nativeElement.focus());
  }

  ngOnDestroy(): void {
    this.cancelHover();
  }

  protected iconOf(icon: string) {
    return stateIcon(icon);
  }

  protected label(slice: Slice): string {
    return slice.turnsLeft === null
      ? slice.state.name
      : `${slice.state.name}, ${slice.turnsLeft} ${slice.turnsLeft === 1 ? 'turn' : 'turns'} left`;
  }

  /** The turn numbers sit on an arc outside the slice, centred on it. */
  protected turnPosition(slice: Slice, index: number): { x: number; y: number } {
    const spread = ((TURN_BUTTON + 2) / TURNS_RADIUS) * (180 / Math.PI);
    const angle = slice.angle + (index - (MENU_TURNS.length - 1) / 2) * spread;
    const p = polar(TURNS_RADIUS, angle);
    return { x: p.x + HALF, y: p.y + HALF };
  }

  protected hover(index: number): void {
    this.hovered.set(index);
    if (this.turnsIndex() === index) {
      return;
    }
    this.turnsIndex.set(null);
    this.clearTimer();
    if (this.slices()[index]?.timed) {
      this.hoverTimer = setTimeout(() => this.turnsIndex.set(index), TURNS_HOVER_MS);
    }
  }

  /** Leaving the menu keeps the turn numbers that are showing, so they can still be reached. */
  protected cancelHover(): void {
    this.clearTimer();
  }

  protected turnOfTitle(of: TurnOf): string {
    return `Turns set count down at ${of.name}'s turns, not its own (until the end of the caster's next turn, say)`;
  }

  /** A turn number's name: for how many turns, and on whose when they are another's. */
  protected turnLabel(slice: Slice, n: number): string {
    const of = this.theirs();
    return `${slice.state.name} for ${n} ${n === 1 ? 'turn' : 'turns'}${of ? ` of ${of.name}` : ''}`;
  }

  /** The entry on whose turns the turns set count down, when the toggle says so; null for the PC/NPC's own. */
  private theirs(): TurnOf | null {
    return this.onTheirTurns() ? this.turnOf() : null;
  }

  protected toggle(slice: Slice): void {
    this.changed.emit({ stateId: slice.state.id, on: !slice.active, turns: null, turnOf: null });
  }

  protected setTurns(slice: Slice, turns: number): void {
    this.changed.emit({
      stateId: slice.state.id,
      on: true,
      turns,
      turnOf: this.theirs()?.entryId ?? null,
    });
  }

  protected onKey(event: KeyboardEvent): void {
    const slices = this.slices();
    const index = this.hovered() ?? 0;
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
        this.toggle(slice);
      }
    } else if (/^[1-9]$/.test(event.key)) {
      const slice = slices[index];
      if (slice?.timed) {
        event.preventDefault();
        this.setTurns(slice, Number(event.key));
      }
    }
  }

  private focusSlice(index: number): void {
    this.hovered.set(index);
    this.sliceElements()[index]?.nativeElement.focus();
  }

  private clearTimer(): void {
    if (this.hoverTimer !== null) {
      clearTimeout(this.hoverTimer);
      this.hoverTimer = null;
    }
  }
}
