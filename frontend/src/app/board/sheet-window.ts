import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Campaign } from '../core/board-state';
import { Token } from '../core/models';
import { Icon } from '../ui/icon';
import { fitInViewport } from '../ui/viewport';
import { BoardActions } from '../pages/board/board-actions';
import { CharacterSheetPanel } from './panels/character-sheet-panel';

/**
 * A PC's or NPC's sheet in a floating window of its own, wide enough for the campaign's sheet layout to show its rows
 * side by side (the tools panel is narrow, so there they mostly wrap). It is dragged by its title bar and resized by
 * its corner, and it shows the full sheet, in the campaign's full layout: changes here show in the panel and back.
 * Editing a character always happens here: the pencil in the title bar (or a double-click on the name, or F2) opens
 * the form in the window, and the pencil on the panel's sheet opens the window with its form open. The title bar has
 * the name, so the sheet inside has none and no frame.
 */
@Component({
  selector: 'app-sheet-window',
  imports: [CharacterSheetPanel, Icon],
  host: { '(window:resize)': 'onResize()' },
  template: `
    <div
      #window
      class="window floating"
      role="dialog"
      [attr.aria-label]="'Sheet of ' + token().label"
      [style.left.px]="x()"
      [style.top.px]="y()"
      [style.z-index]="zIndex()"
      (pointerdown)="focused.emit()"
      (keydown.f2)="editing.set(true)"
    >
      <div class="titlebar" (pointerdown)="startDrag($event)">
        <span
          class="name ellipsis"
          [title]="editing() ? 'Edit ' + name() : name() + ': double-click to edit the sheet'"
          (dblclick)="editing.set(true)"
          >{{ editing() ? 'Edit ' + name() : name() }}</span
        >
        @if (!editing()) {
          <button
            type="button"
            class="icon edit"
            aria-label="Edit sheet"
            title="Edit the sheet: description, stats, skills, hit points, gear and weapons"
            (pointerdown)="$event.stopPropagation()"
            (click)="editing.set(true)"
          >
            <app-icon name="edit" [size]="16" />
          </button>
        }
        <button
          type="button"
          class="icon close"
          aria-label="Close sheet window"
          title="Close the sheet window"
          (pointerdown)="$event.stopPropagation()"
          (click)="closed.emit()"
        >
          <app-icon name="close" [size]="16" />
        </button>
      </div>
      <div class="content">
        <app-character-sheet-panel
          [token]="token()"
          [stats]="campaign().stats"
          [skills]="campaign().skills"
          [hitPoints]="campaign().hitPoints"
          [fields]="campaign().fields ?? []"
          [trackExperience]="campaign().trackExperience ?? false"
          [modifierStyle]="campaign().statModifierStyle ?? 'CHEVRON'"
          [library]="campaign().gear ?? []"
          [layout]="campaign().sheetLayout"
          view="window"
          [bare]="true"
          [editing]="editing()"
          (editRequested)="editing.set(true)"
          (editingDone)="editing.set(false)"
        />
      </div>
    </div>
  `,
  styles: `
    .window {
      position: fixed;
      width: min(960px, calc(100vw - 2rem));
      height: min(720px, calc(100vh - 2rem));
      min-width: 280px;
      min-height: 200px;
      max-width: calc(100vw - 1rem);
      max-height: calc(100vh - 1rem);
      resize: both;
      overflow: hidden;
      display: flex;
      flex-direction: column;
    }
    .titlebar {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      padding: var(--space-sm);
      background: var(--panel-strong);
      border-bottom: 1px solid var(--border-strong);
      border-radius: var(--radius) var(--radius) 0 0;
      cursor: move;
      touch-action: none;
      user-select: none;
    }
    .name {
      flex: 1;
      font-weight: 600;
    }
    .close,
    .edit {
      flex: 0 0 auto;
    }
    .content {
      flex: 1;
      min-height: 0;
      overflow: auto;
      padding: var(--space-sm);
    }
  `,
})
export class SheetWindow {
  private readonly actions = inject(BoardActions);
  readonly token = input.required<Token>();
  /** The campaign's stats, skills, hit points, gear and layout the sheet is shown with. */
  readonly campaign = input.required<Campaign>();
  readonly startX = input(80);
  readonly startY = input(80);
  readonly zIndex = input(50);
  readonly focused = output<void>();
  readonly closed = output<void>();

  /** The form is open in this window. */
  protected readonly editing = signal(false);
  /** The PC/NPC's name and type, as the title bar says them. */
  protected readonly name = computed(() => `${this.token().label} (${this.token().type})`);
  protected readonly x = signal(0);
  protected readonly y = signal(0);

  /** The pointer dragging the title bar, and where it holds the window; null when the window is not dragged. */
  private drag: { pointerId: number; x: number; y: number } | null = null;
  private readonly window = viewChild.required<ElementRef<HTMLElement>>('window');

  constructor() {
    // Asked to edit (the pencil on the panel's sheet, say): the form opens here, the full sheet's home.
    effect(() => {
      this.actions.sheetEditRequests();
      const tokenId = this.token().id;
      untracked(() => {
        if (this.actions.takeEditRequest(tokenId)) {
          this.editing.set(true);
        }
      });
    });
    effect(() => {
      this.x.set(untracked(this.startX));
      this.y.set(untracked(this.startY));
    });
    afterNextRender(() => this.moveTo(this.x(), this.y()));
    inject(DestroyRef).onDestroy(() => this.endDrag());
  }

  /** Starts dragging the window by its title bar; the page's pointer moves are listened to until the drag ends. */
  protected startDrag(event: PointerEvent): void {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    this.endDrag();
    this.drag = {
      pointerId: event.pointerId,
      x: event.clientX - this.x(),
      y: event.clientY - this.y(),
    };
    document.addEventListener('pointermove', this.onDragMove);
    document.addEventListener('pointerup', this.onDragEnd);
    document.addEventListener('pointercancel', this.onDragEnd);
  }

  private readonly onDragMove = (event: PointerEvent): void => {
    if (this.drag?.pointerId === event.pointerId) {
      this.moveTo(event.clientX - this.drag.x, event.clientY - this.drag.y);
    }
  };

  private readonly onDragEnd = (event: PointerEvent): void => {
    if (this.drag?.pointerId === event.pointerId) {
      this.endDrag();
    }
  };

  private endDrag(): void {
    this.drag = null;
    document.removeEventListener('pointermove', this.onDragMove);
    document.removeEventListener('pointerup', this.onDragEnd);
    document.removeEventListener('pointercancel', this.onDragEnd);
  }

  /** The browser window changed size: keeps the sheet window inside it. */
  protected onResize(): void {
    this.moveTo(this.x(), this.y());
  }

  /** Moves the window as close to (x, y) as it can be while staying inside the browser window. */
  private moveTo(x: number, y: number): void {
    const { width, height } = this.window().nativeElement.getBoundingClientRect();
    const fitted = fitInViewport(x, y, width, height);
    this.x.set(fitted.x);
    this.y.set(fitted.y);
  }
}
