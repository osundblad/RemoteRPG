import {
  booleanAttribute,
  Component,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';

/** How long the button says Copied. */
const COPIED_MS = 2000;

/**
 * Puts text on the clipboard. Text still being made (a link the server creates) goes in a ClipboardItem holding the
 * promise, written within the click: Safari lets a page copy only there, not once an await has passed. Where there is
 * no ClipboardItem, or writing one fails, the text is written once it is there. Rejects when the clipboard refuses,
 * or with the reason the text could not be made.
 */
export async function copyToClipboard(text: string | Promise<string>): Promise<void> {
  const clipboard = navigator.clipboard;
  if (typeof text !== 'string' && typeof ClipboardItem === 'function' && clipboard?.write) {
    const blob = text.then((made) => new Blob([made], { type: 'text/plain' }));
    blob.catch(() => undefined); // why the text could not be made is reported below, not as an unhandled rejection
    try {
      await clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
      return;
    } catch {
      // Written as plain text below, once the text is there.
    }
  }
  const made = await text;
  if (!clipboard) {
    throw new Error('This page may not use the clipboard');
  }
  await clipboard.writeText(made);
}

/**
 * A button that copies text, such as a link, and says Copied for a while. The text is given, or made when the button
 * is pressed (a link the server creates). Where the browser does not let the page copy, the text shows in a small
 * read-only field next to the button, selected, to copy by hand; it goes when the focus leaves it. Where the text
 * cannot be made, a line says so.
 */
@Component({
  selector: 'app-copy-button',
  template: `
    <button
      type="button"
      class="small"
      [class.primary]="primary()"
      [attr.aria-label]="ariaLabel()"
      [title]="tooltip()"
      (click)="copy()"
    >
      {{ copied() ? 'Copied' : label() }}
    </button>
    @if (fallback(); as text) {
      <input
        #field
        class="fallback"
        type="text"
        readonly
        [value]="text"
        [attr.aria-label]="fieldLabel()"
        title="This browser did not let the page copy it: press Ctrl+C (Cmd+C on a Mac) to copy it"
        (blur)="fallback.set(null)"
      />
    }
    @if (problem(); as message) {
      <span class="problem" role="alert">{{ message }}</span>
    }
    <!-- Says Copied to screen readers too, where the button is named by its aria-label rather than its words. -->
    <span class="sr-only" role="status">{{ copied() ? 'Copied' : '' }}</span>
  `,
  styles: `
    :host {
      display: inline-flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-xs);
      max-width: 100%;
    }
    .fallback {
      width: 10rem;
      max-width: 100%;
      padding: var(--space-xs) var(--space-sm);
      font-size: var(--text-sm);
    }
    .problem {
      margin: 0;
    }
  `,
})
export class CopyButton {
  /** What to copy, or what makes it when the button is pressed (e.g. a link the server creates). */
  readonly text = input.required<string | (() => Promise<string>)>();
  /** The button's words until it has copied. */
  readonly label = input.required<string>();
  /** The button's accessible name, where its words alone do not say what it copies. */
  readonly ariaLabel = input<string | null>(null);
  /** The button's tooltip: what it copies, and what that is for. */
  readonly tooltip = input('');
  /** The look of the main action of its box (the invite link in the top bar's Invite box). */
  readonly primary = input(false, { transform: booleanAttribute });
  /** The name of the field the text shows in where the browser does not let the page copy. */
  readonly fieldLabel = input('Text to copy');
  /** What is said when the text could not be made. */
  readonly failure = input('Could not make the text to copy.');

  protected readonly copied = signal(false);
  /** The text to copy by hand, shown in a field, after the browser did not let the page copy it. */
  protected readonly fallback = signal<string | null>(null);
  protected readonly problem = signal<string | null>(null);
  private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    // The field comes selected, so Ctrl+C copies all of it.
    effect(() => {
      const field = this.field()?.nativeElement;
      if (field) {
        field.focus();
        field.select();
      }
    });
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  protected async copy(): Promise<void> {
    const source = this.text();
    // Made here, within the click, so the clipboard may still be written once it is there (see copyToClipboard).
    const text = typeof source === 'string' ? source : source();
    this.problem.set(null);
    this.fallback.set(null);
    try {
      await copyToClipboard(text);
    } catch {
      try {
        this.fallback.set(await text);
      } catch {
        this.problem.set(this.failure());
      }
      return;
    }
    this.copied.set(true);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.copied.set(false), COPIED_MS);
  }
}
