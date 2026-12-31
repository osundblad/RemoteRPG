import { Component, computed, inject } from '@angular/core';
import { BoardStore } from '../core/board.store';
import { CampaignCommands } from '../core/commands/campaign-commands';
import { tokenPictureSize } from '../tokens/shrink-picture';
import { TOKEN_PIXELS, TokenPixels } from '../tokens/token-rendering';
import { SegmentedControl, SegmentOption } from '../ui/segmented-control';

/**
 * GM, on the Campaign page: how large the pictures uploaded for tokens are made, for everybody in the campaign. Saved
 * as soon as it is changed; the pictures the campaign has stay as they are.
 */
@Component({
  selector: 'app-campaign-token-pictures-editor',
  imports: [SegmentedControl],
  template: `
    @if (store.board()) {
      <div class="setting-row">
        <span>Size of new token pictures</span>
        <app-segmented-control
          label="Size of new token pictures"
          fitWords
          aria-describedby="token-picture-size-hint"
          [options]="sizes"
          [value]="size()"
          (picked)="set($event)"
        />
      </div>
    }
    <p class="hint" id="token-picture-size-hint">
      Larger pictures uploaded for PCs, NPCs and creatures are made this small, so the board loads
      quickly. 256 is sharp for most; 512 suits large creatures. Pictures already in the campaign
      stay as they are.
    </p>
  `,
  styles: `
    app-segmented-control {
      width: 16rem;
    }
    .hint {
      margin: var(--space-xs) 0 0;
    }
  `,
})
export class CampaignTokenPicturesEditor {
  protected readonly store = inject(BoardStore);
  private readonly commands = inject(CampaignCommands);
  protected readonly sizes: readonly SegmentOption<TokenPixels>[] = TOKEN_PIXELS.map((pixels) => ({
    value: pixels,
    label: `${pixels} × ${pixels}`,
    text: `${pixels} × ${pixels}`,
    title: `At most ${pixels} pixels across${pixels === 256 ? ' (the default)' : ''}`,
  }));
  protected readonly size = computed(() =>
    tokenPictureSize(this.store.board()?.settings?.tokenPictureSize),
  );

  protected set(size: TokenPixels): void {
    this.commands.updateSettings({ tokenPictureSize: size });
  }
}
