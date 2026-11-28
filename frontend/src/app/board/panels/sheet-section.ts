import { Component, input, linkedSignal } from '@angular/core';
import { isArray, readJson, writeJson } from '../../core/storage';
import { Icon } from '../../ui/icon';

/** Where the character sheet remembers its folded sections in this browser: a JSON list of their names. */
export const SHEET_FOLDS_KEY = 'rrpg.sheet.foldedSections';

/** The names in the list of folded sections kept under {@code key}; none when nothing readable is kept. */
export function foldedSections(key: string): string[] {
  return readJson(key, isArray, []).filter((s): s is string => typeof s === 'string');
}

/** Puts {@code name} in the list of folded sections kept under {@code key}, or takes it out. */
export function rememberFolded(key: string, name: string, folded: boolean): void {
  const others = foldedSections(key).filter((s) => s !== name);
  writeJson(key, folded ? [...others, name] : others);
}

/**
 * A section under its heading that folds and unfolds with a click on the heading's line, as headings with an arrow do
 * elsewhere, or with the arrow after the heading (the one to focus from the keyboard), which shows while the pointer is
 * on the heading (always on touch screens). With {@link rememberAs} it starts folded or not
 * as it was left in this browser. A section of a character sheet (Stats, Skills, ...) is boxed; a {@code group} of
 * rows in a list (the token list's PCs and NPCs) is not.
 *
 * Content marked {@code sectionHeading} takes the place of the heading's text (e.g. with an icon and a count), and
 * content marked {@code sectionActions} goes on the heading's line after the arrow; the rest is the section's body.
 */
@Component({
  selector: 'app-sheet-section',
  imports: [Icon],
  host: {
    '[class.folded]': 'folded() && !hideHeading()',
    '[class.group]': 'look() === "group"',
  },
  template: `
    @if (!hideHeading()) {
      <!-- The click on the line is for the pointer only: the arrow is the control to focus and press from the keyboard,
           with aria-expanded, so the line is no second one. -->
      <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -->
      <div class="section-head" (click)="headClicked($event)">
        <span class="heading">
          <ng-content select="[sectionHeading]">{{ heading() }}</ng-content>
        </span>
        <button
          type="button"
          class="fold"
          [class.closed]="folded()"
          [attr.aria-expanded]="!folded()"
          [attr.aria-label]="(folded() ? 'Unfold ' : 'Fold ') + heading()"
          [title]="folded() ? 'Unfold' : 'Fold'"
        >
          <app-icon name="chevron-down" [size]="14" />
        </button>
        <ng-content select="[sectionActions]" />
      </div>
    }
    @if (!folded() || hideHeading()) {
      <div class="section-body">
        <ng-content />
      </div>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      min-width: 0;
      padding: var(--space-xs) var(--space-sm) var(--space-xs);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-sm);
    }
    :host(.folded) {
      padding-bottom: var(--space-xs);
    }
    .section-head {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
      user-select: none;
      cursor: pointer;
    }
    .heading {
      color: var(--muted);
      font-size: var(--text-xs);
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .fold {
      display: inline-flex;
      align-items: center;
      padding: 0;
      border: none;
      background: none;
      color: var(--muted);
      cursor: pointer;
      opacity: 0;
      transition: transform 0.15s;
    }
    .fold.closed {
      transform: rotate(-90deg);
    }
    .section-head:hover .fold,
    .fold:focus-visible {
      opacity: 1;
    }
    @media (hover: none) {
      .fold {
        opacity: 1;
      }
    }
    .section-body {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      min-width: 0;
    }
    /* A group of rows in a list: no box, and the heading in the list's small type, lined up with the rows. */
    :host(.group) {
      gap: 0;
      padding: 0;
      border: none;
    }
    :host(.group) .section-head {
      padding: 0 var(--space-xs) var(--space-2xs);
      font-size: var(--text-xs);
      color: var(--muted);
      white-space: nowrap;
    }
    :host(.group) .heading {
      text-transform: none;
      letter-spacing: normal;
    }
    :host(.group) .section-body {
      gap: 0;
    }
  `,
})
export class SheetSection {
  /** The section's name, on its heading and its arrow. */
  readonly heading = input.required<string>();
  /** The name the section is remembered by, folded or not, in this browser; null to start unfolded every time. */
  readonly rememberAs = input<string | null>(null);
  /** Where the sections remembered together are kept: by default with the character sheet's. */
  readonly rememberIn = input(SHEET_FOLDS_KEY);
  /** A boxed section of a sheet, or a group of rows in a list. */
  readonly look = input<'box' | 'group'>('box');
  /** Leaves the heading out (a sheet layout's part without its title); the section is then never folded. */
  readonly hideHeading = input(false);

  private readonly foldedNow = linkedSignal(() => {
    const name = this.rememberAs();
    return name !== null && foldedSections(this.rememberIn()).includes(name);
  });
  /** Whether only the heading shows. */
  readonly folded = this.foldedNow.asReadonly();

  /**
   * A click on the heading's line or its arrow folds or unfolds the section; one on another control there (the NPCs'
   * filter) is that control's. The second click of a double-click is left alone, so a double-click, as these headings
   * once took, folds once rather than folding and unfolding again. A click from the keyboard counts no clicks (0).
   */
  protected headClicked(event: MouseEvent): void {
    const head = event.currentTarget as Element;
    const control = (event.target as Element).closest('button, input, label, select, a');
    const other = control && head.contains(control) && !control.classList.contains('fold');
    if (!other && event.detail <= 1) {
      this.toggle();
    }
  }

  protected toggle(): void {
    const folded = !this.folded();
    this.foldedNow.set(folded);
    const name = this.rememberAs();
    if (name !== null) {
      rememberFolded(this.rememberIn(), name, folded);
    }
  }
}
