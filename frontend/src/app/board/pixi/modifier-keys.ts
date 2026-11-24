import { isTyping } from '../typing';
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
    window.addEventListener('blur', this.forgetKeys);
    this.host.addEventListener('pointerdown', this.noteAlt, { capture: true });
    this.host.addEventListener('pointermove', this.noteAlt, { capture: true });
  }

  /** Stops listening, as the board is destroyed. */
  destroy(): void {
    window.removeEventListener('keydown', this.onModifierKey);
    window.removeEventListener('keyup', this.onModifierKey);
    window.removeEventListener('blur', this.forgetKeys);
    this.host.removeEventListener('pointerdown', this.noteAlt, { capture: true });
    this.host.removeEventListener('pointermove', this.noteAlt, { capture: true });
  }

  private readonly onModifierKey = (e: KeyboardEvent): void => {
    // A capital typed in a text field is not meant for the board.
    this.setShift(e.shiftKey && (this.viewer.shiftHeld || !isTyping(e.target)));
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

  /** A key let go while another window has the focus is never heard of. */
  private readonly forgetKeys = (): void => {
    this.altUsed = false;
    this.setShift(false);
  };

  private setShift(held: boolean): void {
    if (this.viewer.shiftHeld !== held) {
      this.viewer.shiftHeld = held;
      this.events.shiftChanged();
    }
  }
}
