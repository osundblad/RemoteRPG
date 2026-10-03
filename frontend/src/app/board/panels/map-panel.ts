import { Component, input, output } from '@angular/core';

/** Uploads the background picture of the map being shown. */
@Component({
  selector: 'app-map-panel',
  template: `
    @if (mapName()) {
      <p class="hint">Background of {{ mapName() }}</p>
    }
    <input
      type="file"
      accept="image/png,image/jpeg,image/gif,image/webp"
      (change)="onFile($event)"
    />
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
    }
  `,
})
export class MapPanel {
  readonly mapName = input('');
  readonly mapChosen = output<File>();

  protected onFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) {
      this.mapChosen.emit(file);
    }
    input.value = '';
  }
}
