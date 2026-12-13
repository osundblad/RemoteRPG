import { Component, inject } from '@angular/core';
import { CampaignImport } from '../core/campaign-import';
import { Icon } from '../ui/icon';

/**
 * The campaign just imported, on the page that imported it (see {@link CampaignImport}): a green banner with its
 * invitation code, which stays until put away with × as the code is there to copy, and a button that opens it.
 */
@Component({
  selector: 'app-imported-campaign',
  imports: [Icon],
  template: `
    @if (importer.imported(); as info) {
      <p class="banner success" role="status">
        <app-icon class="kind" name="check" [size]="16" />
        <span class="text">
          Imported {{ info.sessionName }} as a new campaign, with you as its game master. Players
          join it with code <code>{{ info.joinCode }}</code>.
        </span>
        <button
          type="button"
          class="small"
          [disabled]="importer.opening()"
          (click)="importer.open(info)"
        >
          Open it now
        </button>
        <button
          type="button"
          class="small close"
          aria-label="Dismiss"
          title="Dismiss"
          (click)="importer.dismissImported()"
        >
          <app-icon name="close" [size]="14" />
        </button>
      </p>
    }
  `,
  styles: `
    .banner {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
    }
    .kind {
      flex: none;
      color: var(--success);
    }
    .text {
      flex: 1;
      min-width: 0;
    }
    .close {
      display: inline-flex;
      padding: var(--space-2xs);
    }
  `,
})
export class ImportedCampaign {
  protected readonly importer = inject(CampaignImport);
}
