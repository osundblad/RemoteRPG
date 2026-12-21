import {
  afterNextRender,
  Component,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { Icon } from './icon';
import { placeInViewport } from './viewport';

/** How long the pointer rests on the icon before its bubble shows, in milliseconds. */
export const INFO_TIP_HOVER_MS = 400;
/** How long a bubble shown on hover stays once the pointer leaves, so it can cross the gap to the bubble. */
export const INFO_TIP_LEAVE_MS = 200;
/** Pixels between the icon and its bubble. */
const GAP = 6;

/** The bubble: a popover, where the browser has the Popover API (the tests' page has not). */
type PopoverElement = HTMLElement & { showPopover?: () => void; hidePopover?: () => void };

/** The one bubble shown in the whole app; showing another closes it. */
const shown: { tip: InfoTip | null } = { tip: null };

/**
 * A small info icon that shows its text in a bubble: at once when it is clicked, tapped or pressed (Enter or Space),
 * and after a moment of resting the pointer on it. A click leaves the bubble until the icon is clicked again,
 * something else is clicked or tapped (which still does what it does), Escape or Tab is pressed, or the page
 * scrolls; one shown on hover goes once the pointer leaves the icon and the bubble. A click on it never reaches what
 * it lies in, so one in a label does not change the label's control, nor one in a summary open its fold.
 *
 * Usage: {@code <app-info-tip tipId="door-info" label="About doors" text="How doors work." />}. Point a control's
 * {@code aria-describedby} at {@code tipId} to have the text read out with it.
 */
@Component({
  selector: 'app-info-tip',
  imports: [Icon],
  host: {
    tabindex: '0',
    role: 'button',
    '[attr.aria-label]': 'label()',
    '[attr.aria-describedby]': 'tipId()',
    '[attr.aria-expanded]': 'open()',
    '[class.open]': 'open()',
    '(click)': 'clicked($event)',
    '(keydown)': 'key($event)',
    '(pointerenter)': 'pointerEntered($event)',
    '(pointerleave)': 'pointerLeft()',
  },
  template: `<app-icon name="info" [size]="14" /><span class="description" [id]="tipId()">{{
      text()
    }}</span>
    <span
      #bubble
      class="info-bubble floating"
      popover="manual"
      aria-hidden="true"
      [hidden]="!open()"
      [style.top.px]="position().top"
      [style.left.px]="position().left"
      (pointerenter)="stay()"
      (pointerleave)="pointerLeft()"
      >{{ text() }}</span
    >`,
  styles: `
    :host {
      position: relative;
      display: inline-flex;
      vertical-align: middle;
      margin-left: 0.2rem;
      color: var(--muted);
      cursor: pointer;
    }

    /* A larger place to click or tap than the small icon: 24 by 24 pixels. */
    :host::before {
      content: '';
      position: absolute;
      inset: -5px;
    }

    :host(:hover),
    :host(:focus-visible) {
      color: inherit;
    }

    :host(.open) {
      color: var(--accent-text);
    }

    .description {
      display: none;
    }

    /* A popover, in the top layer above everything (a panel that scrolls does not cut it off), placed by the code. */
    .info-bubble {
      position: fixed;
      inset: auto;
      margin: 0;
      max-width: 19rem;
      padding: var(--space-xs) var(--space-sm);
      color: var(--text);
      font-size: var(--text-sm);
      font-weight: normal;
      line-height: 1.4;
      text-align: left;
      text-transform: none;
      letter-spacing: normal;
      white-space: normal;
      cursor: auto;
    }

    .info-bubble[hidden] {
      display: none;
    }
  `,
})
export class InfoTip {
  /** The description's element id, for {@code aria-describedby}. */
  readonly tipId = input.required<string>();
  /** Accessible name of the icon. */
  readonly label = input.required<string>();
  readonly text = input.required<string>();

  /** Whether the bubble is shown. */
  readonly open = signal(false);
  /** Whether it was shown by a click (or a key), so it stays when the pointer leaves. */
  private pinned = false;
  /** Where the bubble lies in the window, in pixels. */
  protected readonly position = signal({ top: 0, left: 0 });

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);
  private readonly bubble = viewChild.required<ElementRef<PopoverElement>>('bubble');
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Whether the bubble is in the top layer now. */
  private popped = false;

  constructor() {
    // Only a shown bubble listens to the page: a press outside it or a scroll puts it away.
    effect((onCleanup) => {
      if (!this.open()) {
        return;
      }
      const onPress = (event: PointerEvent) => {
        if (!this.host.contains(event.target as Node)) {
          this.close();
        }
      };
      const onScroll = (event: Event) => {
        // The bubble's own scrolling keeps it; the page's (whose target may be the window, no node) does not.
        const target = event.target;
        if (!(target instanceof Node && this.bubble().nativeElement.contains(target))) {
          this.close();
        }
      };
      const onResize = () => this.close();
      document.addEventListener('pointerdown', onPress, true);
      window.addEventListener('scroll', onScroll, true);
      window.addEventListener('resize', onResize);
      onCleanup(() => {
        document.removeEventListener('pointerdown', onPress, true);
        window.removeEventListener('scroll', onScroll, true);
        window.removeEventListener('resize', onResize);
        this.unpop();
      });
    });
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(this.timer);
      if (shown.tip === this) {
        shown.tip = null;
      }
    });
  }

  /**
   * A click on the icon shows its bubble to stay (one shown on hover stays from then on), or puts it away; one on the
   * bubble only stays there. Neither reaches a label or summary the icon lies in.
   */
  protected clicked(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    if (this.bubble().nativeElement.contains(event.target as Node)) {
      return;
    }
    if (this.open() && this.pinned) {
      this.close();
    } else {
      this.show(true);
    }
  }

  protected key(event: KeyboardEvent): void {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault(); // Space would scroll the page
      event.stopPropagation();
      if (this.open() && this.pinned) {
        this.close();
      } else {
        this.show(true);
      }
    } else if (event.key === 'Escape' && this.open()) {
      // The bubble's Escape: not the page's too (which may close a panel).
      event.preventDefault();
      event.stopPropagation();
      this.close();
      this.host.focus();
    } else if (event.key === 'Tab') {
      this.close();
    }
  }

  /** The pointer came onto the icon: its bubble shows after a moment. A tap is a click only. */
  protected pointerEntered(event: PointerEvent): void {
    if (event.pointerType === 'touch') {
      return;
    }
    clearTimeout(this.timer);
    if (!this.open()) {
      this.timer = setTimeout(() => this.show(false), INFO_TIP_HOVER_MS);
    }
  }

  /** The pointer left the icon or the bubble: one shown on hover goes after a moment, unless it comes back. */
  protected pointerLeft(): void {
    clearTimeout(this.timer);
    if (this.open() && !this.pinned) {
      this.timer = setTimeout(() => this.close(), INFO_TIP_LEAVE_MS);
    }
  }

  /** The pointer reached the bubble: it stays. */
  protected stay(): void {
    clearTimeout(this.timer);
  }

  private show(pinned: boolean): void {
    clearTimeout(this.timer);
    if (shown.tip && shown.tip !== this) {
      shown.tip.close();
    }
    shown.tip = this;
    this.pinned = pinned;
    this.open.set(true);
    // The bubble is shown at the next render, where it goes to the top layer and beside its icon.
    afterNextRender(() => this.pop(), { injector: this.injector });
  }

  /** Puts the bubble away. */
  close(): void {
    clearTimeout(this.timer);
    this.pinned = false;
    this.open.set(false);
    if (shown.tip === this) {
      shown.tip = null;
    }
  }

  private pop(): void {
    if (!this.open()) {
      return;
    }
    const bubble = this.bubble().nativeElement;
    if (!this.popped) {
      bubble.showPopover?.();
      this.popped = true;
    }
    // Below the icon, from its left edge, or above it when there is no room below; always inside the window.
    const icon = this.host.getBoundingClientRect();
    const width = bubble.offsetWidth;
    const height = bubble.offsetHeight;
    this.position.set(
      placeInViewport(
        { width, height },
        {
          left: icon.left - GAP,
          top: { after: icon.bottom + GAP, before: icon.top - height - GAP },
        },
      ),
    );
  }

  private unpop(): void {
    if (this.popped) {
      this.bubble().nativeElement.hidePopover?.();
      this.popped = false;
    }
  }
}
