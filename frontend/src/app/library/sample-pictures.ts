import { Component, computed, input, output } from '@angular/core';

/**
 * The group of sample pictures that come with the app, above the image library's own: a heading that says how many
 * there are and folds away the list it is given as its content. Whether it is open is decided outside, as it depends
 * on the search and on what this browser remembers; a fold or unfold by hand is told ({@code openChange}).
 */
@Component({
  selector: 'app-sample-pictures',
  template: `
    <details class="samples" [open]="open()" (toggle)="toggled($event)">
      <summary>
        Samples <span class="hint">that come with RemoteRPG ({{ countText() }})</span>
      </summary>
      <ng-content />
    </details>
  `,
  styles: `
    :host {
      display: block;
      margin-bottom: var(--space-md);
    }
    summary {
      margin-bottom: var(--space-sm);
      cursor: pointer;
      font-weight: 600;
    }
    summary .hint {
      font-weight: normal;
    }
  `,
})
export class SamplePictures {
  /** How many samples are listed. */
  readonly shown = input.required<number>();
  /** How many there are, whatever is searched for. */
  readonly total = input.required<number>();
  readonly open = input.required<boolean>();
  /** Folded or unfolded by hand. */
  readonly openChange = output<boolean>();

  /** "26", or "3 of 26" when a search leaves some out. */
  protected readonly countText = computed(() =>
    this.shown() < this.total() ? `${this.shown()} of ${this.total()}` : `${this.total()}`,
  );

  /** The event comes too when the group is opened from outside, or is there open at first: nobody's choice. */
  protected toggled(event: Event): void {
    const open = (event.target as HTMLDetailsElement).open;
    if (open !== this.open()) {
      this.openChange.emit(open);
    }
  }
}
