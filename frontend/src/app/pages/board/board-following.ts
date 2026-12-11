import { computed, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BoardCanvas } from '../../board/board-canvas';
import { pingColor } from '../../board/ping-color';
import { BoardStore } from '../../core/board.store';
import { TableCommands } from '../../core/commands/table-commands';
import { AreaTemplate, GmView, Measure, Ping } from '../../core/models';

/** How long a map's tab blinks after a ping on it while another map was shown. */
const PINGED_TAB_MS = 6000;

/** The parts of the board's canvas that following pings and the GM's view moves and draws on. */
export type FollowedCanvas = Pick<
  BoardCanvas,
  'getView' | 'showView' | 'showPing' | 'showMeasure' | 'showTemplate' | 'dropMyTemplate'
>;

/**
 * Pings, measures and the GM's view, as the others send them: a ping pulses on the shown map, a GM's pull brings the
 * board to it, and a ping on another map makes that map's tab blink for a while. The others' measures with the ruler
 * show in their color with their name. The GM answers a player's ask for the GM's
 * view with where they are looking; the player jumps there. Made by the board page, in its injection context, and
 * stopped with it.
 */
export class BoardFollowing {
  private readonly store = inject(BoardStore);
  private readonly tableCommands = inject(TableCommands);

  /** The viewer's color for their pings and measures, by their real role. */
  readonly myColor = computed(() => {
    const me = this.store.me();
    return me ? pingColor(me.participantId, me.role) : '#ffffff';
  });

  /** Maps pinged lately while another one was shown, with the pinger's color; their tabs blink for a while. */
  readonly pingedMaps = signal<ReadonlyMap<string, string>>(new Map());
  private readonly pingedTimers = new Map<string, ReturnType<typeof setTimeout>>();

  /** @param canvas the board's canvas, which exists once the page's view does. */
  constructor(private readonly canvas: () => FollowedCanvas) {
    const destroyRef = inject(DestroyRef);
    // The pinged-map marks' timers would otherwise run on after the board is left.
    destroyRef.onDestroy(() => this.pingedTimers.forEach((timer) => clearTimeout(timer)));

    // A map shown is seen: its tab stops blinking.
    effect(() => {
      const mapId = this.store.activeMapId();
      if (mapId) {
        untracked(() => this.clearPingedMap(mapId));
      }
    });

    // A player pressed their "show GM view" shortcut: the GM answers with where they are looking.
    effect(() => {
      const requested = this.store.gmViewRequested();
      if (requested === 0) {
        return;
      }
      untracked(() => {
        this.store.gmViewRequested.set(0); // answered (or not ours to answer): never again
        if (!this.store.isGm()) {
          return;
        }
        const view = this.canvas().getView();
        const mapId = this.store.activeMapId();
        if (view && mapId) {
          this.tableCommands.publishGmView({ mapId, ...view });
        }
      });
    });

    this.store.incomingGmView
      .pipe(takeUntilDestroyed(destroyRef))
      .subscribe((view) => this.followGmView(view));
    this.store.incomingPing
      .pipe(takeUntilDestroyed(destroyRef))
      .subscribe(({ mapId, ping }) => this.showPing(mapId, ping));
    this.store.incomingMeasure
      .pipe(takeUntilDestroyed(destroyRef))
      .subscribe(({ mapId, measure }) => this.showMeasure(mapId, measure));
    this.store.incomingTemplate
      .pipe(takeUntilDestroyed(destroyRef))
      .subscribe(({ mapId, template }) => this.showTemplate(mapId, template));
  }

  /**
   * Someone places an area template: shown in their color with their name. The viewer's own is drawn as it goes; it
   * goes here only when a game master took it away.
   */
  private showTemplate(mapId: string, template: AreaTemplate): void {
    const me = this.store.me()?.participantId;
    if (template.participantId === me) {
      if (template.shape === null && template.clearedBy && template.clearedBy !== me) {
        this.canvas().dropMyTemplate();
      }
      return;
    }
    const who = this.store.board()?.participants.find((p) => p.id === template.participantId);
    this.canvas().showTemplate(
      mapId,
      template,
      pingColor(template.participantId, who?.role),
      who?.displayName ?? '',
    );
  }

  /** Someone measures with the ruler: shown in their color with their name. The viewer's own is drawn as it goes. */
  private showMeasure(mapId: string, measure: Measure): void {
    if (measure.participantId === this.store.me()?.participantId) {
      return;
    }
    const who = this.store.board()?.participants.find((p) => p.id === measure.participantId);
    this.canvas().showMeasure(
      mapId,
      measure,
      pingColor(measure.participantId, who?.role),
      who?.displayName ?? '',
    );
  }

  /** The GM answered: jump to their map and view, unless it is a map that is hidden from us. */
  private followGmView(view: GmView): void {
    const maps = this.store.board()?.maps ?? [];
    if (!maps.some((m) => m.id === view.mapId)) {
      return; // the GM is on a map we are not allowed to see
    }
    // Hand the view to the canvas first so it is applied right after the map switch (not raced on a timer),
    // then switch the shown map.
    this.canvas().showView(view.mapId, view.centerX, view.centerY, view.scale);
    this.store.selectMap(view.mapId);
  }

  /** Someone pinged: pulse on the shown map, follow a GM's pull, or make the other map's tab blink. */
  private showPing(mapId: string, ping: Ping): void {
    const board = this.store.board();
    if (!board?.maps.some((m) => m.id === mapId)) {
      return;
    }
    const who = board.participants.find((p) => p.id === ping.participantId);
    const color = pingColor(ping.participantId, who?.role);
    const mine = ping.participantId === this.store.me()?.participantId;
    if (ping.pull && !mine) {
      // Like following the GM's view: the canvas gets the view first so it survives the map switch.
      const scale = this.canvas().getView()?.scale ?? 1;
      this.canvas().showView(mapId, ping.x, ping.y, scale);
      this.store.selectMap(mapId);
    } else if (mapId !== this.store.activeMapId()) {
      this.markPingedMap(mapId, color);
      return;
    }
    this.canvas().showPing(mapId, ping.x, ping.y, color, who?.displayName ?? '');
  }

  private markPingedMap(mapId: string, color: string): void {
    clearTimeout(this.pingedTimers.get(mapId));
    this.pingedMaps.update((current) => new Map(current).set(mapId, color));
    this.pingedTimers.set(
      mapId,
      setTimeout(() => this.clearPingedMap(mapId), PINGED_TAB_MS),
    );
  }

  private clearPingedMap(mapId: string): void {
    clearTimeout(this.pingedTimers.get(mapId));
    this.pingedTimers.delete(mapId);
    if (this.pingedMaps().has(mapId)) {
      this.pingedMaps.update((current) => {
        const next = new Map(current);
        next.delete(mapId);
        return next;
      });
    }
  }
}
