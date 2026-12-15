import { booleanAttribute, Component, input, output } from '@angular/core';
import { Icon } from './icon';
import { IconName } from './icons';

/** One choice of a {@link SegmentedControl}: shown as its icon, its short text, or both (the icon first). */
export interface SegmentOption<T> {
  readonly value: T;
  /** What it is called, as a screen reader says it, e.g. "Free placement"; holds the short text, if any. */
  readonly label: string;
  /** What it does, shown on hover. */
  readonly title: string;
  /** Its icon, for a choice made often (a wall's thickness); none for one shown as {@link text}. */
  readonly icon?: IconName;
  /** Its few words, e.g. "Free", for a choice made now and then. */
  readonly text?: string;
}

/** Tells the controls' radio groups apart, so the arrow keys keep to one. */
let groups = 0;

/**
 * A setting with a few values, one of them picked: joined segments that fill the row, the picked one raised, unlike
 * the tools' buttons (whose pressed fill means "in your hand"). Radios underneath, so it is one stop for Tab and the
 * arrow keys pick within it; with no value (selected walls that differ) none is picked. A pick is reported, not kept:
 * the value comes back in once it took effect. With {@code fitWords} each segment is as wide as its words, sharing
 * what room is left, for words that would not fit in equal shares of a narrow panel.
 */
@Component({
  selector: 'app-segmented-control',
  imports: [Icon],
  host: { role: 'radiogroup', '[attr.aria-label]': 'label()', '[class.fit-words]': 'fitWords()' },
  template: `
    @for (option of options(); track option.value) {
      <label class="segment" [class.picked]="option.value === value()" [title]="option.title">
        <input
          type="radio"
          class="sr-only"
          [name]="name"
          [checked]="option.value === value()"
          [attr.aria-label]="option.label"
          (change)="picked.emit(option.value)"
        />
        @if (option.icon) {
          <app-icon [name]="option.icon" [size]="18" />
        }
        @if (option.text) {
          <span class="words">{{ option.text }}</span>
        }
      </label>
    }
  `,
  styles: `
    /* A sunken track, the segments in it of equal width. */
    :host {
      display: flex;
      gap: 2px;
      padding: 2px;
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--panel-sunken);
    }
    /*
     * Lower than the buttons beside it, so the control reads as a bar rather than a row of buttons; the track's padding
     * stays, as the focus outline needs it.
     */
    .segment {
      flex: 1 1 0;
      min-width: 0;
      min-height: 1.75rem;
      display: flex;
      align-items: center;
      justify-content: center;
      border: 1px solid transparent;
      border-radius: var(--radius-sm);
      color: var(--muted);
      font-size: var(--text-sm);
      white-space: nowrap;
      gap: 0.3rem;
      cursor: pointer;
      user-select: none;
    }
    .segment:hover {
      color: var(--text);
    }
    /* Each as wide as its words, then sharing what is left. */
    :host(.fit-words) .segment {
      flex: 1 1 auto;
    }
    /* The picked one raised as a button is, not filled as a tool in hand. */
    .segment.picked {
      border-color: var(--border-strong);
      background: var(--field);
      color: var(--text);
      font-weight: 600;
    }
    /* The radio is hidden, so its segment shows the keyboard's focus. */
    .segment:has(input:focus-visible) {
      outline: 2px solid var(--accent-text);
      outline-offset: 1px;
    }
  `,
})
export class SegmentedControl<T> {
  /** What the setting is, as a screen reader says it, e.g. "Token placement". */
  readonly label = input.required<string>();
  readonly options = input.required<readonly SegmentOption<T>[]>();
  /** Segments as wide as their words rather than of equal width, so that words fit a narrow row. */
  readonly fitWords = input(false, { transform: booleanAttribute });
  /** The value picked; none shows as picked when null (or another value). */
  readonly value = input<T | null>(null);
  /** A segment was picked (by the mouse, a touch or the arrow keys). */
  readonly picked = output<T>();

  protected readonly name = `segmented-${++groups}`;
}
