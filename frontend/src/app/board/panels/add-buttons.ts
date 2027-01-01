import { Component, input, output } from '@angular/core';
import { NewTokenMode, TokenType } from '../../core/models';
import { FileButton } from '../../ui/file-button';
import { Icon } from '../../ui/icon';

/**
 * The ways to add PCs and NPCs, to the map shown or to a party of a travel map: a new one of either type, those of other
 * maps (GM), or one from a sheet file. The button whose form is open stays pressed.
 */
@Component({
  selector: 'app-add-buttons',
  imports: [FileButton, Icon],
  host: { role: 'group', 'aria-label': 'New token' },
  template: `
    @for (type of types(); track type) {
      <button
        type="button"
        class="small"
        [attr.aria-label]="'New ' + type"
        [class.active]="active() === type"
        [attr.aria-pressed]="active() === type"
        [title]="type === 'PC' ? 'Add a player character' : 'Add an NPC or monster'"
        (click)="picked.emit(type)"
      >
        + <app-icon [name]="type === 'PC' ? 'pc' : 'npc'" [size]="14" /> {{ type }}
      </button>
    }
    @if (offerCopy()) {
      <button
        type="button"
        class="small"
        aria-label="Copy from map"
        [class.active]="active() === 'COPY'"
        [attr.aria-pressed]="active() === 'COPY'"
        [disabled]="!canCopy()"
        [title]="canCopy() ? copyTitle() : 'There are no tokens on other maps to copy'"
        (click)="picked.emit('COPY')"
      >
        + <app-icon name="map" [size]="14" /> From map
      </button>
    }
    <button
      type="button"
      class="small"
      appFileButton
      accept=".yaml,.yml,application/yaml,text/yaml"
      fileInputName="sheetFile"
      aria-label="Import from sheet file"
      [class.active]="active() === 'IMPORT'"
      [attr.aria-pressed]="active() === 'IMPORT'"
      title="Add a PC or NPC from a sheet file (YAML), with the type, name and stats in it"
      (picked)="fileChosen($event)"
    >
      + <app-icon name="import" [size]="14" /> From file
    </button>
  `,
  styles: `
    :host {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-sm);
    }
    button {
      flex: 1 1 auto;
      white-space: nowrap;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-xs);
    }
  `,
})
export class AddButtons {
  /** The types the viewer may add here. */
  readonly types = input.required<readonly TokenType[]>();
  /** Shows From map (GM); it is grayed out unless {@link canCopy}. */
  readonly offerCopy = input(false);
  readonly canCopy = input(false);
  readonly copyTitle = input('Copy tokens from other maps onto this one');
  /** The button whose form is open; pressing it again closes the form. */
  readonly active = input<NewTokenMode | null>(null);
  readonly picked = output<NewTokenMode>();
  /** A sheet file to add a PC or NPC from. */
  readonly filePicked = output<File>();

  protected fileChosen(files: File[]): void {
    const [file] = files;
    if (file) {
      this.filePicked.emit(file);
    }
  }
}
