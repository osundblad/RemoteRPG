import type { Viewer } from './board-context';

/** What the modifier keys tell the board. */
export interface ModifierEvents {
  /** Shift was pressed or released (the viewer says which). */
  shiftChanged(): void;

  /**
   * Alt was pressed or released ({@code alt}: it is held now). Returns whether that took effect on the board, so the
   * browser must not get the release.
   */
  altChanged(alt: boolean): boolean;
}

/**
 * Follows the modifier keys while the board is used: Shift, kept in the {@link Viewer}, and Alt, whose release must
 * not open the browser's menu bar once Alt was used on the board.
 */
export class ModifierKeys {
  /** Alt was held while using the board, so releasing it must not open the browser's menu bar. */
  private altUsed = false;

  constructor(
    private readonly host: HTMLElement,
    private readonly viewer: Viewer,
    private readonly events: ModifierEvents,
  ) {}

  /** Starts listening to the keyboard, and to the pointer on the board for Alt held with it. */
  listen(): void {
    window.addEventListener('keydown', this.onModifierKey);
    window.addEventListener('keyup', this.onModifierKey);
    window.addEventListener('blur', this.forgetAlt);
    this.host.addEventListener('pointerdown', this.noteAlt, { capture: true });
    this.host.addEventListener('pointermove', this.noteAlt, { capture: true });
  }

  /** Stops listening, as the board is destroyed. */
  destroy(): void {
    window.removeEventListener('keydown', this.onModifierKey);
    window.removeEventListener('keyup', this.onModifierKey);
    window.removeEventListener('blur', this.forgetAlt);
    this.host.removeEventListener('pointerdown', this.noteAlt, { capture: true });
    this.host.removeEventListener('pointermove', this.noteAlt, { capture: true });
  }

  private readonly onModifierKey = (e: KeyboardEvent): void => {
    if (this.viewer.shiftHeld !== e.shiftKey) {
      this.viewer.shiftHeld = e.shiftKey;
      this.events.shiftChanged();
    }
    if (e.key !== 'Alt') {
      return;
    }
    if (this.events.altChanged(e.altKey)) {
      this.altUsed = true;
    }
    // Firefox on Windows and Linux opens its menu bar when Alt is released, unless the release is cancelled.
    if (this.altUsed) {
      e.preventDefault();
      if (e.type === 'keyup') {
        this.altUsed = false;
      }
    }
  };

  private readonly noteAlt = (e: PointerEvent): void => {
    this.altUsed ||= e.altKey;
  };

  private readonly forgetAlt = (): void => {
    this.altUsed = false;
  };
}
