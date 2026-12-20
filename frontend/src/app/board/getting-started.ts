import { NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { HelpTabLink } from '../core/help-tab';
import { MapState } from '../core/models';
import { keyLabel, SettingsService } from '../core/settings.service';
import { readString, write } from '../core/storage';
import { Icon } from '../ui/icon';
import { VIEWPORT_MARGIN } from '../ui/viewport';

/** Remembers in this browser that the GM has put the getting-started card away for good. */
const DISMISSED_KEY = 'rrpg.gettingStartedDismissed';

export function gettingStartedDismissed(): boolean {
  return readString(DISMISSED_KEY) === 'true';
}

/** Without storage the card just comes back the next time the board is opened. */
export function dismissGettingStarted(): void {
  write(DISMISSED_KEY, 'true');
}

/**
 * Whether a map has nothing drawn on it yet: no picture, walls, drawings, objects or notes, so the getting-started
 * card's first step is still to do. PCs and NPCs do not count: placing the party first does not make the map.
 */
export function mapIsEmpty(map: MapState): boolean {
  return (
    !map.mapImageId &&
    map.walls.length === 0 &&
    map.strokes.length === 0 &&
    map.objects.length === 0 &&
    !map.floors?.length &&
    map.notes.length === 0
  );
}

/**
 * Whether a map holds nothing at all: empty as {@link mapIsEmpty} says, and no PCs or NPCs either. A map file chosen
 * for such a map takes its place (the map is removed once the import has worked), as nothing on it is lost.
 */
export function mapIsBlank(map: MapState): boolean {
  return mapIsEmpty(map) && map.tokens.length === 0;
}

/**
 * A card in the top right corner of the board for the GM, each time the campaign is opened: the five steps to a game
 * (a map, the PCs, the NPCs, the players invited, each player given a PC), each saying where it is done with a button that opens
 * that place, ticked once done (a done step keeps only its title). It is moved by its title bar, the X closes it until
 * the board is opened again, and "Got it" puts it away for good in this browser.
 *
 * The host covers the board, or once the card is dragged the whole browser window, side panels and all (without taking
 * their clicks), and lays the card out where it was dragged: the space above and to the left of the card gives way
 * first, so the card stays in the window when that gets smaller.
 */
@Component({
  selector: 'app-getting-started',
  imports: [Icon, NgTemplateOutlet, HelpTabLink],
  host: {
    '[class.moved]': 'moved()',
    '[style.inset.px]': 'moved() ? margin : null',
    '[style.top.px]': 'moved() ? null : clearTop()',
  },
  template: `
    <div class="above" [style.flex-basis.px]="y()"></div>
    <section
      #card
      class="card floating"
      role="region"
      aria-labelledby="getting-started-heading"
      [style.--x.px]="x()"
    >
      <div
        class="titlebar"
        title="Drag to move"
        (pointerdown)="startDrag($event)"
        (pointermove)="dragTo($event)"
        (pointerup)="endDrag($event)"
        (pointercancel)="endDrag($event)"
      >
        <h2 id="getting-started-heading">Getting started</h2>
        <button
          type="button"
          class="icon close"
          aria-label="Close getting started"
          title="Close: it comes back when the board is opened again"
          (pointerdown)="$event.stopPropagation()"
          (click)="closed.emit()"
        >
          <app-icon name="close" [size]="16" />
        </button>
      </div>
      <div class="content">
        <ol class="plain-list">
          <li [class.done]="mapReady()" data-step="1">
            <ng-container *ngTemplateOutlet="number; context: { n: 1, done: mapReady() }" />
            <div>
              <ng-container
                *ngTemplateOutlet="
                  title;
                  context: { n: 1, text: 'Put a map on the board', done: mapReady() }
                "
              />
              @if (!mapReady() || unfolded().has(1)) {
                <div class="body" id="getting-started-step-1">
                  <p>
                    Map pictures go under <strong>Background</strong> in the Map section:
                    <strong>Upload...</strong> (a picture, or a DD2VTT or RemoteRPG map file),
                    <strong>Library...</strong> or <strong>Generate...</strong>.
                  </p>
                  <div class="actions">
                    <button
                      type="button"
                      class="small"
                      [class.primary]="!mapReady()"
                      (click)="openMapSection()"
                    >
                      Open the Map section
                    </button>
                  </div>
                </div>
              }
            </div>
          </li>
          <li [class.done]="hasPcs()" data-step="2">
            <ng-container *ngTemplateOutlet="number; context: { n: 2, done: hasPcs() }" />
            <div>
              <ng-container
                *ngTemplateOutlet="title; context: { n: 2, text: 'Add the PCs', done: hasPcs() }"
              />
              @if (!hasPcs() || unfolded().has(2)) {
                <div class="body" id="getting-started-step-2">
                  <p>One for each player; make them before or after the players join.</p>
                  <div class="actions">
                    <button type="button" class="small" (click)="addPc.emit()">+ PC</button>
                  </div>
                </div>
              }
            </div>
          </li>
          <li [class.done]="hasNpcs()" data-step="3">
            <ng-container *ngTemplateOutlet="number; context: { n: 3, done: hasNpcs() }" />
            <div>
              <ng-container
                *ngTemplateOutlet="title; context: { n: 3, text: 'Add the NPCs', done: hasNpcs() }"
              />
              @if (!hasNpcs() || unfolded().has(3)) {
                <div class="body" id="getting-started-step-3">
                  <p>
                    The monsters and other characters the players meet, if the game starts with any.
                    New NPCs are hidden from the players (dimmed for you): click the crossed-out eye
                    <app-icon name="eye-off" [size]="14" class="inline-icon" /> on the NPC's row to
                    show it, and again to hide it.
                  </p>
                  <div class="actions">
                    <button type="button" class="small" (click)="addNpc.emit()">+ NPC</button>
                  </div>
                </div>
              }
            </div>
          </li>
          <li [class.done]="invited()" data-step="4">
            <ng-container *ngTemplateOutlet="number; context: { n: 4, done: invited() }" />
            <div>
              <ng-container
                *ngTemplateOutlet="
                  title;
                  context: { n: 4, text: 'Invite the players', done: invited() }
                "
              />
              @if (!invited() || unfolded().has(4)) {
                <div class="body" id="getting-started-step-4">
                  <p>
                    The invite link and the invitation code are under <strong>People</strong> in the
                    top bar. Players join with just a name, no account.
                  </p>
                  <div class="actions">
                    <button
                      type="button"
                      class="small"
                      [attr.aria-expanded]="peopleOpen()"
                      (click)="people.emit()"
                    >
                      Open People
                    </button>
                  </div>
                </div>
              }
            </div>
          </li>
          <li [class.done]="allHavePcs()" data-step="5">
            <ng-container *ngTemplateOutlet="number; context: { n: 5, done: allHavePcs() }" />
            <div>
              <ng-container
                *ngTemplateOutlet="
                  title;
                  context: { n: 5, text: 'Give each PC to its player', done: allHavePcs() }
                "
              />
              @if (!invited()) {
                <p>When players have joined, give each one a PC.</p>
              } @else if (!allHavePcs()) {
                <p>
                  Select a PC, then pick its player under <strong>Controlled by</strong>. The notice
                  when a player joins offers this too.
                </p>
                <p class="waiting">Still without a PC: {{ waitingForPc().join(', ') }}.</p>
                <div class="actions">
                  <button type="button" class="small" (click)="pcsSection.emit()">
                    Open PCs/NPCs
                  </button>
                </div>
              } @else if (unfolded().has(5)) {
                <div class="body" id="getting-started-step-5">
                  <p>
                    Every player who has joined has a PC. To change who controls one, select the PC
                    and pick its player under <strong>Controlled by</strong>.
                  </p>
                  <div class="actions">
                    <button type="button" class="small" (click)="pcsSection.emit()">
                      Open PCs/NPCs
                    </button>
                  </div>
                </div>
              }
            </div>
          </li>
        </ol>
        <ng-template #title let-n="n" let-text="text" let-done="done">
          @if (done) {
            <button
              type="button"
              class="step-toggle"
              [attr.aria-expanded]="unfolded().has(n)"
              [attr.aria-controls]="'getting-started-step-' + n"
              [title]="unfolded().has(n) ? 'Hide what this step says' : 'Show what this step says'"
              (click)="toggle(n)"
            >
              <strong class="title">{{ text }}</strong><span class="sr-only">, done</span>
              <app-icon [name]="unfolded().has(n) ? 'chevron-down' : 'chevron-right'" [size]="14" />
            </button>
          } @else {
            <strong class="title">{{ text }}</strong>
          }
        </ng-template>
        <ng-template #number let-n="n" let-done="done">
          <span class="step" aria-hidden="true">
            @if (done) {
              <app-icon name="check" [size]="14" />
            } @else {
              {{ n }}
            }
          </span>
        </ng-template>
        <p class="more">
          Scroll to zoom, drag the background to pan, and Ctrl+Z (Cmd+Z on a Mac) undoes.
          {{ centering() }} More tools (walls, notes, handouts, sheets ...) turn on with the
          <strong>+</strong> below the icons on either side. <strong>Help</strong> at the top right
          explains everything else, and the
          <a href="#/guide" appHelpTab>step-by-step guides</a> take it one topic at a time.
        </p>
        <button type="button" class="link" (click)="dismissed.emit()">
          Got it, don't show this again
        </button>
      </div>
    </section>
  `,
  styles: `
    /* Over the part of the board the panels leave in sight, until dragged. */
    :host {
      position: absolute;
      inset: var(--space-lg) calc(var(--cover-right, 0px) + var(--space-lg)) var(--space-lg)
        calc(var(--cover-left, 0px) + var(--space-lg));
      z-index: var(--z-board-overlay);
      display: flex;
      flex-direction: column;
      pointer-events: none;
    }
    /* Dragged: above the side panels, as the note and sheet windows. */
    :host(.moved) {
      position: fixed;
      z-index: var(--z-window);
    }
    /* Shrinks before the card does, so the card is never pushed out of the window. */
    .above {
      flex: 0 10000 0;
    }
    .card {
      --width: min(22rem, 100%);
      flex: 0 1 auto;
      min-height: 0;
      display: flex;
      flex-direction: column;
      width: var(--width);
      margin-left: clamp(0px, var(--x), 100% - var(--width));
      border-radius: var(--radius-lg);
      pointer-events: auto;
    }
    /*
     * Until dragged, in the top right corner of the board: a map's PCs start in its top left corner (and its NPCs and
     * objects along the bottom), so the PCs the card's steps add are not hidden under it.
     */
    :host(:not(.moved)) .card {
      margin-left: auto;
    }
    .titlebar {
      flex: none;
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      padding: var(--space-sm) var(--space-sm) var(--space-sm) var(--space-lg);
      background: var(--panel-strong);
      border-bottom: 1px solid var(--border-strong);
      border-radius: var(--radius-lg) var(--radius-lg) 0 0;
      cursor: move;
      touch-action: none;
      user-select: none;
    }
    .close {
      flex: none;
    }
    .content {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      min-height: 0;
      padding: var(--space-md) var(--space-lg) var(--space-lg);
      overflow-y: auto;
    }
    h2 {
      flex: 1;
      margin: 0;
      font-size: var(--text-lg);
    }
    ol {
      display: flex;
      flex-direction: column;
      gap: var(--space-md);
    }
    li {
      display: flex;
      gap: var(--space-sm);
    }
    .step {
      flex: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 1.5rem;
      height: 1.5rem;
      border-radius: 50%;
      background: var(--accent-fill);
      color: #fff;
      font-size: var(--text-sm);
      font-weight: 700;
    }
    li > div {
      flex: 1;
      min-width: 0;
    }
    li.done .step {
      background: var(--success);
    }
    li.done .title {
      color: var(--muted);
    }
    .step-toggle {
      display: flex;
      align-items: center;
      gap: var(--space-2xs);
      width: 100%;
      padding: 0;
      border: none;
      background: none;
      font: inherit;
      color: var(--muted);
      text-align: left;
      cursor: pointer;
    }
    .step-toggle:hover,
    .step-toggle:hover .title {
      color: var(--text);
    }
    p {
      margin: var(--space-2xs) 0 0;
      color: var(--muted);
      font-size: var(--text-sm);
    }
    p.waiting {
      color: var(--text);
    }
    .inline-icon {
      vertical-align: -2px;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-xs);
      margin-top: var(--space-xs);
    }
    .more {
      margin: 0;
    }
    button.link {
      align-self: flex-start;
      font-size: var(--text-sm);
    }
  `,
})
export class GettingStarted {
  private readonly settings = inject(SettingsService);
  /** How to centre the map on a PC/NPC or object, with the key set on the settings page (none when it is unset). */
  protected readonly centering = computed(() => {
    const key = this.settings.shortcuts().center;
    const press = key ? `, or select it and press ${keyLabel(key)},` : '';
    return `Double-click a PC/NPC or object in its list${press} to centre the map on it.`;
  });
  /** Whether the map shown has something on it (a picture, walls, drawings ...): the first step is done. */
  readonly mapReady = input(false);
  /** Whether players have joined the campaign. */
  readonly invited = input(false);
  /** Whether the campaign has PCs, on any map. */
  readonly hasPcs = input(false);
  /** Whether the campaign has NPCs, on any map: the NPC step, which not every game needs, is done. */
  readonly hasNpcs = input(false);
  /** The names of the players who have joined and control no PC yet, as the Controlled by list names them. */
  readonly waitingForPc = input<readonly string[]>([]);
  /**
   * Where the card starts in its corner, in pixels from the top of the board, below the row of notices at the top of
   * the board while that would cover it; null for its own place.
   */
  readonly clearTop = input<number | null>(null);
  /** Whether the top bar's People box is open, for the Open People button's state. */
  readonly peopleOpen = input(false);
  /** Whether every player who has joined has a PC (and some have joined): the last step is done. */
  protected readonly allHavePcs = computed(
    () => this.invited() && this.waitingForPc().length === 0,
  );

  /** Asks for the Map section, its Background group unfolded and focused, where a map's picture is put on. */
  readonly mapSection = output<void>();
  /** Asks for the new PC form. */
  readonly addPc = output<void>();
  /** Asks for the new NPC form. */
  readonly addNpc = output<void>();
  /** Asks for the top bar's People box, with the invite link, to open, or to close when it is open. */
  readonly people = output<void>();
  /** Asks for the PCs/NPCs section, where a selected PC gets its player under Controlled by. */
  readonly pcsSection = output<void>();
  /** The X: the card goes away for now. */
  readonly closed = output<void>();
  /** Got it: the card goes away for good. */
  readonly dismissed = output<void>();

  /** The steps done, by number (1 to 5), as the card ticks them. */
  private readonly done = computed(() => {
    const done = [
      this.mapReady(),
      this.hasPcs(),
      this.hasNpcs(),
      this.invited(),
      this.allHavePcs(),
    ];
    return new Set(done.flatMap((d, i) => (d ? [i + 1] : [])));
  });
  /**
   * The done steps whose text is shown again, by number: a done step's title folds it out and in. Kept for the card's
   * life only; a step that is no longer done leaves it, so that it is folded once it is done again.
   */
  protected readonly unfolded = signal<ReadonlySet<number>>(new Set());

  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    let before = new Set<number>();
    effect(() => {
      const done = this.done();
      const unfolded = untracked(this.unfolded);
      if ([...unfolded].some((n) => !done.has(n))) {
        this.unfolded.set(new Set([...unfolded].filter((n) => done.has(n))));
      }
      // A step done while its own button has the focus (Open People when a player joins) loses that button: the
      // focus goes to its title instead, rather than to the page.
      const focused = [...done].find(
        (n) => !before.has(n) && this.stepOf(document.activeElement) === n,
      );
      before = done;
      if (focused !== undefined) {
        afterNextRender(
          () => this.step(focused)?.querySelector<HTMLElement>('.step-toggle')?.focus(),
          {
            injector: this.injector,
          },
        );
      }
    });
  }

  /** Shows a done step's text and button again, or folds them away, and brings the unfolded text into view. */
  protected toggle(n: number): void {
    const unfolded = new Set(this.unfolded());
    if (unfolded.delete(n)) {
      this.unfolded.set(unfolded);
      return;
    }
    this.unfolded.set(unfolded.add(n));
    afterNextRender(
      () => this.step(n)?.querySelector('.body')?.scrollIntoView?.({ block: 'nearest' }),
      {
        injector: this.injector,
      },
    );
  }

  private step(n: number): HTMLElement | null {
    return this.host.nativeElement.querySelector<HTMLElement>(`li[data-step="${n}"]`);
  }

  /** The number of the step an element is in, if it is in one of this card's steps. */
  private stepOf(element: Element | null): number | undefined {
    const li = element?.closest<HTMLElement>('li[data-step]');
    return li && this.host.nativeElement.contains(li) ? Number(li.dataset['step']) : undefined;
  }

  protected readonly margin = VIEWPORT_MARGIN;
  /** Whether the card has been dragged from its corner of the board. */
  protected readonly moved = signal(false);
  /** Where the card was dragged, in pixels from the top left corner of the host. */
  protected readonly x = signal(0);
  protected readonly y = signal(0);

  private readonly card = viewChild.required<ElementRef<HTMLElement>>('card');
  /** The pointer dragging the title bar, and where it holds the card; null when the card is not dragged. */
  private drag: { pointerId: number; x: number; y: number } | null = null;

  protected startDrag(event: PointerEvent): void {
    if (event.button !== 0 || this.drag) {
      return;
    }
    event.preventDefault();
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    const { x, y } = this.shownAt();
    this.drag = { pointerId: event.pointerId, x: event.clientX - x, y: event.clientY - y };
  }

  protected dragTo(event: PointerEvent): void {
    if (this.drag?.pointerId === event.pointerId) {
      this.moved.set(true);
      this.x.set(event.clientX - this.drag.x);
      this.y.set(Math.max(0, event.clientY - this.drag.y));
    }
  }

  protected endDrag(event: PointerEvent): void {
    if (this.drag?.pointerId === event.pointerId) {
      this.drag = null;
      if (this.moved()) {
        const { x, y } = this.shownAt();
        this.x.set(x);
        this.y.set(y);
      }
    }
  }

  /** Where the card is in the window, which is short of where it was dragged at the window's edges. */
  private shownAt(): { x: number; y: number } {
    const { left, top } = this.card().nativeElement.getBoundingClientRect();
    return { x: left - VIEWPORT_MARGIN, y: top - VIEWPORT_MARGIN };
  }

  /** Sends the GM to Map › Background; a card dragged over the side panels goes back to its corner, out of the way. */
  protected openMapSection(): void {
    this.moved.set(false);
    this.x.set(0);
    this.y.set(0);
    this.mapSection.emit();
  }
}
