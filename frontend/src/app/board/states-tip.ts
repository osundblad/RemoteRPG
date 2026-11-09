import { afterRenderEffect, Component, ElementRef, input, signal, viewChild } from '@angular/core';
import { Wound } from '../core/models';
import { Icon } from '../ui/icon';
import { ShownState, turnsLeftText } from './token-states';

/** Keeps the popup this far from its anchor and the window edges, in pixels. */
const MARGIN = 8;

export interface TipAnchor {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * A popup with a PC's or NPC's name and who controls it, the states it is in, with their icons and the turns they have
 * left, then its wounds (with neither, just the name), next to
 * {@link anchor} (viewport pixels): beside it, or below it with {@code placement} 'below'; always inside the window.
 */
@Component({
  selector: 'app-states-tip',
  imports: [Icon],
  template: `
    <div
      #panel
      class="tip"
      role="tooltip"
      popover="manual"
      [style.top.px]="position().top"
      [style.left.px]="position().left"
    >
      @if (label()) {
        <p class="label">
          <span>{{ label() }}</span>
          @if (owner()) {
            <span class="owner">[{{ owner() }}]</span>
          }
        </p>
      }
      @if (states().length) {
        <ul>
          @for (s of states(); track s.id) {
            <li>
              <app-icon [name]="s.icon" [size]="14" />
              <span class="name">{{ s.name }}</span>
              @if (s.turnsLeft !== null) {
                <span class="left">{{ turnsText(s.turnsLeft) }}</span>
              }
            </li>
          }
        </ul>
      }
      @if (wounds().length) {
        <ul class="wounds" [class.after]="states().length">
          @for (w of wounds(); track w.name) {
            <li [class.down]="w.down">
              <app-icon [name]="w.down ? 'blood-drop-full' : 'state-bleeding'" [size]="14" />
              <span class="name">{{ w.name }}</span>
              <span class="left">{{ woundText(w) }}</span>
            </li>
          }
        </ul>
      }
    </div>
  `,
  styles: `
    :host {
      display: contents;
    }
    .tip {
      position: fixed;
      inset: auto;
      margin: 0;
      z-index: 50;
      max-width: 16rem;
      padding: 0.4rem 0.6rem;
      color: var(--text);
      background: var(--panel);
      border: 1px solid #555;
      border-radius: 6px;
      box-shadow: 0 4px 16px #0008;
      pointer-events: none;
      font-size: 0.85rem;
    }
    .label {
      display: flex;
      gap: 1rem;
      margin: 0;
      font-weight: 600;
    }
    .label .owner {
      margin-left: auto;
      font-weight: normal;
      color: var(--muted);
      white-space: nowrap;
    }
    .label + ul {
      margin-top: 0.3rem;
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 0.2rem;
    }
    li {
      display: flex;
      align-items: center;
      gap: 0.4rem;
      white-space: nowrap;
    }
    app-icon {
      color: #c9a4ef;
    }
    .wounds app-icon {
      color: #ff8a80;
    }
    .wounds.after {
      margin-top: 0.3rem;
      padding-top: 0.3rem;
      border-top: 1px solid #555;
    }
    .wounds .left {
      color: #ff8a80;
    }
    .wounds .down .name {
      font-weight: 600;
    }
    .left {
      margin-left: auto;
      padding-left: 0.6rem;
      color: #ffd60a;
      font-size: 0.75rem;
    }
  `,
})
export class StatesTip {
  readonly states = input.required<readonly ShownState[]>();
  /** The hurt hit locations (or Total HP), listed after the states. */
  readonly wounds = input<readonly Wound[]>([]);
  /** A heading, such as the token's name; empty leaves it out. */
  readonly label = input('');
  /** Who controls the token, in brackets at the right of the heading; empty leaves it out. */
  readonly owner = input('');
  readonly anchor = input.required<TipAnchor>();
  readonly placement = input<'side' | 'below'>('side');

  protected readonly position = signal({ top: 0, left: 0 });
  private readonly panel = viewChild.required<ElementRef<HTMLElement>>('panel');

  constructor() {
    afterRenderEffect(() => {
      const panel = this.panel().nativeElement as HTMLElement & { showPopover?: () => void };
      const anchor = this.anchor();
      const placement = this.placement();
      this.states();
      this.wounds();
      if (!panel.matches?.(':popover-open')) {
        panel.showPopover?.();
      }
      this.position.set(this.place(anchor, placement, panel.offsetWidth, panel.offsetHeight));
    });
  }

  protected woundText(w: Wound): string {
    const hp = w.currentHp !== null && w.maxHp !== null ? `${w.currentHp}/${w.maxHp} HP` : null;
    if (w.down) {
      return hp ? `Disabled (${hp})` : 'Disabled';
    }
    return hp ?? 'Wounded';
  }

  protected turnsText(turns: number): string {
    return turnsLeftText(turns);
  }

  private place(
    anchor: TipAnchor,
    placement: 'side' | 'below',
    width: number,
    height: number,
  ): { top: number; left: number } {
    const maxLeft = window.innerWidth - width - MARGIN;
    const maxTop = window.innerHeight - height - MARGIN;
    if (placement === 'below') {
      const below = anchor.bottom + MARGIN / 2;
      const top = below <= maxTop ? below : anchor.top - height - MARGIN / 2;
      return {
        top: Math.max(MARGIN, top),
        left: Math.max(MARGIN, Math.min(anchor.right - width, maxLeft)),
      };
    }
    const right = anchor.right + MARGIN;
    const left = right <= maxLeft ? right : anchor.left - width - MARGIN;
    const middle = (anchor.top + anchor.bottom) / 2 - height / 2;
    return {
      top: Math.max(MARGIN, Math.min(middle, maxTop)),
      left: Math.max(MARGIN, left),
    };
  }
}
