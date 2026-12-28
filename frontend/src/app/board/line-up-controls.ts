import { Component, computed, inject, input } from '@angular/core';
import { BoardActions } from '../pages/board/board-actions';

/**
 * GM: Line up the grid..., the button and then the steps it goes through: click two squares or hexes of the picture,
 * and say how many apart they are.
 */
@Component({
  selector: 'app-line-up-controls',
  template: `
    @if (actions.lineUpState(); as lineUp) {
      <div class="line-up" role="group" aria-label="Line up the grid">
        @if (lineUp.step === 'count') {
          <label class="field"
            >How many {{ cells() }} apart?
            <input
              #steps
              type="number"
              min="1"
              step="1"
              [attr.aria-label]="'How many ' + cells() + ' apart'"
              [value]="lineUpGuess()"
              (keydown.enter)="actions.finishLineUp(steps.valueAsNumber)"
            />
          </label>
          @if (lineUpProblem(); as problem) {
            <p class="problem">{{ problem }}</p>
          }
          <div class="line-up-actions">
            <button type="button" (click)="actions.finishLineUp(steps.valueAsNumber)">
              Line up
            </button>
            <button type="button" (click)="actions.cancelLineUp()">Cancel</button>
          </div>
        } @else {
          <p>
            @if (lineUp.step === 'first') {
              Click the middle of a {{ cell() }} in the picture, near an edge.
            } @else {
              Now click the middle of one far away along a straight line of {{ cells() }}.
            }
          </p>
          @if (lineUpProblem(); as problem) {
            <p class="problem">{{ problem }}</p>
          }
          <div class="line-up-actions">
            <button type="button" (click)="actions.cancelLineUp()">Cancel</button>
          </div>
        }
      </div>
    } @else {
      <button type="button" [title]="lineUpTitle()" (click)="actions.startLineUp()">
        Line up the grid...
      </button>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
    }
    .line-up {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      padding: var(--space-sm);
      border: 1px solid var(--accent);
      border-radius: var(--radius);
    }
    .line-up p {
      margin: 0;
    }
    .line-up-actions {
      display: flex;
      gap: var(--space-xs);
    }
  `,
})
export class LineUpControls {
  protected readonly actions = inject(BoardActions);
  /** Whether the grid is hexes. */
  readonly hexes = input.required<boolean>();

  protected readonly cells = computed(() => (this.hexes() ? 'hexes' : 'squares'));
  protected readonly cell = computed(() => (this.hexes() ? 'hex' : 'square'));
  /** The steps Line up the grid... guessed between the two clicks, for the GM to check. */
  protected readonly lineUpGuess = computed(() => {
    const state = this.actions.lineUpState();
    return state?.step === 'count' ? state.guess : null;
  });
  /** Why the last click or count of Line up the grid... could not be used. */
  protected readonly lineUpProblem = computed(() => {
    const state = this.actions.lineUpState();
    return state && state.step !== 'first' ? state.problem : null;
  });
  protected readonly lineUpTitle = computed(
    () =>
      `Scales and moves the picture so the grid lies on the one drawn in it: click the middles of two ${this.cells()} ` +
      `far apart, then say how many ${this.cells()} apart they are`,
  );
}
