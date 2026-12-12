import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AdminApiService } from '../../core/admin-api.service';
import { BoardStore } from '../../core/board.store';
import { PicturesSummary } from '../../core/models';
import { fileSize } from '../../ui/file-size';

/**
 * The Campaign page's way to the campaign's Pictures page, under Files: how many pictures the campaign has, how many
 * nothing shows, and the bytes they take up, then Manage pictures. Without the numbers (still loading, or not to be
 * had) it says what the pictures are and leads there all the same.
 */
@Component({
  selector: 'app-campaign-pictures-link',
  imports: [RouterLink],
  template: `
    <p class="hint shared">
      What the maps, tokens, objects, floors and handouts show{{ counts() }}. See where each is
      used, and delete those nothing shows.
    </p>
    @if (campaignId(); as id) {
      <a class="button" [routerLink]="['/admin/pictures', id]" [queryParams]="{ from: 'campaign' }"
        >Manage pictures</a
      >
    }
  `,
  styles: `
    .shared {
      margin: 0 0 var(--space-sm);
    }
  `,
})
export class CampaignPicturesLink {
  private readonly adminApi = inject(AdminApiService);
  private readonly store = inject(BoardStore);

  protected readonly campaignId = computed(() => this.store.me()?.sessionId ?? null);
  /** The campaign's picture, uploaded on the same page: the numbers are asked for again when it changes. */
  private readonly campaignPicture = computed(
    () => this.store.board()?.settings.campaignImageId ?? null,
  );
  private readonly summary = signal<PicturesSummary | null>(null);

  /** ": 37 pictures, 12 unused, 84 MB", or nothing until the numbers are known. */
  protected readonly counts = computed(() => {
    const summary = this.summary();
    if (!summary) {
      return '';
    }
    const pictures = `${summary.count} ${summary.count === 1 ? 'picture' : 'pictures'}`;
    return `: ${pictures}, ${summary.unused} unused, ${fileSize(summary.bytes)}`;
  });

  constructor() {
    effect(() => {
      const id = this.campaignId();
      this.campaignPicture();
      untracked(() => {
        if (id) {
          void firstValueFrom(this.adminApi.picturesSummary(id)).then(
            (summary) => {
              if (this.campaignId() === id) {
                this.summary.set(summary);
              }
            },
            () => this.summary.set(null), // the link works without the numbers
          );
        } else {
          this.summary.set(null);
        }
      });
    });
  }
}
