/**
 * What a form control holds, read from its input or change event, for the {@code (input)} and {@code (change)}
 * bindings of templates. A component hands the ones it uses to its template, e.g.
 * {@code protected readonly valueOf = valueOf;}.
 */

/** The value of the input, text area or select the event came from. */
export function valueOf(event: Event): string {
  return (event.target as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).value;
}

/** Whether the checkbox or radio button the event came from is ticked. */
export function checkedOf(event: Event): boolean {
  return (event.target as HTMLInputElement).checked;
}

/** The number in the number or range input the event came from; NaN when it holds none. */
export function numberOf(event: Event): number {
  return (event.target as HTMLInputElement).valueAsNumber;
}
