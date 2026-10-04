import { Component, effect, ElementRef, input, output, signal, viewChild } from '@angular/core';
import { Participant, Token } from '../../core/models';

/**
 * Editor for the selected token: its name, color and picture. The GM additionally edits the description and, for
 * PC tokens, the controlling player, vision and a remove button. A player only ever sees this for a token they own.
 */
@Component({
  selector: 'app-selected-token-panel',
  template: `
    @if (token(); as t) {
      <p class="title">{{ t.label }} ({{ t.type }})</p>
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
      @if (isGm()) {
        <label class="field"
          >Description
          <textarea
            rows="3"
            maxlength="2000"
            [value]="description()"
            (focus)="typing = true"
            (blur)="typing = false"
            (change)="onDescription($event)"
          ></textarea>
        </label>
      }
      <label class="field"
        >Color
        <input
          type="color"
          [value]="t.color"
          (change)="colorChange.emit({ tokenId: t.id, color: colorOf($event) })"
        />
      </label>
      <label class="field"
        >Picture
        <input
          #picture
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          (change)="onPicture($event)"
        />
      </label>
      @if (t.imageId) {
        <button type="button" (click)="pictureCleared.emit(t.id)">Remove picture</button>
      }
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
            (click)="visionChange.emit({ tokenId: t.id, visionRadius: 6 })"
          >
            Activate vision (6 squares)
          </button>
        }
      }
      @if (isGm()) {
        <button type="button" class="danger" (click)="removed.emit(t.id)">Remove from board</button>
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
    .title {
      font-weight: 600;
    }
    textarea {
      resize: vertical;
      font-family: inherit;
    }
  `,
})
export class SelectedTokenPanel {
  readonly token = input.required<Token | null>();
  readonly players = input.required<readonly Participant[]>();
  /** The GM edits every field; a player only ever sees this for their own token and cannot edit the description. */
  readonly isGm = input(false);
  readonly ownerChange = output<{ tokenId: string; ownerParticipantId: string | null }>();
  readonly visionChange = output<{ tokenId: string; visionRadius: number }>();
  readonly colorChange = output<{ tokenId: string; color: string }>();
  /** The token's name and description together, so one does not overwrite the other with a stale value. */
  readonly edited = output<{ tokenId: string; label: string; description: string }>();
  /** A new picture to upload and set on the token. */
  readonly pictureChosen = output<{ tokenId: string; file: File }>();
  /** Clears the token's picture. */
  readonly pictureCleared = output<string>();
  readonly removed = output<string>();

  /** Set while a text field has focus, so values echoed back by the server do not overwrite what is typed. */
  protected typing = false;
  protected readonly name = signal('');
  protected readonly description = signal('');
  private readonly picture = viewChild<ElementRef<HTMLInputElement>>('picture');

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

  protected onPicture(event: Event): void {
    const token = this.token();
    const file = (event.target as HTMLInputElement).files?.[0];
    if (token && file) {
      this.pictureChosen.emit({ tokenId: token.id, file });
    }
    const input = this.picture();
    if (input) {
      input.nativeElement.value = '';
    }
  }

  protected radiusOf(event: Event): number {
    const value = Math.round(Number((event.target as HTMLInputElement).value));
    return Number.isFinite(value) ? Math.max(0, Math.min(30, value)) : 6;
  }

  protected ownerOf(event: Event): string | null {
    return (event.target as HTMLSelectElement).value || null;
  }

  protected colorOf(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }
}
