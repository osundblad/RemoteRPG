import { Component, input, output } from '@angular/core';
import { Participant, Token } from '../../core/models';

@Component({
  selector: 'app-selected-token-panel',
  template: `
    @if (token(); as t) {
      <p>{{ t.label }} ({{ t.type }})</p>
      @if (t.type === 'PC') {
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
      <button type="button" class="danger" (click)="removed.emit(t.id)">Remove from board</button>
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
  `,
})
export class SelectedTokenPanel {
  readonly token = input.required<Token | null>();
  readonly players = input.required<readonly Participant[]>();
  readonly ownerChange = output<{ tokenId: string; ownerParticipantId: string | null }>();
  readonly removed = output<string>();

  protected ownerOf(event: Event): string | null {
    return (event.target as HTMLSelectElement).value || null;
  }
}
