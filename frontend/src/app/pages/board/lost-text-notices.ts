import { afterNextRender, DestroyRef, effect, inject, Injector } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BoardStore, LostText, TextThing } from '../../core/board.store';
import { NoticeService } from '../../ui/notices';

/** The windows of one kind of thing. */
interface TextWindows {
  isOpen(id: string): boolean;
  open(id: string): void;
}

/** At most this many things are named in a notice. */
const MOST_NAMED = 3;

/**
 * Tells the GM which texts a dropped connection lost of the things whose windows are closed: an open window says so
 * itself; and that a text they discarded was only late. One has a button that opens it, on its map; several are marked in their lists. Made by the board page, in its
 * injection context, and stopped with it.
 */
export class LostTextNotices {
  private readonly store = inject(BoardStore);
  private readonly notices = inject(NoticeService);
  private readonly injector = inject(Injector);
  /** The notice shown last. */
  private shown: number | null = null;

  constructor(private readonly windows: Record<TextThing['kind'], () => TextWindows | undefined>) {
    this.store.lostTexts
      .pipe(takeUntilDestroyed(inject(DestroyRef)))
      .subscribe((lost) => this.tell(lost));
    this.store.lateTexts
      .pipe(takeUntilDestroyed(inject(DestroyRef)))
      .subscribe((late) => this.tellLate(late));
    // It may name what the players do not know of, and its button needs the GM's board
    effect(() => {
      if (!this.store.seesAsGm()) {
        this.dismiss();
      }
    });
    inject(DestroyRef).onDestroy(() => this.dismiss());
  }

  private dismiss(): void {
    if (this.shown !== null) {
      this.notices.dismiss(this.shown);
      this.shown = null;
    }
  }

  private tell(lost: readonly LostText[]): void {
    this.dismiss(); // one at a time, so that none is left behind; the lists mark what it was about
    const closed = lost.filter((text) => !this.windows[text.kind]()?.isOpen(text.id));
    if (closed.length === 1) {
      const [text] = closed;
      this.shown = this.notices.show(
        'warning',
        `What you typed in ${this.placed(text)} was not saved: the connection dropped.`,
        { label: 'Open', run: () => this.open(text) },
      );
    } else if (closed.length) {
      const named = closed.slice(0, MOST_NAMED).map((text) => this.placed(text));
      const more = closed.length - named.length;
      const names = named.join(', ') + (more ? ` and ${more} more` : '');
      this.shown = this.notices.warning(
        `The connection dropped before ${closed.length} texts were saved: ${names}. They are marked in their lists.`,
      );
    }
  }

  private tellLate(text: LostText): void {
    this.dismiss();
    const gm = this.store.seesAsGm();
    const where = gm ? `in ${this.placed(text)} ` : '';
    this.shown = this.notices.show(
      'warning',
      `What you discarded ${where}was saved after all: it was only late.`,
      gm ? { label: 'Open', run: () => this.open(text) } : undefined,
    );
  }

  /** What the thing is called, and its map when that is not the one shown. */
  private placed({ name, mapId }: LostText): string {
    const map =
      mapId && mapId !== this.store.activeMapId()
        ? this.store.board()?.maps.find((m) => m.id === mapId)
        : null;
    return map ? `${name} (on ${map.name})` : name;
  }

  private open({ kind, id, mapId }: LostText): void {
    if (mapId && mapId !== this.store.activeMapId()) {
      this.store.selectMap(mapId);
    }
    // Showing another map closes the windows: this one opens after that
    afterNextRender(() => this.windows[kind]()?.open(id), { injector: this.injector });
  }
}
