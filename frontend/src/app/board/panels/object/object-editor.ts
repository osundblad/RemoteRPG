import {
  afterNextRender,
  Component,
  ElementRef,
  inject,
  input,
  output,
  computed,
} from '@angular/core';
import { MapObject, MAX_VISION_RADIUS } from '../../../core/models';
import { objectCommand } from '../../../core/commands/object-commands';
import { lengthText } from '../../distances';
import { readNumberField } from '../../../core/number-field';
import { BoardActions } from '../../../pages/board/board-actions';
import { isHexes } from '../../../core/hexes';
import { ImageColorSelector } from '../../image-color-selector';
import { LightFields } from '../../light-fields';
import { ImageSelector } from '../../image-selector';
import { ObjectShapeFields } from './object-shape-fields';
import { ObjectStairsFields } from './object-stairs-fields';
import { checkedOf, valueOf } from '../../../ui/dom-events';
import { CARD_CORNER_STYLES, closeOnEscape } from '../card-corner-styles';
import { ROTATE_SNAP_DEGREES } from '../../pixi/turn-angle';
import { LimitsService } from '../../../core/limits';

/** How opaque darkness starts, so that the players see the floor where their PCs see into it. */
export const DARKNESS_OPACITY = 0.6;

/** The title of an object's color field: what the color is for. */
export const OBJECT_COLOR_TITLE = 'The color of the object when it has no image';

/** The title of an object's overhead picture: what it is for. */
export const OVERHEAD_TITLE =
  'A picture drawn over the tokens, such as a tree crown or a roof; see-through while a token is under it';

/** A picture the campaign has for the selected object, or null for none. */
export interface ObjectImage {
  objectId: string;
  imageId: string | null;
  /** The picture drawn over the tokens rather than the one beneath them. */
  overhead?: boolean;
}

/** A picture uploaded for the selected object, to set once stored. */
export interface ObjectPictureFile {
  objectId: string;
  file: File;
  /** The picture drawn over the tokens rather than the one beneath them. */
  overhead?: boolean;
}

/**
 * The GM's editor of an object on the map: name, description, picture or color, the picture over the tokens, shape and size, rotation, opacity,
 * whether players may move and turn it, whether it is locked in place, whether they can see it, and whether it blocks the PCs' view or is darkness
 * they see only a few squares into, or gives light, and its tags as stairs. Each field changes the object when it is left (a picture once chosen); Done, on the
 * top right of the card, or Escape closes the editor. It takes the focus, on the name, when it opens.
 */
@Component({
  selector: 'app-object-editor',
  imports: [ImageColorSelector, ImageSelector, LightFields, ObjectShapeFields, ObjectStairsFields],
  host: { '(keydown.escape)': 'close($event)' },
  template: `
    @let o = object();
    <fieldset class="editor">
      <legend class="ellipsis" [title]="'Edit ' + (o.name ?? '')">Edit {{ o.name }}</legend>
      <button
        type="button"
        class="corner small"
        title="Close the editor; changes are saved as you go"
        (click)="done.emit()"
      >
        Done
      </button>
      <label class="field"
        >Name
        <input
          [attr.maxlength]="limits().objectNameLength"
          [value]="o.name"
          (change)="onName(o, $event)"
        />
      </label>
      <label class="field"
        >Description
        <textarea
          rows="5"
          [attr.maxlength]="limits().descriptionLength"
          [value]="o.description ?? ''"
          (change)="onDescription(o, $event)"
        ></textarea>
      </label>
      <p class="hint">
        Shown to the players once the object is revealed. Markdown: **bold**, *italic*, - lists,
        [links](url).
      </p>
      <app-image-color-selector
        imageType="OBJECT"
        [colorTitle]="colorTitle"
        [loadImages]="actions.loadObjectImages"
        [imageUrl]="actions.imageUrl"
        [currentImageId]="o.imageId"
        [resetKey]="o.id"
        [clearable]="!!o.imageId"
        [color]="o.color"
        (fileChosen)="actions.setObjectPicture({ objectId: o.id, file: $event })"
        (imageChosen)="actions.setObjectImage({ objectId: o.id, imageId: $event.id })"
        (cleared)="actions.setObjectImage({ objectId: o.id, imageId: null })"
        (colorChange)="actions.updateObject(command(o, { color: $event }))"
      />
      <app-image-selector
        imageType="OBJECT"
        title="Over the tokens"
        qualifier="over the tokens"
        [loadImages]="actions.loadObjectImages"
        [imageUrl]="actions.imageUrl"
        [currentImageId]="o.overheadImageId"
        [resetKey]="o.id"
        [clearable]="!!o.overheadImageId"
        [attr.title]="overheadTitle"
        (fileChosen)="actions.setObjectPicture({ objectId: o.id, file: $event, overhead: true })"
        (imageChosen)="
          actions.setObjectImage({ objectId: o.id, imageId: $event.id, overhead: true })
        "
        (cleared)="actions.setObjectImage({ objectId: o.id, imageId: null, overhead: true })"
      />
      <app-object-shape-fields
        [group]="'shape-' + o.id"
        [round]="o.round"
        [width]="o.width"
        [height]="o.height"
        (roundChange)="actions.updateObject(command(o, { round: $event }))"
        (widthChange)="actions.updateObject(command(o, { width: $event }))"
        (heightChange)="actions.updateObject(command(o, { height: $event }))"
      />
      <label class="field"
        >Rotation (degrees)
        <input
          type="number"
          [step]="rotateStep"
          [value]="o.rotation"
          (change)="onRotation(o, $event)"
        />
      </label>
      <label class="field" title="How see-through the object is drawn, its image included"
        >Opacity (%)
        <input
          type="number"
          min="10"
          max="100"
          step="10"
          [value]="percent(o.opacity)"
          (change)="onOpacity(o, $event)"
        />
      </label>
      <label
        class="field check"
        [title]="o.stairs ? 'Players never move stairs: this counts once the tags are gone' : ''"
      >
        <input
          type="checkbox"
          [checked]="o.playersCanMove"
          [disabled]="!!o.stairs"
          (change)="actions.updateObject(command(o, { playersCanMove: checkedOf($event) }))"
        />
        Players can move and turn it{{ o.stairs ? ' (not while it is stairs)' : '' }}
      </label>
      <label class="field check">
        <input
          type="checkbox"
          [checked]="o.locked"
          (change)="actions.updateObject(command(o, { locked: checkedOf($event) }))"
        />
        Locked in place (nobody moves it on the map)
      </label>
      <label class="field check">
        <input
          type="checkbox"
          [checked]="o.revealed"
          (change)="actions.updateObject(command(o, { revealed: checkedOf($event) }))"
        />
        Shown to the players
      </label>
      <label
        class="field check"
        title="With fog of war, the PCs cannot see past it, like a boulder or a tall bookcase"
      >
        <input
          type="checkbox"
          [checked]="o.blocksVision"
          (change)="actions.updateObject(command(o, { blocksVision: checkedOf($event) }))"
        />
        Blocks field of vision
      </label>
      <label
        class="field check"
        title="With fog of war, the PCs see only a few squares into it, from inside or outside, like magical darkness"
      >
        <input
          type="checkbox"
          [checked]="o.visionLimit !== null"
          (change)="onDarkness(o, $event)"
        />
        Darkness
      </label>
      @if (o.visionLimit !== null) {
        <label class="field">
          <span
            >Vision inside (squares)
            @if (lengthText(o.visionLimit, actions.square()); as length) {
              <span class="length">· {{ length }}</span>
            }
          </span>
          <input
            type="number"
            min="0"
            [max]="maxVision"
            step="1"
            [value]="o.visionLimit"
            (change)="onVisionLimit(o, $event)"
          />
        </label>
      } @else {
        <app-light-fields
          label="Gives light"
          title="On a dark map it lights what is around it, also while the object is hidden"
          [light]="o.light ?? null"
          [square]="actions.square()"
          [hexes]="hexes()"
          (lightChange)="actions.updateObject(command(o, { light: $event }))"
        />
      }
      <app-object-stairs-fields
        [object]="o"
        [objects]="objects()"
        (stairsChange)="actions.updateObject(command(o, { stairs: $event }))"
        (shown)="actions.centerObject($event)"
      />
    </fieldset>
  `,
  styles: `
    /* The fieldset is an entry of the object panel, like the one this editor takes the place of. */
    :host {
      display: contents;
    }
    ${CARD_CORNER_STYLES}
  `,
})
export class ObjectEditor {
  protected readonly limits = inject(LimitsService).limits;
  readonly object = input.required<MapObject>();
  /** Every object of the map, for where its stairs lead. */
  readonly objects = input<readonly MapObject[]>([]);
  /** Done, or Escape in the editor: back to the formatted description. */
  readonly done = output<void>();

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef);
    afterNextRender(() => host.nativeElement.querySelector<HTMLInputElement>('input')?.focus());
  }

  /** Escape in the editor: saves the field being typed in and closes the editor. */
  protected close(event: Event): void {
    closeOnEscape(event as KeyboardEvent, () => this.done.emit());
  }

  /** Changes, turns and pictures the object, and searches the object images for reusing an existing picture. */
  protected readonly actions = inject(BoardActions);
  /** Whether the shown map has hexes, which lengths are counted in. */
  protected readonly hexes = computed(() => isHexes(this.actions.gridShape()));
  protected readonly lengthText = lengthText;

  protected readonly maxVision = MAX_VISION_RADIUS;
  /** The rotation field steps by the angle Alt snaps a turn to. */
  protected readonly rotateStep = ROTATE_SNAP_DEGREES;
  protected readonly colorTitle = OBJECT_COLOR_TITLE;
  protected readonly overheadTitle = OVERHEAD_TITLE;
  protected readonly command = objectCommand;

  protected onDescription(o: MapObject, event: Event): void {
    const description = valueOf(event).trim();
    if (description !== (o.description ?? '')) {
      this.actions.updateObject(this.command(o, { description }));
    }
  }

  protected onName(o: MapObject, event: Event): void {
    const input = event.target as HTMLInputElement;
    const name = input.value.trim();
    if (!name) {
      input.value = o.name ?? '';
      return;
    }
    if (name !== o.name) {
      this.actions.updateObject(this.command(o, { name }));
    }
  }

  /**
   * Turns darkness on, at first with no vision inside it, or off again. Darkness starts see-through, so the players
   * see the floor where their PCs see into it; an object the GM has already faded keeps its opacity.
   */
  protected onDarkness(o: MapObject, event: Event): void {
    if (!checkedOf(event)) {
      this.actions.updateObject(this.command(o, { visionLimit: null }));
      return;
    }
    const opacity = o.opacity === 1 ? DARKNESS_OPACITY : o.opacity;
    this.actions.updateObject(this.command(o, { visionLimit: 0, opacity, light: null }));
  }

  protected percent(opacity: number): number {
    return Math.round(opacity * 100);
  }

  /** A whole percentage from 10 to 100. */
  protected onOpacity(o: MapObject, event: Event): void {
    const percent = readNumberField(event.target as HTMLInputElement, {
      current: this.percent(o.opacity),
      min: 10,
      max: 100,
      decimals: 0,
    });
    if (percent !== null) {
      this.actions.updateObject(this.command(o, { opacity: percent / 100 }));
    }
  }

  /** A whole number of squares from 0 to the longest vision. */
  protected onVisionLimit(o: MapObject, event: Event): void {
    const visionLimit = readNumberField(event.target as HTMLInputElement, {
      current: o.visionLimit ?? 0,
      min: 0,
      max: MAX_VISION_RADIUS,
      decimals: 0,
    });
    if (visionLimit !== null) {
      this.actions.updateObject(this.command(o, { visionLimit }));
    }
  }

  /** Degrees to two decimals, any number of turns: 370 and -350 are both 10. */
  protected onRotation(o: MapObject, event: Event): void {
    const input = event.target as HTMLInputElement;
    const value = readNumberField(input, { current: o.rotation, decimals: 2 });
    if (value === null) {
      return;
    }
    const rotation = Math.round((((value % 360) + 360) % 360) * 100) / 100;
    input.value = String(rotation);
    if (rotation !== o.rotation) {
      this.actions.rotateObjectTo(o.id, rotation);
    }
  }

  protected readonly checkedOf = checkedOf;
}
