import { ComponentFixture } from '@angular/core/testing';

/** Picks a file in the first file input under {@code el}, as if the user had chosen it in the browser's dialog. */
export function chooseFile(el: HTMLElement, filename: string): void {
  chooseFiles(el, [new File(['x'], filename, { type: 'image/png' })]);
}

/** Chooses the files in the file input inside {@code el}, of that name when one is given. */
export function chooseFiles(el: HTMLElement, files: File[], name?: string): void {
  const input = el.querySelector(
    `input[type=file]${name ? `[name="${name}"]` : ''}`,
  ) as HTMLInputElement;
  Object.defineProperty(input, 'files', {
    value: files,
    configurable: true,
  });
  input.dispatchEvent(new Event('change'));
}

/** The swatch button of the color picker whose surrounding label starts with {@code label}. */
export function colorSwatch(el: HTMLElement, label: string): HTMLButtonElement {
  const wrap = [...el.querySelectorAll('label')].find((l) =>
    l.textContent?.trim().startsWith(label),
  );
  return wrap?.querySelector('app-color-picker button.trigger') as HTMLButtonElement;
}

/** Opens the color picker of {@code swatch}, types {@code hex} into its hex field and confirms it with Enter. */
export function pickColor(
  fixture: ComponentFixture<unknown>,
  swatch: HTMLButtonElement,
  hex: string,
): void {
  swatch.click();
  fixture.detectChanges();
  const field = swatch
    .closest('app-color-picker')!
    .querySelector('input[aria-label="Hex color"]') as HTMLInputElement;
  field.value = hex;
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  fixture.detectChanges();
}

/** Clicks the image selector's trashcan and confirms the warning that follows. */
export function clearImage(fixture: ComponentFixture<unknown>): void {
  const el: HTMLElement = fixture.nativeElement;
  (el.querySelector('button.trash') as HTMLButtonElement).click();
  fixture.detectChanges();
  (el.querySelector('[role=dialog] button.danger') as HTMLButtonElement).click();
  fixture.detectChanges();
}
