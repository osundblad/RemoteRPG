import {
  afterNextRender,
  booleanAttribute,
  Component,
  ElementRef,
  inject,
  Injector,
  input,
  linkedSignal,
  untracked,
} from '@angular/core';
import { isArray, readJson, writeJson } from '../../core/storage';
import { isFoldClick } from '../../ui/fold-click';
import { Icon } from '../../ui/icon';

/** Where the character sheet remembers its folded sections in this browser: a JSON list of their names. */
export const SHEET_FOLDS_KEY = 'rrpg.sheet.foldedSections';

/** Where the Map section remembers its folded parts in this browser, as the character sheet does its sections. */
export const MAP_FOLDS_KEY = 'rrpg.mapSection.foldedParts';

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
 * Where the sections unfolded by hand are listed, beside the folded ones under {@code key}: a section that starts
 * folded is then remembered open.
 */
export function unfoldedKey(key: string): string {
  return `${key}.unfolded`;
}

/**
 * A section under its heading that folds and unfolds with a click on the heading's line, as headings with an arrow do
 * elsewhere, or with the arrow after the heading (the one to focus from the keyboard), which shows while the pointer is
 * on the heading (always on touch screens). With {@link rememberAs} it starts folded or not
 * as it was left in this browser, and until it is folded or unfolded by hand as {@link startFolded} says. A section of
 * a character sheet (Stats, Skills, ...) or of the Map section (Grid, Size, ...) is boxed; a {@code group} of rows in a
 * list (the token list's PCs and NPCs) is not.
 *
 * Content marked {@code sectionHeading} takes the place of the heading's text (e.g. with an icon and a count), and
 * content marked {@code sectionActions} goes on the heading's line after the arrow; content marked
 * {@code sectionLead} shows under the heading folded or not (a warning not to miss); the rest is the section's body.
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
        <span class="caps-label heading">
          <ng-content select="[sectionHeading]">{{ heading() }}</ng-content>
        </span>
        @if (summary(); as summary) {
          <span class="summary">{{ summary }}</span>
        }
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
    <ng-content select="[sectionLead]" />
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
    /* How the section stands, after its name: in plain words, as it reads folded. */
    .summary {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--muted);
      font-size: var(--text-sm);
    }
    /* The room between the body's parts: --section-gap where a use wants more, as the Map section's forms. */
    .section-body {
      display: flex;
      flex-direction: column;
      gap: var(--section-gap, var(--space-xs));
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
  /** How the section stands, after its name on the heading's line (e.g. "44 × 18 squares"); none by default. */
  readonly summary = input<string | null>(null);
  /** The name the section is remembered by, folded or not, in this browser; null to start unfolded every time. */
  readonly rememberAs = input<string | null>(null);
  /** Where the sections remembered together are kept: by default with the character sheet's. */
  readonly rememberIn = input(SHEET_FOLDS_KEY);
  /** A boxed section of a sheet, or a group of rows in a list. */
  readonly look = input<'box' | 'group'>('box');
  /** Leaves the heading out (a sheet layout's part without its title); the section is then never folded. */
  readonly hideHeading = input(false);
  /**
   * Whether the section starts folded until it is folded or unfolded by hand: read when it is shown and when
   * {@link resetKey} changes, not as it changes, so a section does not fold under the pointer as a box in it is unticked.
   */
  readonly startFolded = input(false, { transform: booleanAttribute });
  /** What, when it changes, starts a section not remembered as {@link startFolded} says again: the map shown. */
  readonly resetKey = input<string | null>(null);

  private readonly foldedNow = linkedSignal(() => {
    const name = this.rememberAs();
    const key = this.rememberIn();
    this.resetKey();
    if (name !== null && foldedSections(key).includes(name)) {
      return true;
    }
    if (name !== null && foldedSections(unfoldedKey(key)).includes(name)) {
      return false;
    }
    return untracked(this.startFolded);
  });
  /** Whether only the heading shows. */
  readonly folded = this.foldedNow.asReadonly();

  /**
   * A click on the heading's line or its arrow folds or unfolds the section; one on another control there (the NPCs'
   * filter) is that control's. The second click of a double-click is left alone, so a double-click, as these headings
   * once took, folds once rather than folding and unfolding again. A click from the keyboard counts no clicks (0).
   */
  protected headClicked(event: MouseEvent): void {
    if (isFoldClick(event)) {
      this.toggle();
    }
  }

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  /**
   * Shows the section to someone sent to it (Getting started's Open the Map section): unfolded (remembered so, as by
   * hand), scrolled into view, and the focus on its fold button, which names the section.
   */
  reveal(): void {
    if (this.folded()) {
      this.toggle();
    }
    afterNextRender(
      () => {
        this.host.nativeElement.scrollIntoView?.({ block: 'nearest' });
        this.host.nativeElement.querySelector<HTMLElement>('.section-head .fold')?.focus();
      },
      { injector: this.injector },
    );
  }

  protected toggle(): void {
    const folded = !this.folded();
    this.foldedNow.set(folded);
    const name = this.rememberAs();
    if (name !== null) {
      rememberFolded(this.rememberIn(), name, folded);
      rememberFolded(unfoldedKey(this.rememberIn()), name, !folded);
    }
  }
}
