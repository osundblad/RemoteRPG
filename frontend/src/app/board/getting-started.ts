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
import { BoardTool } from '../core/board-tools';
import { HelpTabLink } from '../core/help-tab';
import { MapState } from '../core/models';
import { keyLabel, SettingsService } from '../core/settings.service';
import { readString, write } from '../core/storage';
import { Icon } from '../ui/icon';
import { VIEWPORT_MARGIN } from '../ui/viewport';
import { GettingStartedMemory } from './getting-started-memory';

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

/** A player who has joined and controls no PC yet, as the Controlled by list names them. */
export interface WaitingPlayer {
  id: string;
  name: string;
}

/** The steps of the card: those to a game, and those of Try it on my own (walls, notes, view). */
export type StepId = 'map' | 'pcs' | 'npcs' | 'walls' | 'notes' | 'view' | 'invite' | 'give';

/** How a step stands: still to do, done (ticked), or skipped as not needed in this game (a dash). */
export type StepState = 'todo' | 'done' | 'skipped';

/**
 * A card in the top right corner of the board for the GM, each time the campaign is opened: the steps to a game, in the
 * order they are done. A map, the PCs and the NPCs come first; then **Try it on my own**, folded, with what a GM can try
 * before anyone joins (walls and fog of war, notes and handouts, the player view); then **Ready for players**, which
 * shows the last two steps (inviting the players, a PC for each) in its place, as does a player joining however they
 * were invited. Each step says where it is done with a button that opens that place and is ticked once done; a step
 * this game does without (no map, no NPCs, players who play no PC) can be skipped. A done or skipped step keeps only
 * its title, which folds its text out again. Once every step of the game is done or skipped the card says so and no
 * longer opens by itself in the campaign (see {@link GettingStartedMemory}, which keeps all this per campaign in this
 * browser). It is moved by its title bar, the X closes it until the board is opened again, and "Got it" puts it away
 * for good in this browser.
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
          <li
            [class.done]="state().map === 'done'"
            [class.skipped]="state().map === 'skipped'"
            data-step="map"
          >
            <ng-container *ngTemplateOutlet="mark; context: { n: 1, state: state().map }" />
            <div>
              <ng-container
                *ngTemplateOutlet="
                  title;
                  context: { id: 'map', text: 'Put a map on the board', state: state().map }
                "
              />
              @if (shows('map')) {
                <div class="step-body" id="getting-started-step-map">
                  <p>
                    Map pictures go under <strong>Background</strong> in the Map section:
                    <strong>Upload...</strong> (a picture, or a DD2VTT or RemoteRPG map file),
                    <strong>Library...</strong> (<strong>Samples</strong> has one to start with) or
                    <strong>Generate...</strong>.
                  </p>
                  <div class="actions">
                    <button
                      type="button"
                      class="small"
                      [class.primary]="state().map === 'todo'"
                      (click)="openMapSection()"
                    >
                      Open the Map section
                    </button>
                    @if (state().map === 'todo') {
                      <ng-container
                        *ngTemplateOutlet="
                          skipButton;
                          context: {
                            id: 'map',
                            why: 'No map in this game: mark the step as not needed',
                          }
                        "
                      />
                    }
                  </div>
                  @if (state().map === 'skipped') {
                    <ng-container
                      *ngTemplateOutlet="
                        skippedLine;
                        context: {
                          id: 'map',
                          text: 'Skipped. It ticks itself once the map has something on it.',
                        }
                      "
                    />
                  }
                </div>
              }
            </div>
          </li>
          <li [class.done]="state().pcs === 'done'" data-step="pcs">
            <ng-container *ngTemplateOutlet="mark; context: { n: 2, state: state().pcs }" />
            <div>
              <ng-container
                *ngTemplateOutlet="
                  title;
                  context: { id: 'pcs', text: 'Add the PCs', state: state().pcs }
                "
              />
              @if (shows('pcs')) {
                <div class="step-body" id="getting-started-step-pcs">
                  <p>One for each player; make them before or after the players join.</p>
                  <div class="actions">
                    <button type="button" class="small" (click)="addPc.emit()">+ PC</button>
                  </div>
                </div>
              }
            </div>
          </li>
          <li
            [class.done]="state().npcs === 'done'"
            [class.skipped]="state().npcs === 'skipped'"
            data-step="npcs"
          >
            <ng-container *ngTemplateOutlet="mark; context: { n: 3, state: state().npcs }" />
            <div>
              <ng-container
                *ngTemplateOutlet="
                  title;
                  context: { id: 'npcs', text: 'Add the NPCs', state: state().npcs }
                "
              />
              @if (shows('npcs')) {
                <div class="step-body" id="getting-started-step-npcs">
                  <p>
                    The monsters and other characters the players meet, if the game starts with any.
                    New NPCs are hidden from the players (dimmed for you): click the crossed-out eye
                    <app-icon name="eye-off" [size]="14" class="inline-icon" /> on the NPC's row to
                    show it, and again to hide it.
                  </p>
                  <div class="actions">
                    <button type="button" class="small" (click)="addNpc.emit()">+ NPC</button>
                    @if (state().npcs === 'todo') {
                      <ng-container
                        *ngTemplateOutlet="
                          skipButton;
                          context: {
                            id: 'npcs',
                            why: 'No NPCs to start with: mark the step as not needed',
                          }
                        "
                      />
                    }
                  </div>
                  @if (state().npcs === 'skipped') {
                    <ng-container
                      *ngTemplateOutlet="
                        skippedLine;
                        context: {
                          id: 'npcs',
                          text: 'Skipped. It ticks itself once the campaign has an NPC.',
                        }
                      "
                    />
                  }
                </div>
              }
            </div>
          </li>
          <li class="group" [class.done]="tried() === 3" data-step="explore">
            <span
              class="step open"
              [class.done]="tried() === 3"
              [class.open]="tried() < 3"
              aria-hidden="true"
            >
              @if (tried() === 3) {
                <app-icon name="check" [size]="14" />
              }
            </span>
            <div>
              <button
                type="button"
                class="step-toggle explore-toggle"
                [attr.aria-expanded]="record().exploreOpen"
                aria-controls="getting-started-explore"
                [title]="
                  record().exploreOpen
                    ? 'Fold away what to try on your own'
                    : 'Show what to try on your own, before anyone joins'
                "
                (click)="toggleExplore()"
              >
                <strong class="title" [class.muted]="tried() === 3">Try it on my own</strong>
                <span class="count">{{ ' · ' + tried() }} of 3</span
                ><span class="sr-only"> done</span>
                <app-icon
                  [name]="record().exploreOpen ? 'chevron-down' : 'chevron-right'"
                  [size]="14"
                />
              </button>
              @if (record().exploreOpen) {
                <div class="step-body" id="getting-started-explore">
                  <p>Nothing here needs players.</p>
                  <ul class="plain-list sub">
                    <li [class.done]="state().walls === 'done'" data-step="walls">
                      <ng-container
                        *ngTemplateOutlet="mark; context: { n: null, state: state().walls }"
                      />
                      <div>
                        <ng-container
                          *ngTemplateOutlet="
                            title;
                            context: {
                              id: 'walls',
                              text: 'Walls and fog of war',
                              state: state().walls,
                            }
                          "
                        />
                        @if (shows('walls')) {
                          <div class="step-body" id="getting-started-step-walls">
                            <p>
                              Walls, doors and windows block what the PCs see. Draw them in
                              <strong>Walls</strong>, then switch on <strong>Fog of war</strong> in
                              the Map section, below <strong>Background</strong>.
                            </p>
                            @if (wallsStillToDo(); as still) {
                              <p class="waiting">{{ still }}</p>
                            }
                            @if (invited() && !fogOn()) {
                              <p class="waiting">
                                Players who have joined see the fog as soon as you switch it on.
                              </p>
                            }
                            <div class="actions">
                              <ng-container
                                *ngTemplateOutlet="
                                  toolButton;
                                  context: { tool: 'WALLS', label: 'Walls' }
                                "
                              />
                              <button type="button" class="small" (click)="openFog()">
                                Open the Map section
                              </button>
                            </div>
                          </div>
                        }
                      </div>
                    </li>
                    <li [class.done]="state().notes === 'done'" data-step="notes">
                      <ng-container
                        *ngTemplateOutlet="mark; context: { n: null, state: state().notes }"
                      />
                      <div>
                        <ng-container
                          *ngTemplateOutlet="
                            title;
                            context: {
                              id: 'notes',
                              text: 'Notes and handouts',
                              state: state().notes,
                            }
                          "
                        />
                        @if (shows('notes')) {
                          <div class="step-body" id="getting-started-step-notes">
                            <p>
                              A note sits on a spot of the map, with text for you or for the
                              players; a handout is a letter, picture or scrap of map you give the
                              players.
                            </p>
                            <div class="actions">
                              <ng-container
                                *ngTemplateOutlet="
                                  toolButton;
                                  context: { tool: 'NOTES', label: 'Notes' }
                                "
                              />
                              <ng-container
                                *ngTemplateOutlet="
                                  toolButton;
                                  context: { tool: 'HANDOUTS', label: 'Handouts' }
                                "
                              />
                            </div>
                          </div>
                        }
                      </div>
                    </li>
                    <li [class.done]="state().view === 'done'" data-step="view">
                      <ng-container
                        *ngTemplateOutlet="mark; context: { n: null, state: state().view }"
                      />
                      <div>
                        <ng-container
                          *ngTemplateOutlet="
                            title;
                            context: {
                              id: 'view',
                              text: 'See it as your players',
                              state: state().view,
                            }
                          "
                        />
                        @if (shows('view')) {
                          <div class="step-body" id="getting-started-step-view">
                            <p>
                              <strong>Player view</strong>{{ playerViewKey() }} in the top bar shows
                              the board as the players get it: the fog dark, hidden NPCs gone. Drag
                              the amber Preview PC to see what a PC would see from there. This card
                              waits until you press <strong>Back to GM view</strong>.
                            </p>
                            <div class="actions">
                              <button type="button" class="small" (click)="playerView.emit()">
                                Open Player view
                              </button>
                            </div>
                          </div>
                        }
                      </div>
                    </li>
                  </ul>
                  <p>
                    More in the help: <a href="#/help#fog-of-war" appHelpTab>Fog of war</a>,
                    <a href="#/help#player-view-gm" appHelpTab>Player view</a>,
                    <a href="#/help#handouts" appHelpTab>Handouts</a>.
                  </p>
                </div>
              } @else if (tried() < 3) {
                <p>Walls, fog of war, notes, handouts and the players' view. No players needed.</p>
              }
            </div>
          </li>
          @if (inviteShown()) {
            <li [class.done]="state().invite === 'done'" data-step="invite">
              <ng-container *ngTemplateOutlet="mark; context: { n: 4, state: state().invite }" />
              <div>
                <ng-container
                  *ngTemplateOutlet="
                    title;
                    context: { id: 'invite', text: 'Invite the players', state: state().invite }
                  "
                />
                @if (shows('invite')) {
                  <div class="step-body" id="getting-started-step-invite">
                    <p>
                      The invite link and the invitation code are under <strong>People</strong> in
                      the top bar. Players join with just a name, no account.
                    </p>
                    <div class="actions">
                      <button
                        type="button"
                        class="small people"
                        [attr.aria-expanded]="peopleOpen()"
                        (click)="people.emit()"
                      >
                        Open People
                      </button>
                      @if (!invited()) {
                        <button
                          type="button"
                          class="link not-yet"
                          title="Not yet: hide these steps again"
                          (click)="notYet()"
                        >
                          Not yet
                        </button>
                      }
                    </div>
                  </div>
                }
              </div>
            </li>
            <li
              [class.done]="state().give === 'done'"
              [class.skipped]="state().give === 'skipped'"
              data-step="give"
            >
              <ng-container *ngTemplateOutlet="mark; context: { n: 5, state: state().give }" />
              <div>
                <ng-container
                  *ngTemplateOutlet="
                    title;
                    context: { id: 'give', text: 'Give each PC to its player', state: state().give }
                  "
                />
                @if (!invited()) {
                  <p>When players have joined, give each one a PC.</p>
                } @else if (state().give === 'todo') {
                  <p>
                    Select a PC, then pick its player under <strong>Controlled by</strong>. The
                    notice when a player joins offers this too.
                  </p>
                  <p class="waiting">Still without a PC: {{ names(stillWaiting()) }}.</p>
                  <div class="actions">
                    <button type="button" class="small" (click)="pcsSection.emit()">
                      Open PCs/NPCs
                    </button>
                    <ng-container
                      *ngTemplateOutlet="
                        skipButton;
                        context: {
                          id: 'give',
                          why: 'These players play no PC: mark the step as not needed',
                        }
                      "
                    />
                  </div>
                } @else if (unfolded().has('give')) {
                  <div class="step-body" id="getting-started-step-give">
                    @if (state().give === 'skipped') {
                      <p>Select a PC, then pick its player under <strong>Controlled by</strong>.</p>
                    } @else {
                      <p>
                        Every player who has joined has a PC. To change who controls one, select the
                        PC and pick its player under <strong>Controlled by</strong>.
                      </p>
                    }
                    <div class="actions">
                      <button type="button" class="small" (click)="pcsSection.emit()">
                        Open PCs/NPCs
                      </button>
                    </div>
                    @if (state().give === 'skipped') {
                      <ng-container
                        *ngTemplateOutlet="
                          skippedLine;
                          context: {
                            id: 'give',
                            text:
                              'Skipped for ' +
                              names(skippedWaiting()) +
                              '. It comes back for anyone who joins later.',
                          }
                        "
                      />
                    }
                  </div>
                }
              </div>
            </li>
          } @else {
            <li class="ready" data-step="invite">
              <button
                type="button"
                class="small ready-button"
                [class.primary]="gameReady()"
                (click)="getReady()"
              >
                Ready for players
              </button>
              <p>Shows how to invite your players; nothing is sent yet.</p>
            </li>
          }
        </ol>
        <ng-template #title let-id="id" let-text="text" let-state="state">
          @if (state !== 'todo') {
            <button
              type="button"
              class="step-toggle"
              [attr.aria-label]="text + (state === 'skipped' ? ', skipped' : ', done')"
              [attr.aria-expanded]="unfolded().has(id)"
              [attr.aria-controls]="'getting-started-step-' + id"
              [title]="unfolded().has(id) ? 'Hide what this step says' : 'Show what this step says'"
              (click)="toggle(id)"
            >
              <strong class="title muted">{{ text }}</strong>
              <app-icon
                [name]="unfolded().has(id) ? 'chevron-down' : 'chevron-right'"
                [size]="14"
              />
            </button>
          } @else {
            <strong class="title">{{ text }}</strong>
          }
        </ng-template>
        <ng-template #mark let-n="n" let-state="state">
          <span
            class="step"
            [class.sub]="n === null"
            [class.done]="state === 'done'"
            [class.skipped]="state === 'skipped'"
            [class.open]="n === null && state === 'todo'"
            aria-hidden="true"
          >
            @if (state === 'done') {
              <app-icon name="check" [size]="14" />
            } @else if (state === 'skipped') {
              <app-icon name="minus" [size]="14" />
            } @else if (n !== null) {
              {{ n }}
            }
          </span>
        </ng-template>
        <ng-template #skipButton let-id="id" let-why="why">
          <button type="button" class="link skip" [title]="why" (click)="skip(id)">Skip</button>
        </ng-template>
        <ng-template #skippedLine let-id="id" let-text="text">
          <p class="skipped-line">
            {{ text }}
            <button type="button" class="link undo-skip" (click)="undoSkip(id)">Undo skip</button>
          </p>
        </ng-template>
        <ng-template #toolButton let-tool="tool" let-label="label">
          <button
            type="button"
            class="small"
            [class.primary]="!toolOn(tool)"
            [title]="
              toolOn(tool)
                ? 'Show the ' + label + ' section'
                : 'Turn ' + label + ' on for this campaign (not for your new campaigns) and show it'
            "
            (click)="openTool.emit(tool)"
          >
            {{ toolOn(tool) ? 'Open ' + label : 'Turn on ' + label }}
          </button>
        </ng-template>
        <p class="more">
          Scroll to zoom, drag the background to pan, and Ctrl+Z (Cmd+Z on a Mac) undoes,
          Ctrl+Shift+Z redoes.
          {{ centering() }} More tools (walls, notes, handouts, sheets ...) turn on with the
          <strong>+</strong> below the icons on either side. <strong>Help</strong> at the top right
          explains everything else, and the
          <a href="#/guide" appHelpTab>step-by-step guides</a> take it one topic at a time.
        </p>
        @if (record().allSet) {
          <p class="all-set" role="status">
            All set. This card no longer opens by itself in this campaign.
          </p>
        }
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
    .step.done {
      background: var(--success);
    }
    .step.skipped {
      background: var(--muted);
    }
    /* No number: Try it on my own and its steps, an empty ring until done. */
    .step.open {
      background: none;
      border: 2px solid var(--border-strong);
    }
    .step.sub {
      width: 1.25rem;
      height: 1.25rem;
    }
    .title.muted {
      color: var(--muted);
    }
    .count {
      color: var(--muted);
      font-size: var(--text-sm);
    }
    ul.sub {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      margin-top: var(--space-sm);
    }
    /* In line with the steps' titles, as it stands for steps 4 and 5. */
    li.ready {
      flex-direction: column;
      align-items: flex-start;
      gap: 0;
      padding-left: calc(1.5rem + var(--space-sm));
    }
    .actions button.link,
    .skipped-line button.link {
      font-size: var(--text-sm);
    }
    p.all-set {
      margin: 0;
      color: var(--text);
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
  private readonly memory = inject(GettingStartedMemory);
  /** How to center the map on a PC/NPC or object, with the key set on the settings page (none when it is unset). */
  protected readonly centering = computed(() => {
    const key = this.settings.shortcuts().center;
    const press = key ? `, or select it and press ${keyLabel(key)},` : '';
    return `Double-click a PC/NPC or object in its list${press} to center the map on it.`;
  });
  /** The key of the player view, as " (P)", or nothing when it is unset. */
  protected readonly playerViewKey = computed(() => {
    const key = this.settings.shortcuts().playerView;
    return key ? ` (${keyLabel(key)})` : '';
  });
  /** Whether the map shown has something on it (a picture, walls, drawings ...): the first step is done. */
  readonly mapReady = input(false);
  /** Whether players have joined the campaign. */
  readonly invited = input(false);
  /** Whether the campaign has PCs, on any map. */
  readonly hasPcs = input(false);
  /** Whether the campaign has NPCs, on any map: the NPC step, which not every game needs, is done. */
  readonly hasNpcs = input(false);
  /** The players who have joined and control no PC yet. */
  readonly waitingPlayers = input<readonly WaitingPlayer[]>([]);
  /** Whether the map shown has a wall, door or window. */
  readonly wallsOnMap = input(false);
  /** Whether the map shown has fog of war on. */
  readonly fogOn = input(false);
  /** Whether the campaign has a note on any map, or a handout. */
  readonly hasNotesOrHandouts = input(false);
  /** The tools the campaign has on the board, for Turn on or Open. */
  readonly tools = input<readonly BoardTool[]>([]);
  /**
   * Where the card starts in its corner, in pixels from the top of the board, below the row of notices at the top of
   * the board while that would cover it; null for its own place.
   */
  readonly clearTop = input<number | null>(null);
  /** Whether the top bar's People box is open, for the Open People button's state. */
  readonly peopleOpen = input(false);

  /** Asks for the Map section, its Background group unfolded and focused, where a map's picture is put on. */
  readonly mapSection = output<void>();
  /** Asks for the Map section with its Fog of war switch in view and focused. */
  readonly fogSection = output<void>();
  /** Asks for a tool's section, the tool turned on for the campaign first when it is off. */
  readonly openTool = output<BoardTool>();
  /** Asks for the player view. */
  readonly playerView = output<void>();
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

  /** What is remembered of the campaign: skips, Ready for players, Try it on my own unfolded, the player view tried. */
  protected readonly record = this.memory.record;
  /** The waiting players not skipped: those the last step still asks a PC for. */
  protected readonly stillWaiting = computed(() => {
    const skipped = new Set(this.record().skippedPlayers);
    return this.waitingPlayers().filter((p) => !skipped.has(p.id));
  });
  /** The waiting players skipped (they play no PC), named when the skipped last step is unfolded. */
  protected readonly skippedWaiting = computed(() => {
    const skipped = new Set(this.record().skippedPlayers);
    return this.waitingPlayers().filter((p) => skipped.has(p.id));
  });
  /** How each step stands. */
  protected readonly state = computed<Record<StepId, StepState>>(() => {
    const record = this.record();
    const of = (done: boolean, skipped = false): StepState =>
      done ? 'done' : skipped ? 'skipped' : 'todo';
    const waiting = this.waitingPlayers().length;
    return {
      map: of(this.mapReady(), record.skipped.includes('map')),
      pcs: of(this.hasPcs()),
      npcs: of(this.hasNpcs(), record.skipped.includes('npcs')),
      walls: of(this.wallsOnMap() && this.fogOn()),
      notes: of(this.hasNotesOrHandouts()),
      view: of(record.triedPlayerView),
      invite: of(this.invited()),
      give: of(
        this.invited() && waiting === 0,
        this.invited() && waiting > 0 && this.stillWaiting().length === 0,
      ),
    };
  });
  /** The steps done or skipped: their title folds their text out and in. */
  private readonly settled = computed(
    () =>
      new Set(
        (Object.entries(this.state()) as [StepId, StepState][])
          .filter(([, state]) => state !== 'todo')
          .map(([id]) => id),
      ),
  );
  /** How many of Try it on my own's three steps are done. */
  protected readonly tried = computed(
    () => (['walls', 'notes', 'view'] as const).filter((id) => this.state()[id] === 'done').length,
  );
  /** Whether the first three steps are done or skipped: Ready for players is the button to press next. */
  protected readonly gameReady = computed(() => {
    const state = this.state();
    return state.map !== 'todo' && state.pcs === 'done' && state.npcs !== 'todo';
  });
  /** Whether the steps for inviting the players are shown: Ready for players pressed, or players have joined. */
  protected readonly inviteShown = computed(() => this.record().ready || this.invited());
  /** Whether every step of the game is done or skipped (Try it on my own does not count). */
  private readonly allSetNow = computed(() => {
    const state = this.state();
    return this.gameReady() && state.invite === 'done' && state.give !== 'todo';
  });
  /**
   * The done or skipped steps whose text is shown again: a settled step's title folds it out and in. Kept for the
   * card's life only; a step that is no longer done or skipped leaves it, so that it is folded once settled again.
   */
  protected readonly unfolded = signal<ReadonlySet<StepId>>(new Set());

  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    let before: ReadonlySet<StepId> = new Set();
    effect(() => {
      const settled = this.settled();
      const unfolded = untracked(this.unfolded);
      if ([...unfolded].some((id) => !settled.has(id))) {
        this.unfolded.set(new Set([...unfolded].filter((id) => settled.has(id))));
      }
      // A step done or skipped while its own button has the focus (Open People or Ready for players when a player
      // joins, Skip) loses that button: the focus goes to its title instead, rather than to the page.
      const focused = this.stepOf(document.activeElement);
      const newly = focused && settled.has(focused) && !before.has(focused) ? focused : null;
      before = settled;
      if (newly) {
        this.focusAfterRender(newly, '.step-toggle');
      }
    });
    // A player joining, however they were invited, shows the steps for inviting them, and keeps them shown.
    effect(() => {
      if (this.invited() && !untracked(this.record).ready) {
        this.memory.update({ ready: true });
      }
    });
    effect(() => {
      if (this.allSetNow() && !untracked(this.record).allSet) {
        this.memory.update({ allSet: true });
      }
    });
  }

  /** Whether a step's text and buttons are shown: still to do, or unfolded by its title. */
  protected shows(id: StepId): boolean {
    return this.state()[id] === 'todo' || this.unfolded().has(id);
  }

  /** Whether the campaign has the tool on the board. */
  protected toolOn(tool: BoardTool): boolean {
    return this.tools().includes(tool);
  }

  /** What Walls and fog of war still asks for while only half done; null otherwise. */
  protected readonly wallsStillToDo = computed(() => {
    if (this.wallsOnMap() && !this.fogOn()) {
      return 'Still to do: switch on fog of war.';
    }
    return this.fogOn() && !this.wallsOnMap() ? 'Still to do: draw walls.' : null;
  });

  protected names(players: readonly WaitingPlayer[]): string {
    return players.map((p) => p.name).join(', ');
  }

  /** Shows a settled step's text and button again, or folds them away, and brings the unfolded text into view. */
  protected toggle(id: StepId): void {
    const unfolded = new Set(this.unfolded());
    if (unfolded.delete(id)) {
      this.unfolded.set(unfolded);
      return;
    }
    this.unfolded.set(unfolded.add(id));
    afterNextRender(
      () => this.step(id)?.querySelector('.step-body')?.scrollIntoView?.({ block: 'nearest' }),
      { injector: this.injector },
    );
  }

  protected toggleExplore(): void {
    this.memory.update({ exploreOpen: !this.record().exploreOpen });
  }

  /** Marks a step as not needed in this game; the last step's skip covers the players waiting now, not later ones. */
  protected skip(id: 'map' | 'npcs' | 'give'): void {
    const record = this.record();
    if (id === 'give') {
      const waiting = this.stillWaiting().map((p) => p.id);
      this.memory.update({ skippedPlayers: [...new Set([...record.skippedPlayers, ...waiting])] });
    } else if (!record.skipped.includes(id)) {
      this.memory.update({ skipped: [...record.skipped, id] });
    }
  }

  /** Takes a skip back: the step is to do again, its Skip in focus so that the change is easy to reverse. */
  protected undoSkip(id: 'map' | 'npcs' | 'give'): void {
    const record = this.record();
    if (id === 'give') {
      const waiting = new Set(this.waitingPlayers().map((p) => p.id));
      this.memory.update({ skippedPlayers: record.skippedPlayers.filter((p) => !waiting.has(p)) });
    } else {
      this.memory.update({ skipped: record.skipped.filter((s) => s !== id) });
    }
    this.focusAfterRender(id, '.skip');
  }

  /** Ready for players: the steps for inviting them take its place, the focus on Open People. */
  protected getReady(): void {
    this.memory.update({ ready: true });
    this.focusAfterRender('invite', '.people');
  }

  /** Not yet: while nobody has joined, Ready for players comes back in place of the steps for inviting them. */
  protected notYet(): void {
    this.memory.update({ ready: false });
    this.focusAfterRender('invite', '.ready-button');
  }

  private focusAfterRender(id: StepId, selector: string): void {
    afterNextRender(() => this.step(id)?.querySelector<HTMLElement>(selector)?.focus(), {
      injector: this.injector,
    });
  }

  private step(id: StepId): HTMLElement | null {
    return this.host.nativeElement.querySelector<HTMLElement>(`[data-step="${id}"]`);
  }

  /** The step an element is in, if it is in one of this card's steps (Ready for players stands for inviting). */
  private stepOf(element: Element | null): StepId | null {
    const step = element?.closest<HTMLElement>('[data-step]');
    const id = step && this.host.nativeElement.contains(step) ? step.dataset['step'] : null;
    return id && id !== 'explore' ? (id as StepId) : null;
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
    this.backToCorner();
    this.mapSection.emit();
  }

  /** Sends the GM to the Map section's Fog of war switch, the card back in its corner as for the map. */
  protected openFog(): void {
    this.backToCorner();
    this.fogSection.emit();
  }

  private backToCorner(): void {
    this.moved.set(false);
    this.x.set(0);
    this.y.set(0);
  }
}
