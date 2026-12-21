import { afterRenderEffect, Component, ElementRef, input, signal, viewChild } from '@angular/core';
import { ResourceAmount, Weapon, Wound } from '../core/models';
import { amountText, isOverMax } from '../core/resource-amounts';
import { Icon } from '../ui/icon';
import { DescriptionView } from './description-view';
import { IconName, weaponIcon } from '../ui/icons';
import { placeInViewport } from '../ui/viewport';
import { WOUND_ICONS, woundLevel } from './state-badges';
import { ShownState, shownTurnsText } from './token-states';

/** Keeps the popup this far from its anchor beside it (half as far below it), in pixels. */
const GAP = 8;

export interface TipAnchor {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * A popup with a PC's or NPC's name, who controls it, what its light has left while it burns down in in-game time, and
 * its description, the weapons it has on, each with the icon of
 * its type, and their damage and durability when the viewer is told them, then the states it
 * is in, with their icons and the turns they have left, then its wounds, then the resources everyone sees (with none
 * of them, just the name), next to
 * {@link anchor} (viewport pixels): beside it, or below it with {@code placement} 'below'; always inside the window.
 */
@Component({
  selector: 'app-states-tip',
  imports: [DescriptionView, Icon],
  template: `
    <div
      #panel
      class="tip floating"
      role="tooltip"
      popover="manual"
      [style.top.px]="position().top"
      [style.left.px]="position().left"
    >
      @if (label()) {
        <p class="label">{{ label() }}</p>
      }
      @if (owner()) {
        <p class="owner">Controlled by {{ owner() }}</p>
      }
      @if (height()) {
        <p class="height">{{ height() }}</p>
      }
      @if (light()) {
        <p class="light">Light: {{ light() }}</p>
      }
      @if (description()?.trim()) {
        <app-description-view class="description" [text]="description()!" />
      }
      @if (weapons().length) {
        <ul class="plain-list weapons">
          @for (w of weapons(); track $index) {
            <li [class.broken]="w.durability !== null && w.durability <= 0">
              <app-icon [name]="weaponIcon(w.type)" [size]="14" />
              <span class="name">{{ w.name }}</span>
              @if (weaponText(w); as text) {
                <span class="left">{{ text }}</span>
              }
            </li>
          }
        </ul>
      }
      @if (states().length) {
        <ul class="plain-list state-list" [class.after]="weapons().length">
          @for (s of states(); track s.id) {
            <li>
              <app-icon [name]="s.icon" [size]="14" />
              <span class="name">{{ s.name }}</span>
              @if (turnsText(s); as left) {
                <span class="left">{{ left }}</span>
              }
            </li>
          }
        </ul>
      }
      @if (wounds().length) {
        <ul class="plain-list wounds" [class.after]="states().length || weapons().length">
          @for (w of wounds(); track w.name) {
            <li [class.down]="w.down">
              <app-icon [name]="woundIcon(w)" [size]="14" />
              <span class="name">{{ w.name }}</span>
              <span class="left">{{ woundText(w) }}</span>
            </li>
          }
        </ul>
      }
      @if (resources().length) {
        <ul
          class="plain-list resources"
          [class.after]="wounds().length || states().length || weapons().length"
        >
          @for (r of resources(); track r.id) {
            <li [class.over]="isOverMax(r)">
              <app-icon name="pips" [size]="14" />
              <span class="name">{{ r.name }}</span>
              <span class="left">{{ amountText(r) }}</span>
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
    /* A popover, so it lies in the top layer above everything: no z-index needed (it would have no effect). */
    .tip {
      position: fixed;
      inset: auto;
      margin: 0;
      max-width: 16rem;
      padding: var(--space-sm);
      color: var(--text);
      pointer-events: none;
      font-size: var(--text-sm);
    }
    .label {
      margin: 0;
      font-weight: 600;
    }
    .owner {
      margin: 0;
      color: var(--muted);
    }
    .light,
    .height {
      margin: 0;
    }
    .description {
      display: block;
      max-height: 40vh;
      overflow: auto;
      margin-top: 0.3rem;
      padding-top: var(--space-xs);
      border-top: 1px solid var(--border-strong);
    }
    .label + ul,
    .owner + ul,
    .description + ul {
      margin-top: 0.3rem;
    }
    ul {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
    }
    li {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      white-space: nowrap;
    }
    /*
     * The states' own colors, not the app's: their icons in the light purple of states (the badges on the board are
     * purple too), weapons in steel gray, and the turns left in the yellow of the badges' numbers.
     */
    app-icon {
      color: #c9a4ef;
    }
    .weapons app-icon {
      color: #b0bec5;
    }
    .weapons .left {
      color: var(--text);
    }
    .weapons .broken .name {
      color: var(--muted);
      text-decoration: line-through;
    }
    .wounds app-icon {
      color: var(--error);
    }
    .resources app-icon {
      color: var(--muted);
    }
    .resources .left {
      color: var(--text);
    }
    .resources .over .left {
      color: var(--warning);
    }
    .state-list.after,
    .wounds.after,
    .resources.after {
      margin-top: 0.3rem;
      padding-top: var(--space-xs);
      border-top: 1px solid var(--border-strong);
    }
    .wounds .left {
      color: var(--error);
    }
    .wounds .down .name {
      font-weight: 600;
    }
    .left {
      margin-left: auto;
      padding-left: var(--space-sm);
      color: #ffd60a;
      font-size: var(--text-xs);
    }
  `,
})
export class StatesTip {
  readonly states = input.required<readonly ShownState[]>();
  /** The weapons the character has on, listed under the heading, before the states. */
  readonly weapons = input<readonly Weapon[]>([]);
  /** The hurt hit locations (or Total HP), listed after the states. */
  readonly wounds = input<readonly Wound[]>([]);
  /** The resources everyone sees of a PC. */
  readonly resources = input<readonly ResourceAmount[]>([]);
  /** A heading, such as the token's name; empty leaves it out. */
  readonly label = input('');
  /** Who controls the token, said under the heading ("Controlled by Alice"); empty leaves it out. */
  readonly owner = input('');
  /** How high it is, when off the ground ("40 ft above the ground (8 squares)"); '' on it. */
  readonly height = input('');
  /** What the light it carries has left while the in-game time is kept ("8 min left", "burnt out"); '' for none. */
  readonly light = input('');
  /** The token's description (Markdown), shown formatted under the heading; null or blank leaves it out. */
  readonly description = input<string | null>(null);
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
      this.weapons();
      this.wounds();
      this.resources();
      this.description();
      if (!panel.matches?.(':popover-open')) {
        panel.showPopover?.();
      }
      this.position.set(this.place(anchor, placement, panel.offsetWidth, panel.offsetHeight));
    });
  }

  protected readonly weaponIcon = weaponIcon;
  protected readonly amountText = amountText;
  protected readonly isOverMax = isOverMax;

  /** The weapon's damage and durability when the viewer is told them, e.g. "1D8 (9/12)". */
  protected weaponText(w: Weapon): string {
    const durability =
      w.durability !== null && w.durabilityMax !== null
        ? `${w.durability}/${w.durabilityMax}`
        : null;
    if (w.damage && durability) {
      return `${w.damage} (${durability})`;
    }
    return w.damage ?? durability ?? '';
  }

  protected woundIcon(w: Wound): IconName {
    return WOUND_ICONS[woundLevel(w)];
  }

  protected woundText(w: Wound): string {
    const hp = w.currentHp !== null && w.maxHp !== null ? `${w.currentHp}/${w.maxHp} HP` : null;
    const level = woundLevel(w);
    if (level === 'DOWN' || level === 'HEAVY') {
      const text = level === 'DOWN' ? 'Disabled' : 'Heavily wounded';
      return hp ? `${text} (${hp})` : text;
    }
    return hp ?? 'Wounded';
  }

  /** The turns a state has left, and on whose turns when another's; null when it lasts until cleared. */
  protected turnsText(state: ShownState): string | null {
    return shownTurnsText(state);
  }

  /**
   * Below the anchor (or above it when there is no room), lined up with its right edge; or beside it, to its right (or
   * its left), level with its middle. Always inside the window.
   */
  private place(
    anchor: TipAnchor,
    placement: 'side' | 'below',
    width: number,
    height: number,
  ): { top: number; left: number } {
    if (placement === 'below') {
      return placeInViewport(
        { width, height },
        {
          left: anchor.right - width,
          top: { after: anchor.bottom + GAP / 2, before: anchor.top - height - GAP / 2 },
        },
      );
    }
    return placeInViewport(
      { width, height },
      {
        left: { after: anchor.right + GAP, before: anchor.left - width - GAP },
        top: (anchor.top + anchor.bottom) / 2 - height / 2,
      },
    );
  }
}
