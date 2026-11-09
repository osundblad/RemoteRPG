import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { ICONS, IconDef, IconName, IconPath } from './icons';

/**
 * Renders one of the shared {@link ICONS} by name, as an inline SVG. Keeping icons inline (rather than as image files)
 * means they inherit the surrounding text colour through {@code currentColor} and react to CSS such as {@code :hover}
 * and {@code :disabled}; this component only removes the per-use markup duplication.
 *
 * Usage: {@code <app-icon name="eraser" />} or {@code <app-icon name="trash" [size]="16" />}. The button (or other
 * host) keeps its own {@code aria-label}/{@code title}; the icon itself is {@code aria-hidden}.
 */
@Component({
  selector: 'app-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg
      [attr.viewBox]="def().viewBox ?? '0 0 24 24'"
      [attr.width]="size()"
      [attr.height]="size()"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      @for (p of paths(); track $index) {
        <path
          [attr.d]="p.d"
          [attr.stroke]="p.stroke ?? null"
          [attr.fill]="p.fill ?? null"
          [attr.stroke-dasharray]="p.dash ?? null"
          [attr.stroke-width]="p.width ?? null"
          [attr.stroke-opacity]="p.opacity ?? null"
          [attr.transform]="p.transform ?? null"
        />
      }
      @for (c of def().circles ?? []; track $index) {
        <circle [attr.cx]="c.cx" [attr.cy]="c.cy" [attr.r]="c.r" [attr.fill]="c.fill ?? null" />
      }
      @for (l of def().lines ?? []; track $index) {
        <line [attr.x1]="l.x1" [attr.y1]="l.y1" [attr.x2]="l.x2" [attr.y2]="l.y2" />
      }
    </svg>
  `,
  styles: `
    :host {
      display: inline-flex;
      line-height: 0;
    }
  `,
})
export class Icon {
  readonly name = input.required<IconName>();
  readonly size = input(18);

  protected readonly def = computed<IconDef>(() => ICONS[this.name()]);

  /** Paths normalised to objects, so a bare string shorthand and the full form render the same way. */
  protected readonly paths = computed<IconPath[]>(() =>
    (this.def().paths ?? []).map((p) => (typeof p === 'string' ? { d: p } : p)),
  );
}
