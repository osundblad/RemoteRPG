import { Component, effect, input, output, signal } from '@angular/core';
import {
  DEFAULT_VISION_RADIUS,
  ImageInfo,
  ImageUrlBuilder,
  Participant,
  Token,
} from '../../core/models';
import { DescriptionView } from '../description-view';
import { ImageColorSelector } from '../image-color-selector';

/**
 * The selected token's formatted description, or, while {@link editing}, its editor: name, description, color and
 * picture, and for the GM the controlling player and vision of a PC. Players only edit tokens they control.
 */
@Component({
  selector: 'app-selected-token-panel',
  imports: [DescriptionView, ImageColorSelector],
  template: `
    @if (token(); as t) {
      @if (!editing()) {
        <fieldset class="view">
          <legend>{{ t.label }} ({{ t.type }})</legend>
          <app-description-view [text]="t.description" />
        </fieldset>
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
          <label class="field"
            >Description
            <textarea
              rows="5"
              maxlength="2000"
              [value]="description()"
              (focus)="typing = true"
              (blur)="typing = false"
              (change)="onDescription($event)"
            ></textarea>
          </label>
          <p class="hint">
            Shown to everybody who sees the token. Markdown: **bold**, *italic*, - lists,
            [links](url).
          </p>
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
            @if (fogEnabled()) {
              <label class="field"
                >Vision (squares)
                <input
                  type="number"
                  min="0"
                  max="30"
                  [value]="t.visionRadius"
                  (change)="visionChange.emit({ tokenId: t.id, visionRadius: radiusOf($event) })"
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
      gap: 0.5rem;
    }
    p {
      margin: 0;
    }
    fieldset {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
      min-width: 0;
      margin: 0;
      padding: 0.4rem 0.5rem 0.5rem;
      border: 1px solid #555;
      border-radius: 4px;
    }
    legend {
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-weight: 600;
    }
    textarea {
      resize: vertical;
      font-family: inherit;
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
  /** Shows the editor instead of the formatted description. */
  readonly editing = input(false);
  /** The Done button: back to the formatted description. */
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
  /** The token's name and description together, so one does not overwrite the other with a stale value. */
  readonly edited = output<{ tokenId: string; label: string; description: string }>();
  /** A new picture to upload and set on the token. */
  readonly pictureChosen = output<{ tokenId: string; file: File }>();
  /** An existing token image to reuse as the token's picture. */
  readonly pictureImageChosen = output<{ tokenId: string; imageId: string }>();
  /** Clears the token's picture. */
  readonly pictureCleared = output<string>();

  /** Set while a text field has focus, so values echoed back by the server do not overwrite what is typed. */
  protected typing = false;
  protected readonly name = signal('');
  protected readonly description = signal('');

  constructor() {
    // Follow the selected token (and server edits), but never yank text away while it is being edited.
    effect(() => {
      const t = this.token();
      if (!this.typing) {
        this.name.set(t?.label ?? '');
        this.description.set(t?.description ?? '');
      }
    });
  }

  protected onName(event: Event): void {
    this.name.set((event.target as HTMLInputElement).value.trim());
    this.emitEdit();
  }

  protected onDescription(event: Event): void {
    this.description.set((event.target as HTMLTextAreaElement).value.trim());
    this.emitEdit();
  }

  /** Sends the current name and description together, unless nothing changed (or the name is blank). */
  private emitEdit(): void {
    const token = this.token();
    const label = this.name().trim();
    const description = this.description();
    if (!token || !label) {
      return;
    }
    if (label === token.label && description === (token.description ?? '')) {
      return;
    }
    this.edited.emit({ tokenId: token.id, label, description });
  }

  protected radiusOf(event: Event): number {
    const value = Math.round(Number((event.target as HTMLInputElement).value));
    return Number.isFinite(value) ? Math.max(0, Math.min(30, value)) : this.defaultVision();
  }

  protected ownerOf(event: Event): string | null {
    return (event.target as HTMLSelectElement).value || null;
  }
}
