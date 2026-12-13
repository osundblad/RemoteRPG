import {
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { Campaign } from '../core/board-state';
import { Token } from '../core/models';
import { Icon } from '../ui/icon';
import { FloatingWindow } from '../ui/floating-window';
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
  imports: [CharacterSheetPanel, FloatingWindow, Icon],
  template: `
    <app-floating-window
      [name]="editing() ? 'Edit ' + name() : name()"
      [nameTitle]="editing() ? 'Edit ' + name() : name() + ': double-click to edit the sheet'"
      closeLabel="Close sheet window"
      [label]="'Sheet of ' + token().label"
      [startX]="startX()"
      [startY]="startY()"
      [zIndex]="zIndex()"
      (pointerdown)="focused.emit()"
      (keydown.f2)="editing.set(true)"
      (nameDoubleClicked)="editing.set(true)"
      (closed)="closed.emit()"
    >
      @if (!editing()) {
        <button
          windowAction
          type="button"
          class="icon edit"
          aria-label="Edit sheet"
          title="Edit the sheet: description, stats, skills, hit points, gear and weapons"
          (click)="editing.set(true)"
        >
          <app-icon name="edit" [size]="16" />
        </button>
      }
      <div class="content">
        <app-character-sheet-panel
          [token]="token()"
          [stats]="campaign().stats"
          [skills]="campaign().skills"
          [hitPoints]="campaign().hitPoints"
          [fields]="campaign().fields ?? []"
          [resources]="campaign().resources ?? []"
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
    </app-floating-window>
  `,
  styles: `
    .window {
      width: min(960px, calc(100vw - 2rem));
      height: min(720px, calc(100vh - 2rem));
      min-width: 280px;
      min-height: 200px;
      max-width: calc(100vw - 1rem);
      max-height: calc(100vh - 1rem);
      resize: both;
      overflow: hidden;
    }
    .edit {
      flex: none;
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
  }
}
