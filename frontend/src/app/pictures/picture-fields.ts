import { Component, computed, inject } from '@angular/core';
import { numberOf } from '../ui/dom-events';
import { SegmentedControl, SegmentOption } from '../ui/segmented-control';
import { CropShape } from './crop';
import { SaveFormat } from './picture-maker.service';
import { PictureWork } from './picture-work';

/** The crop in words: Free or Square, its place and size in pixels, and back to the whole picture. */
@Component({
  selector: 'app-crop-fields',
  imports: [SegmentedControl],
  template: `
    <app-segmented-control
      label="Shape of the crop"
      [options]="shapes"
      [value]="work.shape()"
      (picked)="work.setShape($event)"
    />
    <div class="numbers">
      @for (field of fields; track field.key) {
        <label class="field"
          >{{ field.label }}
          <input
            type="number"
            [name]="'crop-' + field.key"
            [min]="field.least"
            [value]="work.crop()[field.key]"
            (change)="work.setNumber(field.key, $event)"
          />
        </label>
      }
    </div>
    <button type="button" [disabled]="work.isWhole()" (click)="work.keepWhole()">
      Whole picture
    </button>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    .numbers {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: var(--space-sm);
    }
    .numbers input {
      width: 100%;
    }
  `,
})
export class CropFields {
  protected readonly work = inject(PictureWork);
  protected readonly shapes: SegmentOption<CropShape>[] = [
    { value: 'free', label: 'Free', text: 'Free', title: 'Any width and height' },
    { value: 'square', label: 'Square', text: 'Square', title: 'As wide as it is high' },
  ];
  protected readonly fields = [
    { key: 'x', label: 'Left', least: 0 },
    { key: 'y', label: 'Top', least: 0 },
    { key: 'width', label: 'Width', least: 1 },
    { key: 'height', label: 'Height', least: 1 },
  ] as const;
}

/** The format a picture is saved in, and its quality when that format has one. */
@Component({
  selector: 'app-format-fields',
  imports: [SegmentedControl],
  template: `
    <app-segmented-control
      label="Format"
      fitWords
      [options]="formats()"
      [value]="work.format()"
      (picked)="work.format.set($event)"
    />
    @if (!work.webp()) {
      <p class="hint">This browser cannot save WebP.</p>
    }
    @if (work.format() !== 'png') {
      <label class="field" title="Lower makes smaller files with less detail"
        >Quality: {{ percent() }}%
        <input
          type="range"
          name="quality"
          min="10"
          max="100"
          step="5"
          [value]="percent()"
          (input)="work.quality.set(numberOf($event) / 100)"
        />
      </label>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    p {
      margin: 0;
    }
  `,
})
export class FormatFields {
  protected readonly work = inject(PictureWork);
  protected readonly numberOf = numberOf;
  protected readonly percent = computed(() => Math.round(this.work.quality() * 100));
  protected readonly formats = computed<SegmentOption<SaveFormat>[]>(() => [
    {
      value: 'auto',
      label: 'Automatic',
      text: 'Automatic',
      title:
        this.work.automatic() === 'webp'
          ? 'WebP, or what this browser can write in its place'
          : 'JPEG, or a format that can be see-through when parts of the picture are',
    },
    ...(this.work.webp()
      ? [{ value: 'webp', label: 'WebP', text: 'WebP', title: 'The smallest files' } as const]
      : []),
    {
      value: 'jpeg',
      label: 'JPEG',
      text: 'JPEG',
      title: 'Small files that every program reads; not see-through',
    },
    { value: 'png', label: 'PNG', text: 'PNG', title: 'Without loss, in larger files' },
  ]);
}

/** The sizes a picture is saved in, as shares of the crop's. */
export const SCALES: SegmentOption<number>[] = [1, 0.75, 0.5, 0.25].map((scale) => ({
  value: scale,
  label: `${scale * 100}%`,
  text: `${scale * 100}%`,
  title: scale === 1 ? 'As many pixels as the crop has' : `${scale * 100}% of its width and height`,
}));
