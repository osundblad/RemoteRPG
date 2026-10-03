import { Component, ElementRef, input, output, signal, viewChild } from '@angular/core';
import { MapInfo } from '../core/models';

/**
 * Tabs for switching between the maps of the campaign. The game master also gets a checkbox per tab that shows
 * or hides the map for the players, a plus button for new maps, a delete button, and double-click renames.
 */
@Component({
  selector: 'app-map-tabs',
  template: `
    <div class="tabs" role="tablist" aria-label="Maps">
      @for (map of maps(); track map.id) {
        <div
          class="tab"
          role="presentation"
          [class.active]="map.id === activeId()"
          [class.hidden-map]="isGm() && !map.revealed"
        >
          @if (isGm()) {
            <input
              type="checkbox"
              class="reveal"
              [checked]="map.revealed"
              [attr.aria-label]="'Show ' + map.name + ' to players'"
              title="Visible to players"
              (change)="revealedChange.emit({ id: map.id, revealed: checked($event) })"
            />
          }
          @if (editing() === map.id) {
            <input
              #rename
              class="rename"
              type="text"
              maxlength="50"
              [value]="map.name"
              [attr.aria-label]="'Name of ' + map.name"
              (keydown.enter)="commitRename(map, rename.value)"
              (keydown.escape)="editing.set(null)"
              (blur)="commitRename(map, rename.value)"
            />
          } @else {
            <button
              type="button"
              class="name"
              role="tab"
              [attr.aria-selected]="map.id === activeId()"
              [title]="isGm() ? 'Double-click to rename' : map.name"
              (click)="selected.emit(map.id)"
              (dblclick)="startRename(map)"
            >
              {{ map.name }}
            </button>
          }
          @if (isGm() && maps().length > 1) {
            <button
              type="button"
              class="close"
              [attr.aria-label]="'Delete ' + map.name"
              title="Delete map"
              (click)="removeRequested.emit(map)"
            >
              &times;
            </button>
          }
        </div>
      }
      @if (isGm()) {
        <button
          type="button"
          class="add"
          aria-label="Add map"
          title="Add map"
          (click)="added.emit()"
        >
          +
        </button>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
      background: var(--bg);
      padding: 0.35rem 0.75rem 0;
      border-bottom: 1px solid #ffffff14;
    }
    .tabs {
      display: flex;
      align-items: flex-end;
      gap: 0.25rem;
      overflow-x: auto;
    }
    .tab {
      display: flex;
      align-items: center;
      gap: 0.35rem;
      padding: 0.25rem 0.5rem;
      background: var(--panel);
      border: 1px solid #ffffff14;
      border-bottom: none;
      border-radius: 8px 8px 0 0;
      color: var(--muted);
      white-space: nowrap;
    }
    .tab.active {
      background: #2f323d;
      color: var(--text);
      box-shadow: inset 0 -2px 0 var(--accent);
    }
    .tab.hidden-map .name {
      font-style: italic;
      opacity: 0.7;
    }
    .name,
    .close,
    .add {
      background: none;
      border: none;
      padding: 0.15rem 0.3rem;
      color: inherit;
    }
    .close {
      opacity: 0.6;
    }
    .close:hover:not(:disabled) {
      opacity: 1;
      color: #ff6b6b;
    }
    .add {
      font-size: 1.2rem;
      line-height: 1;
      align-self: center;
    }
    .reveal {
      margin: 0;
      padding: 0;
      width: 1rem;
      height: 1rem;
    }
    .rename {
      padding: 0.1rem 0.3rem;
      width: 9rem;
    }
  `,
})
export class MapTabs {
  readonly maps = input.required<readonly MapInfo[]>();
  readonly activeId = input<string | null>(null);
  readonly isGm = input(false);

  readonly selected = output<string>();
  readonly revealedChange = output<{ id: string; revealed: boolean }>();
  readonly added = output<void>();
  readonly renamed = output<{ id: string; name: string }>();
  readonly removeRequested = output<MapInfo>();

  protected readonly editing = signal<string | null>(null);
  private readonly renameInput = viewChild<ElementRef<HTMLInputElement>>('rename');

  protected checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  protected startRename(map: MapInfo): void {
    if (!this.isGm()) {
      return;
    }
    this.editing.set(map.id);
    // The input only exists after the next render.
    setTimeout(() => {
      const input = this.renameInput()?.nativeElement;
      input?.focus();
      input?.select();
    });
  }

  protected commitRename(map: MapInfo, value: string): void {
    if (this.editing() !== map.id) {
      return; // Enter already committed; the blur that follows removing the input is ignored
    }
    this.editing.set(null);
    const name = value.trim();
    if (name && name !== map.name) {
      this.renamed.emit({ id: map.id, name });
    }
  }
}
