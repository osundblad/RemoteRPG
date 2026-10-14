import {computed, Injectable, signal} from '@angular/core';

const STORAGE_KEY = 'rrpg.settings';

/** A shortcut action; which role may use it is decided by the page that dispatches it. */
export type ActionId = 'move' | 'draw' | 'fit' | 'gmView' | 'walls' | 'endWall' | 'recalculateFog';

/** Who an action is offered to, used by the settings dialog to show the right rows. */
export type ActionAudience = 'all' | 'player' | 'gm';

export interface ShortcutAction {
  id: ActionId;
  label: string;
  audience: ActionAudience;
}

/** The shortcuts, in the order they are shown in the settings dialog. */
export const SHORTCUT_ACTIONS: readonly ShortcutAction[] = [
  {id: 'move', label: 'Move', audience: 'all'},
  {id: 'draw', label: 'Draw', audience: 'all'},
  {id: 'fit', label: 'Fit to view', audience: 'all'},
  {id: 'gmView', label: 'Show GM view', audience: 'player'},
  {id: 'walls', label: 'Walls', audience: 'gm'},
  {id: 'endWall', label: 'End line or wall drawing', audience: 'all'},
  {id: 'recalculateFog', label: 'Update FoW', audience: 'gm'},
];

const DEFAULT_SHORTCUTS: Record<ActionId, string> = {
  move: 'm',
  draw: 'd',
  fit: 'f',
  gmView: 'g',
  walls: 'w',
  endWall: ' ',
  recalculateFog: 'u',
};

export const DEFAULT_PALETTE = ['#000000', '#ffffff', '#ff0000', '#008000', '#0000ff'];
/** Black, stone grey, farmhouse ochre, earth brown and iron. */
export const DEFAULT_WALL_PALETTE = ['#000000', '#8b8680', '#c19a49', '#6b4f2a', '#4a4f55'];
const DEFAULT_MAX_PEN_WIDTH = 100;

interface StoredSettings {
  shortcuts?: Partial<Record<ActionId, string>>;
  paletteColors?: string[];
  wallPaletteColors?: string[];
  maxPenWidth?: number;
}

function load(): StoredSettings {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as StoredSettings;
  } catch {
    return {};
  }
}

/** Remembers the user's keyboard shortcuts and draw and wall palette colors across page loads. */
@Injectable({providedIn: 'root'})
export class SettingsService {
  private readonly stored = load();

  private readonly shortcutState = signal<Record<ActionId, string>>({
    ...DEFAULT_SHORTCUTS,
    ...(this.stored.shortcuts ?? {}),
  });
  private readonly paletteState = signal<string[]>(
    DEFAULT_PALETTE.map((c, i) => this.stored.paletteColors?.[i] ?? c),
  );
  private readonly wallPaletteState = signal<string[]>(
    DEFAULT_WALL_PALETTE.map((c, i) => this.stored.wallPaletteColors?.[i] ?? c),
  );
  private readonly maxPenWidthState = signal(
    normalizeMaxPenWidth(this.stored.maxPenWidth ?? DEFAULT_MAX_PEN_WIDTH),
  );

  readonly shortcuts = this.shortcutState.asReadonly();
  readonly paletteColors = this.paletteState.asReadonly();
  /** The GM's colors for walls, doors and secret doors. */
  readonly wallPaletteColors = this.wallPaletteState.asReadonly();
  readonly maxPenWidth = this.maxPenWidthState.asReadonly();

  /** Maps a pressed key (lower-cased) to the action bound to it, or null. */
  readonly actionForKey = computed<(key: string) => ActionId | null>(() => {
    const shortcuts = this.shortcutState();
    const byKey = new Map<string, ActionId>();
    for (const [action, key] of Object.entries(shortcuts)) {
      if (key) {
        byKey.set(key.toLowerCase(), action as ActionId);
      }
    }
    return (key: string) => byKey.get(key.toLowerCase()) ?? null;
  });

  /** Binds a key to an action. If the key was used by another action, the two swap. */
  setShortcut(action: ActionId, key: string): void {
    const normalized = key.toLowerCase();
    this.shortcutState.update((current) => {
      const next = {...current};
      const previous = next[action];
      for (const id of Object.keys(next) as ActionId[]) {
        if (next[id] === normalized) {
          next[id] = previous; // the other action takes the key this one gave up
        }
      }
      next[action] = normalized;
      return next;
    });
    this.persist();
  }

  setPaletteColor(index: number, color: string): void {
    this.paletteState.update((current) => withColor(current, index, color));
    this.persist();
  }

  setWallPaletteColor(index: number, color: string): void {
    this.wallPaletteState.update((current) => withColor(current, index, color));
    this.persist();
  }

  resetPalette(): void {
    this.paletteState.set([...DEFAULT_PALETTE]);
    this.persist();
  }

  resetWallPalette(): void {
    this.wallPaletteState.set([...DEFAULT_WALL_PALETTE]);
    this.persist();
  }

  setMaxPenWidth(width: number): void {
    this.maxPenWidthState.set(normalizeMaxPenWidth(width));
    this.persist();
  }

  private persist(): void {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          shortcuts: this.shortcutState(),
          paletteColors: this.paletteState(),
          wallPaletteColors: this.wallPaletteState(),
          maxPenWidth: this.maxPenWidthState(),
        }),
      );
    } catch {
      // Remembering preferences is a convenience only.
    }
  }
}

function withColor(colors: string[], index: number, color: string): string[] {
  const next = colors.slice();
  next[index] = color.toLowerCase();
  return next;
}

function normalizeMaxPenWidth(width: number): number {
  return Number.isFinite(width) ? Math.max(1, Math.round(width)) : DEFAULT_MAX_PEN_WIDTH;
}
