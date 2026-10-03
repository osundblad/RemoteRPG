import { Component, output } from '@angular/core';

@Component({
  selector: 'app-map-panel',
  template: `
    <input
      type="file"
      accept="image/png,image/jpeg,image/gif,image/webp"
      (change)="onFile($event)"
    />
  `,
})
export class MapPanel {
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
