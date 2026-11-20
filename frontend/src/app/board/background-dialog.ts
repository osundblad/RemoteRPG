import {
  afterRenderEffect,
  Component,
  computed,
  ElementRef,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
} from '@angular/core';
import {
  BackgroundSettings,
  drawPreview,
  generateBackground,
  MAX_BACKGROUND_SQUARES,
} from '../backgrounds/background-renderer';
import { MATERIAL_GROUPS, MATERIALS } from '../backgrounds/materials';
import { Icon } from '../ui/icon';
import { Modal } from '../ui/modal';

/** Renders a background into an image file, reporting the part done from 0 to 1. */
export type GenerateBackground = (
  settings: BackgroundSettings,
  onProgress: (done: number) => void,
) => Promise<File>;

/** Draws the preview of a background into a canvas. */
export type DrawPreview = (canvas: HTMLCanvasElement, settings: BackgroundSettings) => void;

/** A new seed: any 32-bit number. */
function newSeed(): number {
  return Math.floor(Math.random() * 2 ** 32);
}

/** A whole number of squares within what a generated background allows. */
function squares(value: number): number {
  return Math.min(MAX_BACKGROUND_SQUARES, Math.max(1, Math.round(value) || 1));
}

/**
 * A dialog that generates a map background from a material (grass, flagstones, water, …) with optional patches of a
 * second one, previews it, and emits the finished picture. Every pixel comes from noise at its board position, so the
 * picture has no seams or repeats at any size.
 */
@Component({
  selector: 'app-background-dialog',
  imports: [Icon, Modal],
  template: `
    <app-modal heading="Generate background" width="40rem" (cancelled)="cancel()">
      <div class="settings">
        <label class="field"
          >Material
          <select aria-label="Material" (change)="material.set(value($event))">
            @for (group of groups; track group.group) {
              <optgroup [label]="group.label">
                @for (m of materialsIn(group.group); track m.id) {
                  <option [value]="m.id" [selected]="m.id === material()">{{ m.label }}</option>
                }
              </optgroup>
            }
          </select>
        </label>
        <label class="field"
          >Patches of
          <select aria-label="Patch material" (change)="patchChosen(value($event))">
            <option value="" [selected]="!patch()">None</option>
            @for (group of groups; track group.group) {
              <optgroup [label]="group.label">
                @for (m of materialsIn(group.group); track m.id) {
                  <option [value]="m.id" [selected]="m.id === patch()">{{ m.label }}</option>
                }
              </optgroup>
            }
          </select>
        </label>
        <label class="field"
          >Patches cover: {{ amountPercent() }}%
          <input
            type="range"
            aria-label="Patch amount"
            min="5"
            max="95"
            step="5"
            [value]="amountPercent()"
            [disabled]="!patch()"
            (input)="amountPercent.set(+value($event))"
          />
        </label>
        <div class="size">
          <label class="field"
            >Width
            <input
              type="number"
              aria-label="Background width in squares"
              min="1"
              [max]="max"
              step="1"
              [value]="width()"
              (change)="width.set(squares(+value($event)))"
            />
          </label>
          <label class="field"
            >Height
            <input
              type="number"
              aria-label="Background height in squares"
              min="1"
              [max]="max"
              step="1"
              [value]="height()"
              (change)="height.set(squares(+value($event)))"
            />
          </label>
        </div>
      </div>
      <canvas
        #preview
        class="preview"
        width="600"
        height="210"
        role="img"
        aria-label="Preview: the whole background on the left, a piece at full size on the right"
      ></canvas>
      <div class="captions" aria-hidden="true">
        <span>Whole map</span>
        <span>Close-up, at full size</span>
      </div>
      <p class="hint">
        {{ width() }} × {{ height() }} squares, at most {{ max }} each way.
        @if (replaces()) {
          It replaces the map's current picture.
        }
      </p>
      @if (error()) {
        <p class="hint error">{{ error() }}</p>
      }
      <div class="buttons">
        <button
          type="button"
          title="The same settings, drawn differently"
          [disabled]="progress() !== null"
          (click)="seed.set(nextSeed())"
        >
          <app-icon name="dice" [size]="16" /> New design
        </button>
        <span class="spacer"></span>
        <button type="button" (click)="cancel()">Cancel</button>
        <button type="button" class="primary" [disabled]="progress() !== null" (click)="generate()">
          @if (progress() === null) {
            Generate
          } @else {
            Generating... {{ progress() }}%
          }
        </button>
      </div>
    </app-modal>
  `,
  styles: `
    .settings {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: var(--space-sm) var(--space-md);
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
    }
    .size {
      display: flex;
      gap: var(--space-sm);
    }
    .size .field {
      flex: 1;
      min-width: 0;
    }
    .preview {
      display: block;
      width: 100%;
      margin-top: var(--space-md);
      border-radius: var(--radius-sm);
      background: #00000040;
    }
    .captions {
      display: grid;
      grid-template-columns: 1fr 1fr;
      margin-top: var(--space-xs);
      color: var(--muted);
      font-size: var(--text-sm);
      text-align: center;
    }
    .hint {
      margin: 0.5rem 0 0;
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .hint.error {
      color: var(--error);
    }
    .buttons {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      margin-top: var(--space-md);
    }
    .spacer {
      flex: 1;
    }
    @media (max-width: 30rem) {
      .settings {
        grid-template-columns: 1fr;
      }
    }
  `,
})
export class BackgroundDialog {
  /** The width of the board, in squares: the first size offered. */
  readonly initialWidth = input(30);
  /** The height of the board, in squares: the first size offered. */
  readonly initialHeight = input(20);
  /** Whether the map already has a picture, which the generated one replaces. */
  readonly replaces = input(false);
  /** Renders the finished picture; replaced in tests, where there is no canvas. */
  readonly render = input<GenerateBackground>((settings, onProgress) =>
    generateBackground(settings, onProgress),
  );
  /** Draws the preview; replaced in tests. */
  readonly drawPreview = input<DrawPreview>(drawPreview);

  /** The finished picture, to become the map's background. */
  readonly generated = output<File>();
  /** Closed without generating. */
  readonly cancelled = output<void>();

  protected readonly groups = MATERIAL_GROUPS;
  protected readonly max = MAX_BACKGROUND_SQUARES;
  protected readonly squares = squares;
  protected readonly material = signal(MATERIALS[0].id);
  protected readonly patch = signal<string | null>(null);
  protected readonly amountPercent = signal(30);
  protected readonly width = linkedSignal(() => squares(this.initialWidth()));
  protected readonly height = linkedSignal(() => squares(this.initialHeight()));
  protected readonly seed = signal(newSeed());
  /** Percent done while generating, null otherwise. */
  protected readonly progress = signal<number | null>(null);
  protected readonly error = signal<string | null>(null);
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('preview');

  /** The settings shown in the dialog. */
  readonly settings = computed<BackgroundSettings>(() => ({
    material: this.material(),
    patch: this.patch(),
    patchAmount: this.amountPercent() / 100,
    widthSquares: this.width(),
    heightSquares: this.height(),
    seed: this.seed(),
  }));

  constructor() {
    afterRenderEffect(() => {
      this.drawPreview()(this.canvas().nativeElement, this.settings());
    });
  }

  protected materialsIn(group: string) {
    return MATERIALS.filter((m) => m.group === group);
  }

  protected value(event: Event): string {
    return (event.target as HTMLInputElement | HTMLSelectElement).value;
  }

  protected patchChosen(id: string): void {
    this.patch.set(id || null);
  }

  /** A seed for the next design: random, but never the same as the current one. */
  protected nextSeed(): number {
    const seed = newSeed();
    return seed === this.seed() ? (seed + 1) >>> 0 : seed;
  }

  protected cancel(): void {
    if (this.progress() === null) {
      this.cancelled.emit();
    }
  }

  protected async generate(): Promise<void> {
    this.error.set(null);
    this.progress.set(0);
    try {
      const file = await this.render()(this.settings(), (done) =>
        this.progress.set(Math.round(done * 100)),
      );
      this.generated.emit(file);
    } catch {
      this.error.set('Could not generate the background; try a smaller size.');
    } finally {
      this.progress.set(null);
    }
  }
}
