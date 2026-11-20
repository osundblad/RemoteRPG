import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

/**
 * Experience in a skill as "− value +" (a true minus sign, U+2212, not a hyphen): the buttons ask for one less or one
 * more, and the owner saves the change. The value never goes below 0, so − is off there. The skill (and whose it is)
 * only name the buttons, for screen readers and in their tooltips: where it is used, the skill is already shown. Held
 * experience, which the GM gives and the players do not see yet, is set off in the accent colour.
 */
@Component({
  selector: 'app-experience-stepper',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'xp', '[class.held]': 'held()' },
  template: `
    <button
      type="button"
      class="xp-step"
      [attr.aria-label]="less()"
      [title]="less()"
      [disabled]="value() <= 0"
      (click)="stepped.emit(-1)"
    >
      −
    </button>
    <span
      class="xp-count"
      [attr.aria-label]="(held() ? 'Held experience' : 'Experience') + ' in ' + of()"
      >{{ value() }}</span
    >
    <button
      type="button"
      class="xp-step"
      [attr.aria-label]="more()"
      [title]="more()"
      (click)="stepped.emit(1)"
    >
      +
    </button>
  `,
  styles: `
    :host {
      display: inline-flex;
      flex: none;
      align-items: center;
      gap: var(--space-2xs);
      color: var(--muted);
      font-size: var(--text-xs);
    }
    .xp-count {
      min-width: 1.4rem;
      text-align: center;
      font-variant-numeric: tabular-nums;
    }
    :host(.held) .xp-count {
      color: var(--accent-text);
    }
    .xp-step {
      width: 1.1rem;
      height: 1.1rem;
      padding: 0;
      line-height: 1;
      font-size: var(--text-sm);
    }
  `,
})
export class ExperienceStepper {
  readonly value = input.required<number>();
  readonly skill = input.required<string>();
  /** Whose skill it is, when there are several of the same skill side by side. */
  readonly owner = input<string | null>(null);
  /** The value is experience held by the GM. */
  readonly held = input(false);
  readonly stepped = output<1 | -1>();

  protected readonly of = computed(() => {
    const owner = this.owner();
    return owner ? `${this.skill()} for ${owner}` : this.skill();
  });
  protected readonly what = computed(() => (this.held() ? 'held experience' : 'experience'));
  /** What the − button does, e.g. "Less experience in Dodge for Pip". */
  protected readonly less = computed(() => `Less ${this.what()} in ${this.of()}`);
  /** What the + button does. */
  protected readonly more = computed(() => `More ${this.what()} in ${this.of()}`);
}
