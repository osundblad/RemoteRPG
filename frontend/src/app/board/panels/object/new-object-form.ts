import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { ImageInfo } from '../../../core/models';
import { MAX_OBJECT_SIZE, MIN_OBJECT_SIZE, ObjectDraft } from '../../../core/object-yaml';
import { SettingsService } from '../../../core/settings.service';
import { BoardActions } from '../../../pages/board/board-actions';
import { ImageColorSelector } from '../../image-color-selector';
import { OBJECT_COLOR_TITLE } from './object-editor';
import { ObjectShapeFields } from './object-shape-fields';
import { StickyActions } from '../../../ui/sticky-actions';
import { valueOf } from '../../../ui/dom-events';
import { LimitsService } from '../../../core/limits';

/** What the add-object form produces; the page uploads the picture if needed and places the object. */
export interface NewObject {
  name: string;
  width: number;
  height: number;
  /** A disc {@link width} squares across; {@link height} is then the same. */
  round: boolean;
  /** An image to upload first, or an existing object image to reuse; at most one is set, none for a plain shape. */
  image: File | null;
  imageId: string | null;
  /** As #rrggbb; the object is drawn in it when it has no image. */
  color: string;
  /** Markdown; none when missing. */
  description?: string;
}

/**
 * The GM's form for placing a new object: a name, a picture or a color, the shape, the size and a description. Shown while
 * {@link open}; what was filled in stays for the next time it opens. After an object is added the name, the
 * picture and the description are cleared, and the shape, size and color stay for the next one.
 */
@Component({
  selector: 'app-new-object-form',
  imports: [ImageColorSelector, ObjectShapeFields, StickyActions],
  template: `
    @if (open()) {
      <fieldset>
        <legend class="ellipsis" [title]="name().trim() || 'New object'">
          {{ name().trim() || 'New object' }}
        </legend>
        <label class="field"
          >Name
          <input
            [attr.maxlength]="limits().objectNameLength"
            aria-label="Name"
            [value]="name()"
            (input)="name.set(valueOf($event))"
          />
        </label>
        <app-image-color-selector
          imageType="OBJECT"
          [colorTitle]="colorTitle"
          [loadImages]="actions.loadObjectImages"
          [imageUrl]="actions.imageUrl"
          [resetKey]="resetKey()"
          [color]="color()"
          (fileChosen)="chooseFile($event)"
          (imageChosen)="chooseImage($event)"
          (colorChange)="color.set($event)"
        />
        <app-object-shape-fields
          group="new-object-shape"
          live
          [(round)]="round"
          [(width)]="width"
          [(height)]="height"
        />
        <label class="field"
          >Description
          <textarea
            rows="4"
            [attr.maxlength]="limits().descriptionLength"
            [value]="description()"
            (input)="description.set(valueOf($event))"
          ></textarea>
        </label>
        <p class="hint">New objects are hidden from the players until you reveal them.</p>
        <div class="actions" appStickyActions>
          <button type="button" [disabled]="!canAdd()" (click)="submit()">Add to board</button>
        </div>
      </fieldset>
    }
  `,
  styles: `
    /* The fieldset is an entry of the object panel; nothing is there while the form is closed. */
    :host {
      display: contents;
    }
    legend {
      max-width: 100%;
      font-weight: 600;
    }
    .actions {
      display: flex;
    }
    .actions button {
      flex: 1;
    }
  `,
})
export class NewObjectForm {
  protected readonly limits = inject(LimitsService).limits;
  /** Shows the form. */
  readonly open = input(false);
  /** Fills the form in, e.g. with an object rolled on a table. */
  readonly start = input<ObjectDraft | null>(null);
  /** Places the new object (the page uploads its picture first), and searches the object images for one to reuse. */
  protected readonly actions = inject(BoardActions);

  protected readonly name = signal('');
  protected readonly description = signal('');
  protected readonly width = signal(1);
  protected readonly height = signal(1);
  protected readonly round = signal(false);
  /** New objects start with the first color of the object palette. */
  protected readonly color = signal(inject(SettingsService).objectPaletteColors()[0]);
  protected readonly colorTitle = OBJECT_COLOR_TITLE;
  private readonly image = signal<File | null>(null);
  private readonly imageId = signal<string | null>(null);
  /** Bumped after each add, so the image selector forgets the name it was showing. */
  protected readonly resetKey = signal(0);

  constructor() {
    effect(() => {
      const start = this.start();
      untracked(() => {
        if (start) {
          this.name.set((start.name ?? '').slice(0, this.limits().objectNameLength));
          this.description.set(start.description ?? '');
          this.width.set(start.width);
          this.height.set(start.height);
          this.round.set(start.round);
          if (start.color) {
            this.color.set(start.color);
          }
        }
      });
    });
  }

  protected readonly canAdd = computed(
    () =>
      !!this.name().trim() && validSize(this.width()) && (this.round() || validSize(this.height())),
  );

  protected chooseFile(file: File): void {
    this.image.set(file);
    this.imageId.set(null);
    if (!this.name().trim()) {
      this.name.set(file.name.replace(/\.[^.]+$/, '').slice(0, this.limits().objectNameLength));
    }
  }

  protected chooseImage(image: ImageInfo): void {
    this.imageId.set(image.id);
    this.image.set(null);
    if (!this.name().trim()) {
      this.name.set(image.name.slice(0, this.limits().objectNameLength));
    }
  }

  protected submit(): void {
    if (!this.canAdd()) {
      return;
    }
    const width = roundSize(this.width());
    void this.actions.addObject({
      name: this.name().trim(),
      width,
      height: this.round() ? width : roundSize(this.height()),
      round: this.round(),
      image: this.image(),
      imageId: this.imageId(),
      color: this.color(),
      description: this.description().trim() || undefined,
    });
    this.name.set('');
    this.description.set('');
    this.image.set(null);
    this.imageId.set(null);
    this.resetKey.update((n) => n + 1);
  }

  protected readonly valueOf = valueOf;
}

function validSize(value: number): boolean {
  return Number.isFinite(value) && value >= MIN_OBJECT_SIZE && value <= MAX_OBJECT_SIZE;
}

function roundSize(value: number): number {
  return Math.round(value * 100) / 100;
}
