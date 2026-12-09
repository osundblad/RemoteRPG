/**
 * Whether a click on a foldable section's heading line folds or unfolds it: a click on the line itself or on its fold
 * arrow ({@code button.fold}) does, one on another control there (an action beside the heading) is that control's.
 * The second click of a double-click does not, so a double-click folds once rather than folding and unfolding again;
 * a click from the keyboard counts no clicks (0), and does. Listen on the heading's line: {@code (click)} on it.
 */
export function isFoldClick(event: MouseEvent): boolean {
  const head = event.currentTarget as Element;
  const control = (event.target as Element).closest('button, input, label, select, a');
  const other = control && head.contains(control) && !control.classList.contains('fold');
  return !other && event.detail <= 1;
}
