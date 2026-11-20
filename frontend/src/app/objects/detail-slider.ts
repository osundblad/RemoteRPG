import { Component, computed, input, output } from '@angular/core';
import { valueOf } from '../ui/dom-events';

/** The names of the levels of detail, from the simplest; levels past these are numbered. */
export const DETAIL_NAMES = ['Simple', 'Detailed'];

/** The name of a level of detail (1 the simplest). */
export function detailName(level: number): string {
  return DETAIL_NAMES[level - 1] ?? `Level ${level}`;
}

/**
 * The level of detail objects are drawn with, as an upright slider beside the preview: the simplest at the bottom, the
 * most detailed at the top, as many steps as the generator has levels. Disabled for a generator with only one.
 */
@Component({
  selector: 'app-detail-slider',
  template: `
    <div class="slider" [class.off]="levels() < 2" [title]="title()">
      <span class="end" [class.active]="levels() > 1 && value() === levels()">{{ top() }}</span>
      <input
        type="range"
        name="detail"
        aria-label="Level of detail"
        min="1"
        step="1"
        [max]="levels()"
        [value]="value()"
        [disabled]="levels() < 2"
        [attr.aria-valuetext]="name()"
        (input)="chosen($event)"
        (change)="chosen($event)"
      />
      <span class="end" [class.active]="levels() > 1 && value() === 1">{{ bottom() }}</span>
      @if (between()) {
        <span class="level">{{ name() }}</span>
      }
    </div>
  `,
  styles: `
    .slider {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.35rem;
      height: 100%;
      min-height: 10rem;
      font-size: var(--text-sm);
      color: var(--muted);
    }
    .slider.off {
      opacity: 0.45;
    }
    input {
      flex: 1;
      writing-mode: vertical-lr;
      direction: rtl;
      width: 1.5rem;
      margin: 0;
      cursor: pointer;
    }
    input:disabled {
      cursor: default;
    }
    .end {
      white-space: nowrap;
    }
    .end.active,
    .level {
      color: var(--text);
      font-weight: 600;
    }
  `,
})
export class DetailSlider {
  /** How many levels the generator draws; 1 (or less) for none to choose from. */
  readonly levels = input(1);
  /** The level shown, from 1. */
  readonly value = input(1);
  /** A level chosen with the slider. */
  readonly valueChange = output<number>();

  protected readonly name = computed(() => detailName(this.value()));
  /** Whether the level shown is one between the ends, named on its own below the slider. */
  protected readonly between = computed(() => this.value() > 1 && this.value() < this.levels());
  protected readonly top = computed(() =>
    this.levels() < 2 ? 'Detail' : detailName(this.levels()),
  );
  protected readonly bottom = computed(() => (this.levels() < 2 ? '' : detailName(1)));
  protected readonly title = computed(() =>
    this.levels() < 2
      ? 'This kind of object has one level of detail'
      : 'How much detail the objects are drawn with',
  );

  protected chosen(event: Event): void {
    const level = Number(valueOf(event));
    if (Number.isInteger(level) && level >= 1 && level <= this.levels() && level !== this.value()) {
      this.valueChange.emit(level);
    }
  }
}
