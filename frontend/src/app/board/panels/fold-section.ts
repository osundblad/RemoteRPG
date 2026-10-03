import { Component, computed, inject, input } from '@angular/core';
import { FoldStateService } from '../../core/fold-state.service';

/** A titled section of the side panel that can be folded; its state is remembered. */
@Component({
  selector: 'app-fold-section',
  template: `
    <details class="fold" [open]="open()" (toggle)="onToggle($event)">
      <summary>{{ heading() }}</summary>
      <div class="fold-body"><ng-content /></div>
    </details>
  `,
  styles: `
    .fold {
      border-bottom: 1px solid #ffffff18;
      padding-bottom: 0.5rem;
    }
    summary {
      cursor: pointer;
      font-weight: 600;
      font-size: 0.95rem;
      padding: 0.25rem 0;
      user-select: none;
    }
    summary:hover {
      color: var(--accent);
    }
    .fold-body {
      padding-top: 0.4rem;
    }
  `,
})
export class FoldSection {
  readonly heading = input.required<string>();

  private readonly folds = inject(FoldStateService);
  protected readonly open = computed(() => this.folds.isOpen(this.heading()));

  protected onToggle(event: Event): void {
    this.folds.setOpen(this.heading(), (event.target as HTMLDetailsElement).open);
  }
}
