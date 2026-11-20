import {
  afterNextRender,
  computed,
  DestroyRef,
  effect,
  inject,
  signal,
  Signal,
  untracked,
} from '@angular/core';
import { BoardToolbar } from '../../board/board-toolbar';
import { SidePanel } from '../../board/panels/side-panel';
import { isRecord, readJson, writeJson } from '../../core/storage';

const PANEL_WIDTHS_KEY = 'rrpg.panelWidths';
/**
 * The widths, in pixels, the tools panel (left, wider while it shows a sheet) and the side panel (right) start at and
 * may be dragged between.
 */
export const PANEL_WIDTHS = {
  toolbar: { default: 150, min: 120, max: 360 },
  sheet: { default: 300, min: 220, max: 640 },
  sidePanel: { default: 260, min: 200, max: 640 },
} as const;

/** Below this width the panels lie over the board (see their styles), so only one is open at a time. */
const NARROW_SCREEN = '(max-width: 900px)';
/** A phone: the board starts with both panels closed. */
const PHONE_SCREEN = '(max-width: 640px)';

function storedWidth(panel: keyof typeof PANEL_WIDTHS): number {
  const { default: fallback, min, max } = PANEL_WIDTHS[panel];
  const width = readJson(PANEL_WIDTHS_KEY, isRecord, {})[panel];
  return typeof width === 'number' && Number.isFinite(width)
    ? Math.min(max, Math.max(min, width))
    : fallback;
}

function matchesMedia(query: string): boolean {
  return typeof matchMedia === 'function' && matchMedia(query).matches;
}

/**
 * The board page's panels beside the board: the tools panel on the left and the side panel on the right. Their widths,
 * as dragged, are remembered across page loads; on a narrow screen, where they lie over the board, only one is open at
 * a time. Made by the board page, in its injection context, with its two panels.
 */
export class PanelLayout {
  readonly widths = PANEL_WIDTHS;
  /** The widths of the tools panel and the side panel, as dragged; remembered across page loads. */
  readonly toolbarWidth = signal(storedWidth('toolbar'));
  readonly sidePanelWidth = signal(storedWidth('sidePanel'));
  readonly sheetWidth = signal(storedWidth('sheet'));
  /** The section the tools panel shows; its resizer changes the sheet width while that is Sheet. */
  readonly toolbarSection = computed(() => this.toolbar()?.dock.shown() ?? null);
  readonly showingSheet = computed(() => this.toolbarSection() === 'Sheet');

  /** Whether each panel shows anything (a section, or its pinned one). */
  private readonly toolbarOpen = computed(() => this.toolbar()?.dock.open() ?? false);
  private readonly sideOpen = computed(() => this.sidePanel()?.dock.open() ?? false);
  /** A narrow screen (a tablet held upright, a phone), where the panels lie over the board: one at a time. */
  private readonly narrow = signal(matchesMedia(NARROW_SCREEN));

  constructor(
    private readonly toolbar: Signal<BoardToolbar | undefined>,
    private readonly sidePanel: Signal<SidePanel | undefined>,
  ) {
    this.followNarrowScreen();
    effect(() => {
      writeJson(PANEL_WIDTHS_KEY, {
        toolbar: this.toolbarWidth(),
        sheet: this.sheetWidth(),
        sidePanel: this.sidePanelWidth(),
      });
    });
  }

  /**
   * On a narrow screen, where the panels lie over the board, opening one closes the other, so some board stays in
   * sight; a phone starts with both closed.
   */
  private followNarrowScreen(): void {
    const media = typeof matchMedia === 'function' ? matchMedia(NARROW_SCREEN) : null;
    const changed = (e: MediaQueryListEvent) => {
      this.narrow.set(e.matches);
      if (!e.matches) {
        // Wide again: what was put away only to keep the board in sight comes back.
        this.toolbar()?.dock.unhide();
        this.sidePanel()?.dock.unhide();
      } else if (this.toolbarOpen() && this.sideOpen()) {
        this.sidePanel()?.dock.hide(); // narrow now: one panel over the board at a time
      }
    };
    media?.addEventListener('change', changed);
    inject(DestroyRef).onDestroy(() => media?.removeEventListener('change', changed));
    // Open is a section or a pinned one (Play, Dice) in view; the panel opened last puts the other away.
    effect(() => {
      if (this.toolbarOpen() && untracked(this.narrow)) {
        untracked(() => this.sidePanel()?.dock.hide());
      }
    });
    effect(() => {
      if (this.sideOpen() && untracked(this.narrow)) {
        untracked(() => this.toolbar()?.dock.hide());
      }
    });
    afterNextRender(() => {
      if (matchesMedia(PHONE_SCREEN)) {
        this.toolbar()?.dock.hide();
        this.sidePanel()?.dock.hide();
      }
    });
  }
}
