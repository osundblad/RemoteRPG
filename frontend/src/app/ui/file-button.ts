import {
  afterNextRender,
  DestroyRef,
  Directive,
  effect,
  ElementRef,
  inject,
  input,
  output,
} from '@angular/core';

/**
 * Makes a button open the browser's file chooser, for uploads and imports:
 * {@code <button type="button" appFileButton accept=".zip" (picked)="import($event)">}. The button is what the keyboard
 * and screen readers reach; the file input it opens is put right after it, hidden from both, and goes with it. The
 * files chosen are {@link picked} (none chosen, nothing), and the input is emptied, so choosing the same file again
 * picks it again. The button stays the page's own, with its classes, styles and words.
 */
@Directive({
  selector: 'button[appFileButton]',
  host: { '(click)': 'open()' },
})
export class FileButton {
  /** The kinds of file offered, as the input's {@code accept}. */
  readonly accept = input.required<string>();
  readonly multiple = input(false);
  /** The input's name, for the tests to find it by. */
  readonly fileInputName = input<string | null>(null);

  /** The files chosen, never none. */
  readonly picked = output<File[]>();

  private readonly file = document.createElement('input');

  constructor() {
    const button = inject<ElementRef<HTMLButtonElement>>(ElementRef).nativeElement;
    const file = this.file;
    file.type = 'file';
    file.className = 'sr-only';
    file.tabIndex = -1;
    file.setAttribute('aria-hidden', 'true');
    file.addEventListener('change', () => {
      const files = [...(file.files ?? [])];
      file.value = '';
      if (files.length) {
        this.picked.emit(files);
      }
    });
    effect(() => {
      file.accept = this.accept();
      file.multiple = this.multiple();
      const name = this.fileInputName();
      if (name) {
        file.name = name;
      } else {
        file.removeAttribute('name');
      }
    });
    // Next to the button once it is in the page, where the tests (and a form around it) find it.
    afterNextRender(() => button.after(file));
    inject(DestroyRef).onDestroy(() => file.remove());
  }

  protected open(): void {
    this.file.click();
  }
}
