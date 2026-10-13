import {Component, computed, input, output, signal} from '@angular/core';
import {ActionId, SHORTCUT_ACTIONS} from '../core/settings.service';

/**
 * A modal settings dialog. Lets the user configure drawing preferences and keyboard shortcuts. The parent
 * owns the settings; this component only reports changes. More settings sections can follow.
 */
@Component({
  selector: 'app-settings-dialog',
  template: `
    @if (open()) {
      <div class="backdrop" (click)="close.emit()" (keydown.escape)="cancelRebind()">
        <div
          class="dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="settings-heading"
          (click)="$event.stopPropagation()"
        >
          <h2 id="settings-heading">Settings</h2>

          <section>
            <h3>Keyboard shortcuts</h3>
            <ul class="rows">
              @for (action of visibleActions(); track action.id) {
                <li>
                  <span>{{ action.label }}</span>
                  <button
                    type="button"
                    class="key"
                    [class.capturing]="rebinding() === action.id"
                    [attr.aria-label]="'Change shortcut for ' + action.label"
                    (click)="startRebind(action.id)"
                    (keydown)="onKey($event, action.id)"
                  >
                    {{
                      rebinding() === action.id
                        ? 'Press a key...'
                        : keyLabel(shortcuts()[action.id])
                    }}
                  </button>
                </li>
              }
            </ul>
          </section>

          <section>
            <h3>Draw palette</h3>
            <div class="palette">
              @for (color of paletteColors(); track $index) {
                <input
                  type="color"
                  class="color"
                  [attr.aria-label]="'Draw palette color ' + ($index + 1)"
                  [value]="color"
                  (input)="paletteColorChange.emit({ index: $index, color: valueOf($event) })"
                />
              }
            </div>
          </section>

          <section>
            <h3>Drawing</h3>
            <label class="setting-row">
              <span>Maximum pencil width</span>
              <span><input
                type="number"
                min="1"
                step="1"
                [value]="maxPenWidth()"
                (change)="maxPenWidthChange.emit(numberValueOf($event))"
              /> px</span>
            </label>
          </section>

          @if (isGm()) {
            <section>
              <h3>Wall palette</h3>
              <div class="palette">
                @for (color of wallPaletteColors(); track $index) {
                  <input
                    type="color"
                    class="color"
                    [attr.aria-label]="'Wall palette color ' + ($index + 1)"
                    [value]="color"
                    (input)="wallPaletteColorChange.emit({ index: $index, color: valueOf($event) })"
                  />
                }
              </div>
              <p class="hint">The colors offered for walls, doors and secret doors.</p>
            </section>

            <section>
              <h3>Doors</h3>
              <label class="setting-row">
                <span>Door thickness</span>
                <span
                  ><input
                    type="range"
                    [min]="minDoorThickness"
                    [max]="maxDoorThickness"
                    step="1"
                    [value]="doorThickness()"
                    (input)="doorThicknessChange.emit(numberValueOf($event))"
                  />
                  {{ doorThickness() }} px</span
                >
              </label>
              <p class="hint">How thick doors are drawn on the board, for everyone.</p>
            </section>
          }

          <div class="buttons">
            <button type="button" (click)="close.emit()">Close</button>
          </div>
        </div>
      </div>
    }
  `,
  styles: `
    .backdrop {
      position: fixed;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #000000a0;
      z-index: 100;
    }

    .dialog {
      width: min(28rem, calc(100vw - 2rem));
      max-height: calc(100vh - 2rem);
      overflow-y: auto;
      padding: 1.25rem;
      background: var(--panel);
      border: 1px solid #ffffff22;
      border-radius: 12px;
      box-shadow: 0 10px 40px #000000b0;
    }

    h2 {
      margin: 0 0 1rem;
      font-size: 1.1rem;
    }

    h3 {
      margin: 0 0 0.5rem;
      font-size: 0.95rem;
      color: var(--muted);
    }

    section {
      margin-bottom: 1.25rem;
    }

    .rows {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }

    .rows li {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
    }

    .key {
      min-width: 7rem;
      text-align: center;
      font-variant: small-caps;
    }

    .setting-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
    }

    .setting-row input[type='number'] {
      width: 5rem;
    }

    .hint {
      margin: 0.35rem 0 0;
      font-size: 0.8rem;
      color: var(--muted);
    }

    .key.capturing {
      outline: 2px solid var(--accent, #4a90d9);
    }

    .palette {
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: 0.4rem;
    }

    .color {
      width: 100%;
      height: 2.2rem;
      padding: 0;
    }

    .buttons {
      display: flex;
      justify-content: flex-end;
    }
  `,
})
export class SettingsDialog {
  readonly open = input.required<boolean>();
  readonly shortcuts = input.required<Record<ActionId, string>>();
  readonly paletteColors = input.required<readonly string[]>();
  /** GM only: the colors offered for walls, doors and secret doors. */
  readonly wallPaletteColors = input<readonly string[]>([]);
  readonly maxPenWidth = input.required<number>();
  /** Campaign-wide thickness (world pixels) doors are drawn at; the GM sets it for everyone. */
  readonly doorThickness = input(16);
  readonly isGm = input(false);

  readonly shortcutChange = output<{ action: ActionId; key: string }>();
  readonly paletteColorChange = output<{ index: number; color: string }>();
  readonly wallPaletteColorChange = output<{ index: number; color: string }>();
  readonly maxPenWidthChange = output<number>();
  readonly doorThicknessChange = output<number>();
  readonly close = output<void>();

  /** The server accepts a door thickness in this range (world pixels). */
  protected readonly minDoorThickness = 4;
  protected readonly maxDoorThickness = 40;

  protected readonly actions = SHORTCUT_ACTIONS;
  protected readonly rebinding = signal<ActionId | null>(null);

  /** The shortcuts offered to this user: GM-only and player-only rows are filtered by role. */
  protected readonly visibleActions = computed(() =>
    this.actions.filter(
      (a) =>
        a.audience === 'all' ||
        (a.audience === 'gm' && this.isGm()) ||
        (a.audience === 'player' && !this.isGm()),
    ),
  );

  protected keyLabel(key: string): string {
    if (key === ' ') {
      return 'Space';
    }
    return key ? key.toUpperCase() : 'Unset';
  }

  protected startRebind(action: ActionId): void {
    this.rebinding.set(action);
  }

  protected cancelRebind(): void {
    this.rebinding.set(null);
  }

  protected onKey(event: KeyboardEvent, action: ActionId): void {
    if (this.rebinding() !== action) {
      return;
    }
    if (event.key === 'Escape') {
      this.cancelRebind();
      return;
    }
    // Only accept a single printable character (letters, digits); ignore modifiers and navigation keys.
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      this.shortcutChange.emit({action, key: event.key.toLowerCase()});
      this.rebinding.set(null);
    }
  }

  protected valueOf(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected numberValueOf(event: Event): number {
    return (event.target as HTMLInputElement).valueAsNumber;
  }
}
