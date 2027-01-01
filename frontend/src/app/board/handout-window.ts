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
  viewChild,
} from '@angular/core';
import type { HandoutTexts } from '../core/commands/handout-commands';
import type { UnsavedWhy } from '../core/board.store';
import { DiscordChannel } from '../core/discord-channel.service';
import { MarkdownPipe } from '../core/markdown.pipe';
import { Handout, ImageInfo, ImageUrlBuilder, Participant } from '../core/models';
import { FloatingWindow } from '../ui/floating-window';
import { Icon } from '../ui/icon';
import { unnamedHandout } from '../core/sent-texts';
import { seedTexts, Settled, UnsavedText } from '../ui/unsaved-text';
import { checkedOf, valueOf } from '../ui/dom-events';
import { ImageSelector } from './image-selector';
import { LimitsService } from '../core/limits';

/** What the GM's editor changes of a handout: the handout's update command without its id. */
export interface HandoutEdit {
  title: string;
  playerText: string;
  gmText: string;
  imageId: string | null;
  revealed: boolean;
  toAll: boolean;
  players: string[];
  /** For a recap: whether its text is posted in Discord when first shown to every player; left out for others. */
  discordPost?: boolean;
}

/** How long a window opened again for the players stands out, in milliseconds. */
const FLASH_MS = 900;

/**
 * A draggable floating window for one handout. The GM gets the editor: the title the players see, the picture, the
 * text for the players with a preview, the GM's own text, whether it is revealed and to whom, Open for players and the
 * trash can. Players get the reader: the title, the picture as large as fits (a click shows it whole over the page,
 * Esc or a click closes it) and the text. Neither takes the focus when it opens, unless the GM just made the handout.
 */
@Component({
  selector: 'app-handout-window',
  imports: [FloatingWindow, MarkdownPipe, Icon, ImageSelector, UnsavedText],
  host: { '(document:keydown.escape)': 'closeZoom()' },
  template: `
    <app-floating-window
      class="text-window"
      [class.flash-a]="flashing() && flash() % 2 === 1"
      [class.flash-b]="flashing() && flash() % 2 === 0"
      [style.width.px]="width()"
      [name]="name()"
      closeLabel="Close handout"
      [startX]="startX()"
      [startY]="startY()"
      [zIndex]="zIndex()"
      (pointerdown)="focused.emit()"
      (closed)="closed.emit()"
    >
      @if (isGm()) {
        <div class="content">
          <label class="field">
            <span>Title (players see it)</span>
            <input
              #titleInput
              type="text"
              [attr.maxlength]="limits().titleLength"
              [placeholder]="unnamed()"
              [value]="title()"
              (input)="
                title.set(value($event));
                typed.emit({ title: title().trim() ? title() : unnamed() })
              "
            />
          </label>
          <app-image-selector
            imageType="HANDOUT"
            title="Picture"
            [loadImages]="loadImages()"
            [imageUrl]="imageUrl()"
            [currentImageId]="handout().imageId"
            [resetKey]="handout().id"
            [clearable]="!!handout().imageId"
            (fileChosen)="fileChosen.emit($event)"
            (imageChosen)="pictureChosen($event)"
            (cleared)="changed.emit({ imageId: null })"
          />
          <label class="field">
            <span>Text for players</span>
            <textarea
              [attr.maxlength]="limits().noteTextLength"
              rows="5"
              [title]="formatting"
              [value]="playerText()"
              (input)="playerText.set(value($event)); typed.emit({ playerText: playerText() })"
            ></textarea>
          </label>
          <label class="field">
            <span>Only for you (GM)</span>
            <textarea
              [attr.maxlength]="limits().noteTextLength"
              rows="3"
              [title]="formatting"
              [value]="gmText()"
              (input)="gmText.set(value($event)); typed.emit({ gmText: gmText() })"
            ></textarea>
          </label>
          @if (playerText().trim() || handout().imageId) {
            <div class="preview">
              <span class="caps-label preview-label">Player preview</span>
              @if (handout().imageId; as imageId) {
                <img class="preview-picture" [src]="imageUrl()(imageId, 320)" [alt]="name()" />
              }
              @if (playerText().trim()) {
                <div class="md" [innerHTML]="playerText() | markdown"></div>
              }
            </div>
          }
          <fieldset class="audience" [title]="showTitle()">
            <legend class="caps-label">Players</legend>
            <label class="check">
              <input
                type="checkbox"
                [checked]="handout().revealed"
                [disabled]="!!unsaved() && !handout().revealed"
                (change)="audienceChanged({ revealed: checked($event) }, checked($event))"
              />
              <span>Revealed to players</span>
            </label>
            @if (handout().revealed) {
              <p class="hint">
                Players see changes when you leave the field, or after 10 seconds without typing.
              </p>
            }
            <label class="check">
              <input
                type="checkbox"
                [checked]="handout().toAll"
                [disabled]="!!unsaved() && !handout().toAll"
                (change)="audienceChanged({ toAll: checked($event) }, checked($event))"
              />
              <span>All players (also those who join later)</span>
            </label>
            @if (handout().recapOf && discordConnected()) {
              <label class="check" [title]="discordTickTitle()">
                <input
                  type="checkbox"
                  [checked]="!!handout().discordPost"
                  [disabled]="!!handout().shownAt"
                  (change)="changed.emit({ discordPost: checked($event) })"
                />
                <span>Post in Discord when revealed</span>
              </label>
            }
            @if (!handout().toAll) {
              <div class="chosen" role="group" aria-label="The players it is for">
                @for (player of players(); track player.id) {
                  <label class="check">
                    <input
                      type="checkbox"
                      [checked]="chosen().has(player.id)"
                      [disabled]="!!unsaved() && !chosen().has(player.id)"
                      (change)="choose(player.id, checked($event))"
                    />
                    <span>{{ player.displayName }}</span>
                  </label>
                } @empty {
                  <p class="hint">No players have joined yet.</p>
                }
              </div>
            }
          </fieldset>
          <div class="actions">
            <button
              type="button"
              class="open-for-players"
              title="Opens it on the players' screens now; reveals it first if hidden"
              [disabled]="!handout().toAll && chosen().size === 0"
              (click)="openForPlayers.emit()"
            >
              <app-icon name="open-for-players" [size]="16" /> Open for players
            </button>
            <button
              type="button"
              class="trash"
              aria-label="Delete handout"
              title="Delete handout"
              (click)="deleteRequested.emit()"
            >
              <app-icon name="trash" [size]="16" />
            </button>
          </div>
          @if (unsaved()) {
            <app-unsaved-text
              [maySave]="maySave()"
              [why]="why()"
              [thing]="handout()"
              [typed]="unsaved()"
              (settled)="settled.emit($event)"
            />
          }
        </div>
      } @else {
        <div class="content reader">
          @if (handout().imageId; as imageId) {
            <button
              type="button"
              class="picture"
              title="Show the picture whole"
              aria-label="Show the picture whole"
              (click)="zoomed.set(true)"
            >
              <img [src]="imageUrl()(imageId)" [alt]="name()" />
            </button>
          }
          @if (handout().playerText.trim()) {
            <div class="md" [innerHTML]="handout().playerText | markdown"></div>
          }
        </div>
      }
    </app-floating-window>
    @if (zoomed() && handout().imageId; as imageId) {
      <button
        type="button"
        class="zoom"
        [attr.aria-label]="'Close the picture of ' + name()"
        title="Click or press Esc to close"
        (click)="zoomed.set(false)"
      >
        <img [src]="imageUrl()(imageId)" [alt]="name()" />
      </button>
    }
  `,
  styles: `
    .window {
      width: 340px;
      max-height: 80vh;
    }
    .content {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      padding: var(--space-sm);
      overflow-y: auto;
    }
    .field input,
    .field textarea {
      width: 100%;
    }
    .audience {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      margin: 0;
      padding: var(--space-sm);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
    }
    .check {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      font-size: var(--text-sm);
    }
    .chosen {
      display: flex;
      flex-direction: column;
      gap: var(--space-2xs);
      padding-left: var(--space-lg);
    }
    .hint {
      margin: 0;
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .preview {
      border: 1px dashed var(--border-strong);
      border-radius: var(--radius-sm);
      padding: var(--space-sm);
    }
    .preview-label {
      display: block;
      margin-bottom: var(--space-xs);
    }
    .preview-picture {
      display: block;
      max-width: 100%;
      max-height: 160px;
      margin: 0 auto var(--space-sm);
      object-fit: contain;
    }
    .actions {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .open-for-players {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs);
    }
    .picture {
      display: block;
      padding: 0;
      border: none;
      background: none;
      cursor: zoom-in;
    }
    .picture img {
      display: block;
      max-width: 100%;
      max-height: 60vh;
      margin: 0 auto;
      object-fit: contain;
    }
    .md :first-child {
      margin-top: 0;
    }
    .md :last-child {
      margin-bottom: 0;
    }
    .md img {
      max-width: 100%;
    }
    /*
     * Opened again for the players: the window stands out for a moment (FLASH_MS). Each opening takes the other of two
     * animations drawn alike, as a new animation starts over where the same one would run on.
     */
    .flash-a {
      animation: handout-flash-a 900ms ease-out;
    }
    .flash-b {
      animation: handout-flash-b 900ms ease-out;
    }
    @keyframes handout-flash-a {
      0%,
      40% {
        box-shadow: 0 0 0 4px var(--accent);
      }
      100% {
        box-shadow: none;
      }
    }
    @keyframes handout-flash-b {
      0%,
      40% {
        box-shadow: 0 0 0 4px var(--accent);
      }
      100% {
        box-shadow: none;
      }
    }
    .zoom {
      position: fixed;
      inset: 0;
      z-index: 200;
      width: 100%;
      border: none;
      border-radius: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: var(--space-lg);
      background: rgb(0 0 0 / 0.8);
      cursor: zoom-out;
    }
    .zoom img {
      max-width: 100%;
      max-height: 100%;
      object-fit: contain;
    }
  `,
})
export class HandoutWindow {
  protected readonly limits = inject(LimitsService).limits;
  /** How the text may be formatted (Markdown), told as the fields' tooltip rather than in their labels. */
  protected readonly formatting =
    'Formatting: **bold**, *italic*, # heading, - list item, [link](https://...)';

  private readonly discord = inject(DiscordChannel);
  /** GM: whether the campaign's Discord channel takes messages, so a recap may be posted there. */
  protected readonly discordConnected = computed(() => {
    const settings = this.discord.settings();
    return !!settings?.available && settings.connected && !settings.stoppedAt;
  });

  /** The recap's Discord tick's tooltip: what it does, or why it is off once the players have seen the recap. */
  protected readonly discordTickTitle = computed(() =>
    this.handout().shownAt
      ? 'The players have seen it already: it is posted only the first time'
      : "Posts the recap and its text in the campaign's Discord channel when you first reveal it to all players",
  );

  readonly handout = input.required<Handout>();
  /** Whether the viewer sees as the GM: edits the handout rather than reads it. */
  readonly isGm = input.required<boolean>();
  /** GM: the campaign's players, to choose whom the handout is for. */
  readonly players = input<readonly Participant[]>([]);
  readonly loadImages = input<() => Promise<readonly ImageInfo[]>>(() => Promise.resolve([]));
  readonly imageUrl = input<ImageUrlBuilder>(() => '');
  readonly startX = input(140);
  readonly startY = input(120);
  /** How wide the window is; the reader of a handout with a picture is wider. */
  readonly width = input<number | null>(null);
  /** Put the cursor in the title when the window opens: for a handout just made. */
  readonly focusTitle = input(false);
  /** Stacking order among the open windows; the most recently used one is in front. */
  readonly zIndex = input(50);
  /** Counts the times the handout was opened again while its window was open: each makes it stand out. */
  readonly flash = input(0);

  /** What was typed in it and could not be saved, and whether it can be now. */
  readonly unsaved = input<HandoutTexts | null>(null);
  /** What was typed in it that is not saved yet. */
  readonly held = input<HandoutTexts | null>(null);
  readonly maySave = input(false);
  /** Why it is not saved. */
  readonly why = input<UnsavedWhy>('away');
  /** The GM saves or discards what was not saved. */
  readonly settled = output<Settled>();

  /** The GM types: what the field typed in says now. */
  readonly typed = output<HandoutTexts>();
  /** What the GM changed other than by typing. */
  readonly changed = output<Partial<HandoutEdit>>();
  /** GM: a file was chosen for the picture, to upload. */
  readonly fileChosen = output<File>();
  readonly openForPlayers = output<void>();
  /** GM: the trash can was pressed; the handout goes at once, and the notice's Undo brings it back. */
  readonly deleteRequested = output<void>();
  readonly closed = output<void>();
  /** The window was pressed somewhere, so it should come to the front. */
  readonly focused = output<void>();

  /** Why it cannot be shown to (more) players now: they would get another text than the window has. */
  protected readonly showTitle = computed(() =>
    this.unsaved() ? 'Save or discard what you typed first' : '',
  );

  // The texts being typed, seeded only when another handout is shown, so the GM's typing is not undone by echoes.
  protected readonly title = signal('');
  protected readonly playerText = signal('');
  protected readonly gmText = signal('');

  /** Player: the picture shown whole over the page. */
  protected readonly zoomed = signal(false);
  protected readonly flashing = signal(false);

  /** What it is called while the GM gives it no title. */
  protected readonly unnamed = computed(() => {
    const mine = this.unsaved()?.title;
    return mine && unnamedHandout(mine) === mine ? mine : unnamedHandout(this.handout().title);
  });
  protected readonly name = computed(() => this.handout().title.trim() || 'Handout');
  protected readonly chosen = computed(() => new Set(this.handout().players ?? []));

  private readonly titleInput = viewChild<ElementRef<HTMLInputElement>>('titleInput');

  protected readonly value = valueOf;
  protected readonly checked = checkedOf;

  constructor() {
    effect(() => {
      const input = this.titleInput()?.nativeElement;
      if (input && this.focusTitle()) {
        setTimeout(() => input.select());
      }
    });
    seedTexts(
      this.handout,
      this.unsaved,
      this.held,
      {
        title: this.title,
        playerText: this.playerText,
        gmText: this.gmText,
      },
      (handout) => unnamedHandout(handout.title),
    );
    let flashTimer: ReturnType<typeof setTimeout> | undefined;
    effect((onCleanup) => {
      if (this.flash() === 0) {
        return;
      }
      untracked(() => {
        this.flashing.set(true);
        clearTimeout(flashTimer);
        flashTimer = setTimeout(() => this.flashing.set(false), FLASH_MS);
      });
      onCleanup(() => clearTimeout(flashTimer));
    });
  }

  protected closeZoom(): void {
    this.zoomed.set(false);
  }

  protected pictureChosen(image: ImageInfo): void {
    this.changed.emit({ imageId: image.id });
  }

  /** Shown to more players as the window has it, should another text be on the board. */
  protected audienceChanged(change: Partial<HandoutEdit>, more: boolean): void {
    const title = this.title().trim() ? this.title() : this.unnamed();
    const shown = { title, playerText: this.playerText(), gmText: this.gmText() };
    this.changed.emit({ ...change, ...(more ? shown : {}) });
  }

  /** A player ticked or unticked in the list of whom the handout is for. */
  protected choose(participantId: string, on: boolean): void {
    const chosen = new Set(this.chosen());
    if (on) {
      chosen.add(participantId);
    } else {
      chosen.delete(participantId);
    }
    this.audienceChanged({ players: [...chosen] }, on);
  }
}
