import {Component, computed, input, output, signal} from '@angular/core';
import {
  ActionId,
  DEFAULT_PALETTE,
  DEFAULT_WALL_PALETTE,
  SHORTCUT_ACTIONS,
} from '../core/settings.service';
import {InfoTip} from '../ui/info-tip';
import {PaletteEditor} from './palette-editor';

/**
 * A modal settings dialog. Lets the user configure drawing preferences and keyboard shortcuts. The parent
 * owns the settings; this component only reports changes. More settings sections can follow.
 */
@Component({
  selector: 'app-settings-dialog',
  imports: [InfoTip, PaletteEditor],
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
            <app-palette-editor
              name="Draw palette"
              resetTitle="Back to the default draw colors"
              [colors]="paletteColors()"
              [defaults]="defaultPalette"
              (colorChange)="paletteColorChange.emit($event)"
              (reset)="paletteReset.emit()"
            />
          </section>

          <section>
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
              <div class="heading">
                <h3>Wall palette</h3>
                <app-info-tip tipId="wall-palette-info" label="About the wall palette"
                  >The colors offered for walls, doors and secret doors.</app-info-tip
                >
              </div>
              <app-palette-editor
                name="Wall palette"
                resetTitle="Back to the default wall colors"
                describedBy="wall-palette-info"
                [colors]="wallPaletteColors()"
                [defaults]="defaultWallPalette"
                (colorChange)="wallPaletteColorChange.emit($event)"
                (reset)="wallPaletteReset.emit()"
              />
            </section>

            <section>
              <label class="setting-row">
                <span
                  >Door thickness
                  <app-info-tip tipId="door-thickness-info" label="About door thickness"
                    >How thick doors are drawn on the board, for everyone.</app-info-tip
                  ></span
                >
                <span
                  ><input
                    type="range"
                    [min]="minDoorThickness"
                    [max]="maxDoorThickness"
                    step="1"
                    aria-describedby="door-thickness-info"
                    [value]="doorThickness()"
                    (input)="doorThicknessChange.emit(numberValueOf($event))"
                  />
                  {{ doorThickness() }} px</span
                >
              </label>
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

    .heading {
      display: flex;
      align-items: center;
      margin-bottom: 0.5rem;
    }

    .heading h3 {
      margin: 0;
    }

    .key.capturing {
      outline: 2px solid var(--accent, #4a90d9);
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
  readonly paletteReset = output<void>();
  readonly wallPaletteReset = output<void>();
  readonly maxPenWidthChange = output<number>();
  readonly doorThicknessChange = output<number>();
  readonly close = output<void>();

  /** The server accepts a door thickness in this range (world pixels). */
  protected readonly minDoorThickness = 4;
  protected readonly maxDoorThickness = 40;

  protected readonly defaultPalette = DEFAULT_PALETTE;
  protected readonly defaultWallPalette = DEFAULT_WALL_PALETTE;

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

  protected numberValueOf(event: Event): number {
    return (event.target as HTMLInputElement).valueAsNumber;
  }
}
