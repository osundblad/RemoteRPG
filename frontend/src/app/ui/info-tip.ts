import { Component, input } from '@angular/core';
import { Icon } from './icon';

/**
 * A small info icon that shows its content as a tooltip on hover or keyboard focus.
 *
 * Usage: {@code <app-info-tip tipId="door-info" label="About doors">How doors work.</app-info-tip>}. Point a control's
 * {@code aria-describedby} at {@code tipId} to have the text read out with it.
 */
@Component({
  selector: 'app-info-tip',
  imports: [Icon],
  host: { tabindex: '0', '[attr.aria-label]': 'label()' },
  template: `<app-icon name="info" [size]="14" /><span class="tooltip" [id]="tipId()" role="tooltip"
      ><ng-content
    /></span>`,
  styles: `
    :host {
      position: relative;
      display: inline-flex;
      vertical-align: middle;
      margin-left: 0.2rem;
      color: var(--muted);
      cursor: help;
      outline: none;
    }

    :host(:hover),
    :host(:focus-visible) {
      color: inherit;
    }

    .tooltip {
      position: absolute;
      left: -0.5rem;
      bottom: calc(100% + 0.4rem);
      width: max-content;
      max-width: 16rem;
      padding: 0.35rem 0.55rem;
      font-size: 0.8rem;
      line-height: 1.3;
      color: #fff;
      background: #111318;
      border: 1px solid #ffffff22;
      border-radius: 6px;
      box-shadow: 0 4px 14px #00000080;
      pointer-events: none;
      opacity: 0;
      visibility: hidden;
      transition: opacity 0.12s;
      z-index: 1;
    }

    :host(:hover) .tooltip,
    :host(:focus-visible) .tooltip {
      opacity: 1;
      visibility: visible;
    }
  `,
})
export class InfoTip {
  /** The tooltip's element id, for {@code aria-describedby}. */
  readonly tipId = input.required<string>();
  /** Accessible name of the icon. */
  readonly label = input.required<string>();
}
