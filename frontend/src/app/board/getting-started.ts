import { FileButton } from '../ui/file-button';
import {
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
  OutputEmitterRef,
  signal,
  viewChild,
} from '@angular/core';
import { MapState } from '../core/models';
import { keyLabel, SettingsService } from '../core/settings.service';
import { readString, write } from '../core/storage';
import { CopyButton } from '../ui/copy-button';
import { Icon } from '../ui/icon';
import { VIEWPORT_MARGIN } from '../ui/viewport';
import { inviteLink } from './invite-link';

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
 * A card in the corner of the board for the GM, each time the campaign is opened: the three steps to a game (a map
 * picture, the players invited, their PCs), each with a button that does it or opens the panel where it is done,
 * ticked once done. It is moved by
 * its title bar, the X closes it until the board is opened again, and "Got it" puts it away for good in this browser.
 *
 * The host covers the board, or once the card is dragged the whole browser window, side panels and all (without taking
 * their clicks), and lays the card out where it was dragged: the space above and to the left of the card gives way
 * first, so the card stays in the window when that gets smaller.
 */
@Component({
  selector: 'app-getting-started',
  imports: [FileButton, CopyButton, Icon],
  host: { '[class.moved]': 'moved()', '[style.inset.px]': 'moved() ? margin : null' },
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
          <li [class.done]="mapReady()">
            <span class="step" aria-hidden="true">
              @if (mapReady()) {
                <app-icon name="check" [size]="14" />
              } @else {
                1
              }
            </span>
            <div>
              <strong>Put a map on the board</strong>
              <p>
                @if (mapReady()) {
                  This map is under way; add another with + beside the map tabs.
                } @else {
                  Add a new map with + beside the map tabs, or put a picture on this map from an
                  upload, the library or the background generator.
                }
              </p>
              @if (!mapReady()) {
                <div class="actions">
                  <button
                    type="button"
                    class="small primary"
                    appFileButton
                    accept="image/png,image/jpeg,image/gif,image/webp"
                    fileInputName="mapPicture"
                    (picked)="onFile($event, pictureChosen)"
                  >
                    Upload a picture...
                  </button>
                  <button
                    type="button"
                    class="small"
                    appFileButton
                    accept=".dd2vtt,.df2vtt,.uvtt,.zip,application/zip"
                    fileInputName="vttFile"
                    title="A map in the Universal VTT format: .dd2vtt, .df2vtt, .uvtt, or a zip with one"
                    (picked)="onFile($event, vttChosen)"
                  >
                    Import DD2VTT as a new map...
                  </button>
                  <button type="button" class="small" (click)="mapPanel.emit()">
                    Library or generate...
                  </button>
                </div>
              }
            </div>
          </li>
          <li [class.done]="invited()">
            <span class="step" aria-hidden="true">
              @if (invited()) {
                <app-icon name="check" [size]="14" />
              } @else {
                2
              }
            </span>
            <div>
              <strong>Invite the players</strong>
              <p>
                @if (invited()) {
                  Players have joined; send the link to anyone still missing.
                } @else {
                  Send them the link: they join with just a name, no account.
                }
              </p>
              @if (joinCode(); as code) {
                <div class="actions">
                  <app-copy-button
                    [text]="inviteLink(code)"
                    label="Copy invite link"
                    fieldLabel="Invite link"
                  />
                </div>
              }
            </div>
          </li>
          <li [class.done]="hasPcs()">
            <span class="step" aria-hidden="true">
              @if (hasPcs()) {
                <app-icon name="check" [size]="14" />
              } @else {
                3
              }
            </span>
            <div>
              <strong>Add their PCs</strong>
              <p>Give each PC to its player under Controlled by, so they can move it.</p>
              <div class="actions">
                <button type="button" class="small" (click)="addPc.emit()">+ PC</button>
              </div>
            </div>
          </li>
        </ol>
        <p class="more">
          Scroll to zoom, drag the background to pan, and Ctrl+Z (Cmd+Z on a Mac) undoes.
          {{ centering() }} More tools (walls, notes, handouts, sheets ...) turn on with the
          <strong>+</strong> below the icons on either side. <strong>Help</strong> at the top right
          explains everything else, and the
          <a href="#/guide" target="_blank" rel="noopener">step-by-step guides</a> take it one topic
          at a time.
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
    li.done .step {
      background: var(--success);
    }
    li.done strong {
      color: var(--muted);
    }
    p {
      margin: var(--space-2xs) 0 0;
      color: var(--muted);
      font-size: var(--text-sm);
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
  /** The campaign's join code, for the invite link; null hides the copy button. */
  readonly joinCode = input<string | null>(null);
  /** Whether the map shown has something on it (a picture, walls, drawings ...): the first step is done. */
  readonly mapReady = input(false);
  /** Whether players have joined the campaign. */
  readonly invited = input(false);
  /** Whether the campaign has PCs, on any map. */
  readonly hasPcs = input(false);

  /** A picture file chosen for the map. */
  readonly pictureChosen = output<File>();
  /** A Universal VTT file (or a zip with one) chosen to import as the map. */
  readonly vttChosen = output<File>();
  /** Asks for the Map panel, with the library and the background generator. */
  readonly mapPanel = output<void>();
  /** Asks for the new PC form. */
  readonly addPc = output<void>();
  /** The X: the card goes away for now. */
  readonly closed = output<void>();
  /** Got it: the card goes away for good. */
  readonly dismissed = output<void>();

  protected readonly inviteLink = inviteLink;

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

  protected onFile(files: File[], chosen: OutputEmitterRef<File>): void {
    const [file] = files;
    if (file) {
      chosen.emit(file);
    }
  }
}
