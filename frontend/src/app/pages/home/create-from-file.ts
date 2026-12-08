import { Component, inject, input } from '@angular/core';
import { CampaignImport } from '../../core/campaign-import';
import { FileButton } from '../../ui/file-button';
import { Icon } from '../../ui/icon';

/**
 * The Game Master tools' other way to start a game, under Create game: a new campaign from a file, either a campaign
 * file (what Download campaign makes) or a Universal VTT map, which becomes its first map. The server tells the two
 * apart, as a ZIP archive may be either. The campaign opens as soon as it is made, as a created one does.
 */
@Component({
  selector: 'app-create-from-file',
  providers: [CampaignImport],
  imports: [FileButton, Icon],
  template: `
    <button
      type="button"
      class="small"
      appFileButton
      accept=".zip,application/zip,.dd2vtt,.df2vtt,.uvtt"
      fileInputName="campaignFile"
      [disabled]="disabled() || importer.importing() || importer.opening()"
      title="A new campaign from a campaign file or a Universal VTT map"
      (picked)="createFrom($event[0])"
    >
      <app-icon name="import" [size]="16" />
      {{ importer.importing() ? 'Importing...' : 'Create from file...' }}
    </button>
    <p class="hint">
      A campaign file from Download campaign, or a Universal VTT map (.dd2vtt, .df2vtt, .uvtt).
    </p>
    @if (importer.error(); as message) {
      <p
        class="problem"
        role="alert"
        [class.fading-away]="importer.problem.fading()"
        (mouseenter)="importer.problem.hold()"
        (mouseleave)="importer.problem.release()"
      >
        {{ message }}
      </p>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: var(--space-sm);
    }
    p {
      margin: 0;
    }
  `,
})
export class CreateFromFile {
  /** While the page is busy otherwise, such as creating a game. */
  readonly disabled = input(false);

  protected readonly importer = inject(CampaignImport);

  /** Makes the campaign and opens it as its game master. */
  protected async createFrom(file: File): Promise<void> {
    if (await this.importer.importFile(file)) {
      const made = this.importer.imported();
      if (made) {
        await this.importer.open(made);
      }
    }
  }
}
