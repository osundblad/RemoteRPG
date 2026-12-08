import { Component, input, output } from '@angular/core';
import { Icon } from '../../ui/icon';
import { IconName } from '../../ui/icons';

/**
 * What is chosen in the sheet designer and what can be done with it, at the top of the properties while something is
 * chosen: the component's icon and name (or how many are chosen), then Group in box, Ungroup, Duplicate and Delete as
 * icons, each off with its tooltip saying why when it does not apply. The page does the work, as for the same keys.
 */
@Component({
  selector: 'app-selection-bar',
  imports: [Icon],
  host: { role: 'toolbar', 'aria-label': 'The chosen components' },
  template: `
    <span class="name">
      @if (count() === 1) {
        <app-icon [name]="icon()" [size]="16" />
        <span [title]="name()">{{ name() }}</span>
      } @else {
        <span>{{ count() }} components</span>
      }
    </span>
    <span class="actions">
      <button
        type="button"
        class="icon"
        aria-label="Group in box"
        [disabled]="!canGroup()"
        [title]="groupTitle()"
        (click)="group.emit()"
      >
        <app-icon name="group" [size]="16" />
      </button>
      <button
        type="button"
        class="icon"
        aria-label="Ungroup"
        [disabled]="!canUngroup()"
        [title]="
          canUngroup()
            ? 'Put what is in the box in its place (Ctrl+Shift+G)'
            : 'Only a box can be ungrouped: choose one'
        "
        (click)="ungroup.emit()"
      >
        <app-icon name="ungroup" [size]="16" />
      </button>
      <button
        type="button"
        class="icon"
        aria-label="Duplicate"
        [disabled]="!canDuplicate()"
        [title]="duplicateTitle()"
        (click)="duplicate.emit()"
      >
        <app-icon name="duplicate" [size]="16" />
      </button>
      <button
        type="button"
        class="icon trash"
        aria-label="Delete"
        [disabled]="!canRemove()"
        [title]="removeTitle()"
        (click)="remove.emit()"
      >
        <app-icon name="trash" [size]="16" />
      </button>
    </span>
  `,
  styles: `
    :host {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-xs);
      margin-bottom: var(--space-sm);
      padding: var(--space-xs) var(--space-xs) var(--space-xs) var(--space-sm);
      border-radius: var(--radius-sm);
      background: var(--tint);
    }
    .name {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
      min-width: 0;
      font-weight: 600;
    }
    .name span {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .actions {
      display: flex;
      flex: 0 0 auto;
    }
  `,
})
export class SelectionBar {
  /** How many components are chosen. */
  readonly count = input.required<number>();
  /** The one chosen component's name and icon, as the outline shows them. */
  readonly name = input('');
  readonly icon = input<IconName>('sheet');
  readonly canGroup = input(false);
  readonly canUngroup = input(false);
  readonly canDuplicate = input(false);
  readonly canRemove = input(false);
  /** What each does, or why it is off, which the page knows. */
  readonly groupTitle = input('');
  readonly duplicateTitle = input('');
  readonly removeTitle = input('');
  readonly group = output<void>();
  readonly ungroup = output<void>();
  readonly duplicate = output<void>();
  readonly remove = output<void>();
}
