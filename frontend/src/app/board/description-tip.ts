import {
  afterNextRender,
  booleanAttribute,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { DescriptionView } from './description-view';

/** Keeps the popup this far from the window edges, in pixels. */
const MARGIN = 8;

/**
 * A popup with a token's or object's formatted description, shown next to {@link anchor} while the pointer rests on it
 * or something in it has focus. Shows nothing without a description.
 */
@Component({
  selector: 'app-description-tip',
  imports: [DescriptionView],
  template: `
    @if (open() && hasContent()) {
      <div
        #panel
        class="tip"
        role="tooltip"
        [class.compact]="compact()"
        popover="manual"
        [style.top.px]="position().top"
        [style.left.px]="position().left"
      >
        @if (compact()) {
          {{ description() }}
        } @else {
          <app-description-view [text]="description()" />
        }
      </div>
    }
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
      max-width: 18rem;
      max-height: 60vh;
      overflow: auto;
      padding: var(--space-sm) var(--space-sm);
      color: var(--text);
      background: var(--panel);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius);
      box-shadow: 0 4px 16px #0008;
      pointer-events: none;
    }
    /* Like the token card on the board: one line of plain text. */
    .tip.compact {
      padding: var(--space-sm) var(--space-sm);
      font-size: var(--text-sm);
      line-height: 1.2;
      white-space: nowrap;
    }
  `,
})
export class DescriptionTip {
  /** The element whose hover or focus shows the popup, usually a list row. */
  readonly anchor = input.required<HTMLElement>();
  readonly description = input<string | null>(null);
  /** How long the pointer rests on the anchor before the popup shows, in milliseconds. */
  readonly delay = input(400);
  /**
   * A slim popup for a short plain text, such as a time, shown as it is rather than as Markdown, so there is no room
   * above and below it.
   */
  readonly compact = input(false, { transform: booleanAttribute });

  protected readonly open = signal(false);
  protected readonly position = signal({ top: 0, left: 0 });
  protected readonly hasContent = computed(() => !!this.description()?.trim());
  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
  private readonly injector = inject(Injector);
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    effect((onCleanup) => {
      const anchor = this.anchor();
      const enter = () => this.schedule();
      const leave = () => this.hide();
      const focusIn = () => this.show();
      const focusOut = (event: FocusEvent) => {
        if (!anchor.contains(event.relatedTarget as Node | null)) {
          this.hide();
        }
      };
      anchor.addEventListener('mouseenter', enter);
      anchor.addEventListener('mouseleave', leave);
      anchor.addEventListener('focusin', focusIn);
      anchor.addEventListener('focusout', focusOut);
      onCleanup(() => {
        anchor.removeEventListener('mouseenter', enter);
        anchor.removeEventListener('mouseleave', leave);
        anchor.removeEventListener('focusin', focusIn);
        anchor.removeEventListener('focusout', focusOut);
      });
    });
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  private schedule(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.show(), this.delay());
  }

  private show(): void {
    clearTimeout(this.timer);
    if (!this.hasContent()) {
      return;
    }
    this.open.set(true);
    afterNextRender(
      () => {
        const panel = this.panel()?.nativeElement as
          (HTMLElement & { showPopover?: () => void }) | undefined;
        panel?.showPopover?.();
        this.place();
      },
      { injector: this.injector },
    );
  }

  private hide(): void {
    clearTimeout(this.timer);
    this.open.set(false);
  }

  /** To the right of the anchor, or to its left when there is no room, and always inside the window. */
  private place(): void {
    const panel = this.panel()?.nativeElement;
    if (!panel) {
      return;
    }
    const rect = this.anchor().getBoundingClientRect();
    const width = panel.offsetWidth;
    const height = panel.offsetHeight;
    let left = rect.right + MARGIN;
    if (left + width > window.innerWidth - MARGIN) {
      left = Math.max(MARGIN, rect.left - width - MARGIN);
    }
    const top = Math.max(MARGIN, Math.min(rect.top, window.innerHeight - height - MARGIN));
    this.position.set({ top, left });
  }
}
