import { Component, effect, input, output, signal } from '@angular/core';
import {
  DEFAULT_VISION_RADIUS,
  ImageInfo,
  ImageUrlBuilder,
  MAX_VISION_RADIUS,
  Participant,
  Token,
} from '../../core/models';
import { DescriptionView } from '../description-view';
import { ImageColorSelector } from '../image-color-selector';

/**
 * The selected token's name and type, with its character's formatted description, unless the sheet shows them; or, while
 * {@link editing}, its editor: name, color and picture, and for the GM the controlling player and vision of a PC.
 * Players only edit tokens they control. The description is the character's, not the map's: it is edited in the sheet.
 */
@Component({
  selector: 'app-selected-token-panel',
  imports: [DescriptionView, ImageColorSelector],
  template: `
    @if (token(); as t) {
      @if (!editing()) {
        @if (showDescription()) {
          <fieldset class="view">
            <legend>{{ t.label }} ({{ t.type }})</legend>
            <app-description-view [text]="t.description" />
          </fieldset>
        }
      } @else {
        <fieldset>
          <legend>Edit {{ t.label }} ({{ t.type }})</legend>
          <label class="field"
            >Name
            <input
              maxlength="50"
              [value]="name()"
              (focus)="typing = true"
              (blur)="typing = false"
              (change)="onName($event)"
            />
          </label>
          @if (isGm() && t.type === 'PC') {
            <label class="field"
              >Controlled by
              <select
                (change)="ownerChange.emit({ tokenId: t.id, ownerParticipantId: ownerOf($event) })"
              >
                <option value="" [selected]="!t.ownerParticipantId">Nobody (GM only)</option>
                @for (p of players(); track p.id) {
                  <option [value]="p.id" [selected]="t.ownerParticipantId === p.id">
                    {{ p.displayName }}
                  </option>
                }
              </select>
            </label>
            @if (!t.ownerParticipantId) {
              <p class="hint">No player can move this token yet.</p>
            }
          }
          <app-image-color-selector
            imageType="TOKEN"
            colorTitle="Shown with the initials when the token has no image"
            [loadImages]="loadTokenImages()"
            [imageUrl]="imageUrl()"
            [currentImageId]="t.imageId"
            [resetKey]="t.id"
            [clearable]="!!t.imageId"
            [color]="t.color"
            (fileChosen)="pictureChosen.emit({ tokenId: t.id, file: $event })"
            (imageChosen)="pictureImageChosen.emit({ tokenId: t.id, imageId: $event.id })"
            (cleared)="pictureCleared.emit(t.id)"
            (colorChange)="colorChange.emit({ tokenId: t.id, color: $event })"
          />
          @if (isGm() && t.type === 'PC') {
            @if (fogEnabled()) {
              <label class="field"
                >Vision (squares)
                <input
                  type="number"
                  min="0"
                  [max]="maxVision"
                  [value]="t.visionRadius"
                  (change)="onVision($event)"
                />
              </label>
              @if (t.visionRadius === 0) {
                <p class="hint">Vision is inactive while the radius is 0.</p>
                <button
                  type="button"
                  (click)="visionChange.emit({ tokenId: t.id, visionRadius: defaultVision() })"
                >
                  Activate vision ({{ defaultVision() }} squares)
                </button>
              }
            }
          }
          <button type="button" class="done" (click)="done.emit()">Done</button>
        </fieldset>
      }
    } @else {
      <p class="hint">Click a token to select it.</p>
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
    fieldset {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      min-width: 0;
      margin: 0;
      padding: var(--space-sm) var(--space-sm) var(--space-sm);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-sm);
    }
    legend {
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-weight: 600;
    }
    .done {
      align-self: flex-end;
    }
  `,
})
export class SelectedTokenPanel {
  readonly token = input.required<Token | null>();
  readonly players = input.required<readonly Participant[]>();
  /** The GM edits every field; a player only ever edits a token they control, and not its owner or vision. */
  readonly isGm = input(false);
  /** Shows the editor instead of the name and description. */
  readonly editing = input(false);
  /** Shows the name and description; off when the sheet below shows them. */
  readonly showDescription = input(true);
  /** The Done button: back to the name and description. */
  readonly done = output<void>();
  /** Vision only matters under fog of war, so it is set only on maps that have it. */
  readonly fogEnabled = input(false);
  /** The vision, in squares, the map gives a PC when its vision is activated. */
  readonly defaultVision = input(DEFAULT_VISION_RADIUS);
  /** Loads the campaign's token images on demand, for reusing an existing picture. */
  readonly loadTokenImages = input<() => Promise<readonly ImageInfo[]>>(() => Promise.resolve([]));
  /** Builds the URL for an image's bytes, for the picture search thumbnails. */
  readonly imageUrl = input<ImageUrlBuilder>(() => '');
  readonly ownerChange = output<{ tokenId: string; ownerParticipantId: string | null }>();
  readonly visionChange = output<{ tokenId: string; visionRadius: number }>();
  readonly colorChange = output<{ tokenId: string; color: string }>();
  readonly edited = output<{ tokenId: string; label: string }>();
  /** A new picture to upload and set on the token. */
  readonly pictureChosen = output<{ tokenId: string; file: File }>();
  /** An existing token image to reuse as the token's picture. */
  readonly pictureImageChosen = output<{ tokenId: string; imageId: string }>();
  /** Clears the token's picture. */
  readonly pictureCleared = output<string>();

  /** Set while a text field has focus, so values echoed back by the server do not overwrite what is typed. */
  protected typing = false;
  protected readonly name = signal('');

  constructor() {
    // Follow the selected token (and server edits), but never yank text away while it is being edited.
    effect(() => {
      const t = this.token();
      if (!this.typing) {
        this.name.set(t?.label ?? '');
      }
    });
  }

  protected readonly maxVision = MAX_VISION_RADIUS;

  /** Sends the new name, unless nothing changed; a blank name puts the token's name back. */
  protected onName(event: Event): void {
    const field = event.target as HTMLInputElement;
    const token = this.token();
    const label = field.value.trim();
    if (!token) {
      return;
    }
    if (!label) {
      field.value = token.label;
      this.name.set(token.label);
      return;
    }
    this.name.set(label);
    if (label !== token.label) {
      this.edited.emit({ tokenId: token.id, label });
    }
  }

  /**
   * Sends the vision typed, within 0 (off) to the most there is. A cleared field (or one that is not a number) puts the
   * token's vision back rather than turning it off: 0 is typed when that is meant.
   */
  protected onVision(event: Event): void {
    const field = event.target as HTMLInputElement;
    const token = this.token();
    const value = Math.round(Number(field.value));
    if (!token) {
      return;
    }
    if (!field.value.trim() || !Number.isFinite(value)) {
      field.value = String(token.visionRadius);
      return;
    }
    const visionRadius = Math.max(0, Math.min(MAX_VISION_RADIUS, value));
    field.value = String(visionRadius);
    if (visionRadius !== token.visionRadius) {
      this.visionChange.emit({ tokenId: token.id, visionRadius });
    }
  }

  protected ownerOf(event: Event): string | null {
    return (event.target as HTMLSelectElement).value || null;
  }
}
