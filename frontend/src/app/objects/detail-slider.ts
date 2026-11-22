import { Component, computed, input, output } from '@angular/core';
import { UprightSlider } from './upright-slider';

/** The names of the levels of detail, from the simplest; levels past these are numbered. */
export const DETAIL_NAMES = ['Simple', 'Detailed', 'Lifelike'];

/** The name of a level of detail (1 the simplest). */
export function detailName(level: number): string {
  return DETAIL_NAMES[level - 1] ?? `Level ${level}`;
}

/**
 * The level of detail objects are drawn with, as an upright slider beside the preview: the simplest at the bottom, the
 * most detailed at the top, as many steps as the generator has levels. Disabled for a generator with only one (the
 * generator page does not show it then).
 */
@Component({
  selector: 'app-detail-slider',
  imports: [UprightSlider],
  template: `
    <app-upright-slider
      [name]="'detail'"
      [label]="'Level of detail'"
      [min]="1"
      [max]="levels()"
      [step]="1"
      [value]="value()"
      [top]="top()"
      [bottom]="bottom()"
      [valueText]="name()"
      [note]="between() ? name() : ''"
      [hint]="title()"
      [disabled]="levels() < 2"
      (valueChange)="chosen($event)"
    />
  `,
  styles: `
    :host {
      display: block;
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

  protected chosen(level: number): void {
    if (Number.isInteger(level)) {
      this.valueChange.emit(level);
    }
  }
}
