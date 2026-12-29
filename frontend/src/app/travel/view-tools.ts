import { booleanAttribute, Component, computed, inject, input, model, output } from '@angular/core';
import { Tool } from '../board/pixi-board';
import { keyLabel, SettingsService } from '../core/settings.service';
import { Icon } from '../ui/icon';

/**
 * The first row of a travel map's Travel and Paint sections, in the place of the other maps' Play: the hand that moves
 * the map about (in Travel it picks hexes too), the ruler and Fit view.
 */
@Component({
  selector: 'app-view-tools',
  imports: [Icon],
  template: `
    <div class="tools" role="group" aria-label="View">
      <button
        type="button"
        class="icon"
        [attr.aria-label]="painting() ? 'Pan' : 'Travel'"
        [attr.aria-pressed]="tool() === 'select'"
        [class.active]="tool() === 'select'"
        [title]="
          painting()
            ? 'Pan: drag to move the map about. So does the right mouse button, with any tool.'
            : 'Travel: click a hex to read about it and to choose where the party goes. Drag to move the map about.'
        "
        (click)="tool.set('select')"
      >
        <app-icon [name]="painting() ? 'hand' : 'compass'" />
      </button>
      <button
        type="button"
        class="icon"
        aria-label="Ruler"
        [attr.aria-pressed]="tool() === 'ruler'"
        [class.active]="tool() === 'ruler'"
        [title]="rulerTitle()"
        (click)="tool.set('ruler')"
      >
        <app-icon name="ruler" />
      </button>
      <button
        type="button"
        class="icon"
        aria-label="Fit view"
        title="Fit view: center the whole map in the window"
        (click)="fitView.emit()"
      >
        <app-icon name="fit-view" />
      </button>
    </div>
  `,
  styles: `
    :host {
      display: contents;
    }
    .tools {
      display: flex;
      gap: var(--space-xs);
    }
    .tools button {
      flex: 1 1 0;
      min-width: 0;
      padding-inline: 0;
      display: flex;
      align-items: center;
      justify-content: center;
    }
  `,
})
export class ViewTools {
  readonly tool = model.required<Tool>();
  /** Whether the row is Paint's, where a click picks no hex. */
  readonly painting = input(false, { transform: booleanAttribute });
  readonly fitView = output<void>();
  private readonly settings = inject(SettingsService);

  protected readonly rulerTitle = computed(() => {
    const key = this.settings.shortcuts().ruler;
    return [
      `Ruler${key ? ` (${keyLabel(key)})` : ''}: drag to measure, from the middle of one hex to another;`,
      'hold Alt to measure freely.',
      key ? `Hold ${keyLabel(key)} and drag to measure with any tool.` : '',
      'Escape takes the measure away.',
    ]
      .filter(Boolean)
      .join(' ');
  });
}
