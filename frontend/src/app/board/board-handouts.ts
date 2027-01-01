import {
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BoardStore } from '../core/board.store';
import { CampaignImages } from '../core/commands/campaign-images';
import { HandoutCommands } from '../core/commands/handout-commands';
import { HandoutReads } from '../core/handout-reads';
import { Handout, ImageInfo, ImageUrlBuilder, Participant } from '../core/models';
import { PictureSize, PictureSizes } from '../core/picture-sizes';
import { uploadFailure } from '../core/upload-failure';
import { PictureUploads } from '../uploads/picture-uploads.service';
import { HandoutEdit, HandoutWindow } from './handout-window';
import { NoticeService } from '../ui/notices';
import { DiscordChannel } from '../core/discord-channel.service';
import { RecapRequest } from './past-sessions-dialog';

/** How far the open panels lie over the board from its left and right edges, in pixels. */
export interface CoveredSides {
  left: number;
  right: number;
}

/** Where a handout window opens, and how wide it is (null: as wide as its styles make it). */
export interface WindowPlace {
  x: number;
  y: number;
  width: number | null;
}

/** How wide a player's window for a handout without a picture is, and the least for one with. */
const READER_WIDTH = 380;
const MIN_READER_WIDTH = 320;
/** What the window adds round its picture: the padding and the border. */
const PICTURE_FRAME = 20;
/** At most this share of the board in sight is a picture's width, and of the browser window its height (60vh). */
const PICTURE_WIDTH_SHARE = 0.7;
const PICTURE_HEIGHT_SHARE = 0.6;
/** Each window opened while others are opens this much lower and to the right, so none hides another. */
const STAGGER = 28;
/** A handout opened while the pointer is held opens when it is let go of, or at the latest after this, in milliseconds. */
const LONGEST_WAIT_MS = 5_000;

/**
 * Where a player's window for a handout opens: in the middle of the board in sight (between the panels), near the
 * top, as wide as its picture is when that fits ({@code picture}, null for none or not known), the {@code index}th of
 * the open windows staggered.
 */
export function readerPlace(
  covered: CoveredSides,
  viewport: { width: number; height: number },
  picture: PictureSize | null,
  index: number,
): WindowPlace {
  const visible = Math.max(MIN_READER_WIDTH, viewport.width - covered.left - covered.right);
  let width = READER_WIDTH;
  if (picture && picture.width > 0 && picture.height > 0) {
    const fits = Math.min(
      picture.width,
      visible * PICTURE_WIDTH_SHARE - PICTURE_FRAME,
      (viewport.height * PICTURE_HEIGHT_SHARE * picture.width) / picture.height,
    );
    width = Math.max(MIN_READER_WIDTH, Math.round(fits + PICTURE_FRAME));
  }
  const stagger = index * STAGGER;
  return {
    x: Math.round(covered.left + (visible - width) / 2) + stagger,
    y: Math.round(viewport.height * 0.1) + stagger,
    width,
  };
}

/**
 * The open handout windows (the GM's editors, a player's readers), the last one used on top, and what the GM does to
 * handouts from the Handouts list: make one, reveal or hide it, open it for the players, delete it (at once; the page
 * is told, to offer Undo). For a player, a handout the GM opens for them pops up, in the middle of the board in sight,
 * once the pointer is let go of (not in the middle of a drag); one already open comes to the front and flashes. What a
 * player has open counts as read.
 */
@Component({
  selector: 'app-board-handouts',
  imports: [HandoutWindow],
  host: {
    '(window:pointerdown)': 'pointerDown($event)',
    '(window:pointerup)': 'pointerUp($event)',
    '(window:pointercancel)': 'pointerUp($event)',
    '(window:blur)': 'pointersGone()',
  },
  template: `
    @for (handout of openHandouts(); track handout.id) {
      <app-handout-window
        [handout]="handout"
        [isGm]="isGm()"
        [players]="players()"
        [loadImages]="loadImages"
        [imageUrl]="imageUrl"
        [startX]="placeOf(handout.id).x"
        [startY]="placeOf(handout.id).y"
        [width]="placeOf(handout.id).width"
        [focusTitle]="handout.id === addedId()"
        [zIndex]="zIndex(handout.id)"
        [flash]="flashes()[handout.id] ?? 0"
        [unsaved]="commands.unsavedOf(handout.id)"
        [held]="commands.heldOf(handout.id)"
        [why]="commands.unsavedWhy(handout.id)"
        [maySave]="store.maySaveTexts()"
        (settled)="commands.settleUnsaved(handout.id, $event)"
        (focused)="bringToFront(handout.id)"
        (typed)="commands.type(handout.id, $event)"
        (changed)="save(handout.id, $event)"
        (focusout)="commands.leave(handout.id)"
        (fileChosen)="upload(handout.id, $event)"
        (openForPlayers)="openForPlayers(handout.id)"
        (deleteRequested)="delete(handout.id)"
        (closed)="close(handout.id)"
      />
    }
  `,
})
export class BoardHandouts {
  protected readonly commands = inject(HandoutCommands);
  protected readonly store = inject(BoardStore);
  private readonly images = inject(CampaignImages);
  private readonly pictures = inject(PictureUploads);
  private readonly reads = inject(HandoutReads);
  private readonly sizes = inject(PictureSizes);
  private readonly discord = inject(DiscordChannel);

  /** The campaign's handouts the viewer has: every one for the GM, those revealed to them for a player. */
  readonly handouts = input.required<readonly Handout[]>();
  /** Whether the viewer sees as the GM: edits handouts rather than reads them. */
  readonly isGm = input(false);
  /** The campaign's participants: the GM chooses among its players, and is told how many were here for an opening. */
  readonly participants = input<readonly Participant[]>([]);
  /** How far the panels lie over the board, to open a player's window in the middle of what is in sight. */
  readonly covered = input<CoveredSides>({ left: 0, right: 0 });

  /**
   * A handout was deleted, kept by the server under {@code undoId} for the page to offer to put back, and {@code again}
   * to delete it again under a new undo id.
   */
  readonly deleted = output<{ undoId: string; label: string; again: (undoId: string) => void }>();

  /** GM: how many players saw a handout opened ("Letter opened for 3 players"), told in passing. */
  private readonly notices = inject(NoticeService);

  protected readonly players = computed(() =>
    this.participants().filter((p) => p.role === 'PLAYER'),
  );
  protected readonly loadImages = (): Promise<readonly ImageInfo[]> =>
    this.images.listHandoutImages();
  protected readonly imageUrl: ImageUrlBuilder = (imageId, size) =>
    this.store.imageUrl(imageId, size);

  /** Ids of the handouts whose windows are open, oldest first. */
  private readonly openIds = signal<readonly string[]>([]);
  /** The open handouts from back to front: the last one used is drawn on top. */
  private readonly stack = signal<readonly string[]>([]);
  private readonly places = signal<Readonly<Record<string, WindowPlace>>>({});
  /** How many times each open handout was opened again for the player, to flash its window each time. */
  protected readonly flashes = signal<Readonly<Record<string, number>>>({});
  /** The handout the GM made last, whose window opens with its title selected. */
  protected readonly addedId = signal<string | null>(null);

  /** The pointers held down on the page: a handout opened meanwhile waits until they are let go of. */
  private readonly pointers = new Set<number>();
  /** Handouts opened for the player while the pointer was held, to pop up when it is let go of. */
  private waiting: Handout[] = [];
  private waitTimer: ReturnType<typeof setTimeout> | undefined;
  /** Handouts whose reader is being placed (its picture measured), so a second opening does not open it twice. */
  private readonly placing = new Set<string>();

  protected readonly openHandouts = computed<Handout[]>(() => {
    if (this.isGm() && !this.store.boardOfGm()) {
      return [];
    }
    const handouts = this.handouts();
    return this.openIds()
      .map((id) => handouts.find((h) => h.id === id))
      .filter((h): h is Handout => !!h);
  });

  constructor() {
    this.store.openedHandouts.pipe(takeUntilDestroyed()).subscribe((handout) => {
      if (!this.store.isGm()) {
        this.opened(handout);
      }
    });
    inject(DestroyRef).onDestroy(() => clearTimeout(this.waitTimer));

    // An editor is no reader: the GM's switch to the Player view and back closes every window.
    effect(() => {
      this.isGm();
      untracked(() => this.closeAll());
    });
    // A handout deleted, or hidden from this player, takes its window with it (and would not come back by itself).
    effect(() => {
      const have = new Set(this.handouts().map((h) => h.id));
      untracked(() =>
        this.openIds()
          .filter((id) => !have.has(id))
          .forEach((id) => this.close(id)),
      );
    });
    // What a player has open is read, also when it is opened for them again while it is.
    effect(() => {
      if (!this.isGm()) {
        this.openHandouts().forEach((h) => this.reads.read(h));
      }
    });
  }

  /**
   * Opens (or brings to the front) a handout's window: the GM's editor, or a player's reader. The GM's opens by id, so a
   * handout just made, not yet among the {@link handouts} given, gets its window as soon as it is.
   */
  open(id: string): void {
    if (this.openIds().includes(id)) {
      this.bringToFront(id);
    } else if (this.isGm()) {
      const index = this.openIds().length;
      const stagger = index * STAGGER;
      this.show(id, { x: this.covered().left + 40 + stagger, y: 100 + stagger, width: null });
    } else {
      const handout = this.handouts().find((h) => h.id === id);
      if (handout) {
        void this.showReader(handout);
      }
    }
  }

  isOpen(id: string): boolean {
    return this.openIds().includes(id);
  }

  /** GM: makes a new handout, hidden from the players, and opens its editor with the title selected. */
  add(): void {
    const id = crypto.randomUUID();
    this.commands.add({ id, title: this.newTitle() });
    this.addedId.set(id);
    this.open(id);
  }

  /**
   * GM: makes a recap of a past session, a handout hidden from the players, and opens its editor with the title
   * selected. Its text is posted in Discord when first shown to every player if the campaign's channel takes messages
   * and posts handouts (the GM may untick that in its window).
   */
  addRecap(recap: RecapRequest): void {
    const id = crypto.randomUUID();
    const discord = this.discord.settings();
    const discordPost =
      !!discord?.available && discord.connected && !discord.stoppedAt && discord.options.handouts;
    this.commands.add({ id, title: recap.title, recapOf: recap.recapOf, discordPost });
    this.addedId.set(id);
    this.open(id);
  }

  /** GM: reveals a handout to its players (in their Handouts, not opened on their screens) or hides it again. */
  setRevealed(id: string, revealed: boolean): void {
    if (!revealed || this.commands.allSaved(id)) {
      this.save(id, { revealed });
    }
  }

  /** GM: opens a handout on its players' screens, revealing it first if hidden, and tells how many were here. */
  openForPlayers(id: string): void {
    const handout = this.handouts().find((h) => h.id === id);
    if (!handout) {
      return;
    }
    if (!this.commands.open(id)) {
      return;
    }
    const name = handout.title.trim() || 'Handout';
    const here = this.players().filter(
      (p) => (handout.toAll || handout.players?.includes(p.id)) && p.presence !== 'DISCONNECTED',
    ).length;
    this.notices.info(
      here === 0
        ? `${name} revealed: none of its players is here now, they find it in their Handouts`
        : `${name} opened for ${here} ${here === 1 ? 'player' : 'players'}`,
    );
  }

  /**
   * GM: deletes the handout at once, with what is still waiting to be sent of it, and closes its window. The server
   * keeps it under a new undo id, which the page is told of to offer to put it back.
   */
  delete(id: string): void {
    const handout = this.handouts().find((h) => h.id === id);
    if (!handout) {
      return;
    }
    const undoId = crypto.randomUUID();
    this.close(id);
    this.commands.remove(id, undoId);
    this.deleted.emit({
      undoId,
      label: handout.title.trim() || 'Handout',
      again: (again) => this.commands.remove(id, again),
    });
  }

  protected save(id: string, edit: Partial<HandoutEdit>): void {
    if ('imageId' in edit) {
      this.pictures.choose(`handout ${id}`); // counts over one still being uploaded
    }
    this.commands.update({ handoutId: id, ...edit });
  }

  protected async upload(id: string, file: File): Promise<void> {
    try {
      const imageId = await this.pictures.uploadFor(
        this.pictures.choose(`handout ${id}`),
        file,
        'HANDOUT',
        (original, small) => {
          // As the board has it now: the notice outlives this page, and with it the handouts it was given.
          const handouts = this.store.board()?.handouts;
          const still = handouts?.find((h) => h.id === id)?.imageId === small;
          if (still) {
            // Not by save: that is a choice, which one made since the button was pressed would give way to.
            this.commands.update({ handoutId: id, imageId: original });
          }
          return still;
        },
      );
      if (imageId) {
        this.save(id, { imageId });
      }
    } catch (e) {
      this.store.showError(uploadFailure('handout picture', e));
    }
  }

  protected close(id: string): void {
    this.commands.flush(id);
    this.openIds.update((ids) => ids.filter((x) => x !== id));
    this.stack.update((ids) => ids.filter((x) => x !== id));
  }

  protected bringToFront(id: string): void {
    if (this.stack().at(-1) !== id) {
      this.stack.update((ids) => [...ids.filter((x) => x !== id), id]);
    }
  }

  /** Handout windows sit above the note windows and below dialogs (z-index 100). */
  protected zIndex(id: string): number {
    return 60 + Math.max(0, this.stack().indexOf(id));
  }

  protected placeOf(id: string): WindowPlace {
    return this.places()[id] ?? { x: 140, y: 120, width: null };
  }

  protected pointerDown(event: PointerEvent): void {
    this.pointers.add(event.pointerId);
  }

  protected pointerUp(event: PointerEvent): void {
    this.pointers.delete(event.pointerId);
    if (this.pointers.size === 0) {
      this.popUpWaiting();
    }
  }

  /** The browser window lost the focus: whatever was held is let go of without telling the page. */
  protected pointersGone(): void {
    this.pointers.clear();
    this.popUpWaiting();
  }

  /** Player: the GM opened a handout for them; it pops up now, or once the pointer is let go of. */
  private opened(handout: Handout): void {
    if (this.pointers.size === 0) {
      this.popUp(handout);
      return;
    }
    this.waiting = [...this.waiting.filter((h) => h.id !== handout.id), handout];
    clearTimeout(this.waitTimer);
    this.waitTimer = setTimeout(() => this.pointersGone(), LONGEST_WAIT_MS);
  }

  private popUpWaiting(): void {
    clearTimeout(this.waitTimer);
    const waiting = this.waiting;
    this.waiting = [];
    waiting.forEach((h) => this.popUp(h));
  }

  /** Opens a player's window for the handout, or, open already, brings it to the front and makes it flash. */
  private popUp(handout: Handout): void {
    if (this.openIds().includes(handout.id)) {
      this.bringToFront(handout.id);
      this.flashes.update((f) => ({ ...f, [handout.id]: (f[handout.id] ?? 0) + 1 }));
      this.reads.read(this.handouts().find((h) => h.id === handout.id) ?? handout);
    } else {
      void this.showReader(handout);
    }
  }

  /** Opens a player's window for the handout once its picture's size is known, to fit the window to it. */
  private async showReader(handout: Handout): Promise<void> {
    if (this.placing.has(handout.id)) {
      return;
    }
    this.placing.add(handout.id);
    try {
      const picture = handout.imageId
        ? await this.sizes.sizeOf(this.store.imageUrl(handout.imageId))
        : null;
      if (!this.openIds().includes(handout.id)) {
        const viewport = { width: window.innerWidth, height: window.innerHeight };
        this.show(
          handout.id,
          readerPlace(this.covered(), viewport, picture, this.openIds().length),
        );
      }
    } finally {
      this.placing.delete(handout.id);
    }
  }

  private show(id: string, place: WindowPlace): void {
    this.places.update((p) => ({ ...p, [id]: place }));
    this.openIds.update((ids) => [...ids, id]);
    this.bringToFront(id);
  }

  private closeAll(): void {
    this.openIds().forEach((id) => this.commands.flush(id));
    this.openIds.set([]);
    this.stack.set([]);
    this.waiting = [];
  }

  /** "Handout", or "Handout 2" and on when the campaign has one of that name. */
  private newTitle(): string {
    const titles = new Set(this.handouts().map((h) => h.title.trim().toLowerCase()));
    let title = 'Handout';
    for (let n = 2; titles.has(title.toLowerCase()); n++) {
      title = `Handout ${n}`;
    }
    return title;
  }
}
