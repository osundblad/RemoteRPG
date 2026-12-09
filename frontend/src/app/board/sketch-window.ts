import { Component, computed, DestroyRef, inject, input, output, signal } from '@angular/core';
import { FloatingWindow } from '../ui/floating-window';

/**
 * A window over the board with a hand-drawn picture of the map (see {@code PixiBoard.sketch}): drag it by its title,
 * draw it anew with other options with Options, save the picture as a PNG file with Download, or put it on the
 * clipboard with Copy.
 */
@Component({
  selector: 'app-sketch-window',
  imports: [FloatingWindow],
  template: `
    <app-floating-window
      [name]="name()"
      closeLabel="Close the picture"
      label="Hand-drawn picture of the map"
      [zIndex]="60"
      (closed)="closed.emit()"
    >
      <button windowAction type="button" (click)="optionsRequested.emit()">Options</button>
      <a windowAction class="button" [href]="url()" [download]="fileName()">Download</a>
      @if (canCopy) {
        <button windowAction type="button" (click)="copy()">
          {{ copied() ? 'Copied' : 'Copy' }}
        </button>
      }
      <img class="picture" [src]="url()" [alt]="'Hand-drawn picture of ' + name()" />
    </app-floating-window>
  `,
  styles: `
    .window {
      max-width: 85vw;
    }
    /* A link that saves the file, looking like the buttons beside it. */
    a.button {
      color: inherit;
      text-decoration: none;
      background: var(--field);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: var(--space-sm) var(--space-md);
    }
    a.button:hover {
      border-color: var(--accent);
    }
    .picture {
      display: block;
      max-width: 85vw;
      max-height: 75vh;
      object-fit: contain;
      border-radius: 0 0 var(--radius) var(--radius);
    }
  `,
})
export class SketchWindow {
  /** The picture, as a PNG file. */
  readonly picture = input.required<Blob>();
  /** The map's name: the window's title and the file's name. */
  readonly name = input.required<string>();
  readonly closed = output<void>();
  /** Options was pressed: ask what to draw again, and draw the same view anew. */
  readonly optionsRequested = output<void>();

  /** Whether the browser lets a page put a picture on the clipboard. */
  protected readonly canCopy =
    typeof ClipboardItem === 'function' && typeof navigator.clipboard?.write === 'function';
  /** Set once the picture is on the clipboard, until it is copied again. */
  protected readonly copied = signal(false);
  /** Where the picture is shown and downloaded from; let go of with the window, or when another picture comes. */
  protected readonly url = computed(() => {
    this.revoke();
    this.current = URL.createObjectURL(this.picture());
    return this.current;
  });
  /** The file's name: the map's name, without what file names may not hold. */
  protected readonly fileName = computed(
    () =>
      `${
        this.name()
          .replace(/[\\/:*?"<>|]+/g, ' ')
          .trim() || 'Map'
      } (hand-drawn).png`,
  );

  private current: string | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.revoke());
  }

  /** Lets go of the picture's URL, if there is one. */
  private revoke(): void {
    if (this.current) {
      URL.revokeObjectURL(this.current);
      this.current = null;
    }
  }

  /** Puts the picture on the clipboard, as a PNG. */
  protected async copy(): Promise<void> {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': this.picture() })]);
      this.copied.set(true);
    } catch {
      this.copied.set(false);
    }
  }
}
