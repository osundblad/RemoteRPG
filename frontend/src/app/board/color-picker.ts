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
  output,
  signal,
  viewChild,
} from '@angular/core';
import { SettingsService } from '../core/settings.service';
import { placeInViewport } from '../ui/viewport';
import { solidColor } from './color-box';
import { numberOf } from '../ui/dom-events';

/** A color as hue (0 to 360), saturation and value (both 0 to 1). */
export interface Hsv {
  h: number;
  s: number;
  v: number;
}

/** What the EyeDropper API (Chromium only) offers; not in the TypeScript DOM library yet. */
interface EyeDropperApi {
  open(): Promise<{ sRGBHex: string }>;
}

/** Space between the swatch and its picker, in pixels. */
const GAP = 4;

/**
 * A color swatch that opens our own picker below it: the palette swatches, a saturation and brightness area with a hue
 * slider, an opacity slider when {@link alpha} is set, and a hex field. Unlike the browser's picker its open state is ours, so Escape, a click elsewhere and a
 * second click on the swatch all close it, and the next click always opens it again.
 *
 * {@link colorInput} follows every change, also while dragging; {@link colorChange} reports the color once it is
 * picked (a swatch, the end of a drag, an entered hex value), and only when it differs from the last one reported.
 */
@Component({
  selector: 'app-color-picker',
  host: { '(keydown)': 'onKeydown($event)' },
  template: `
    <button
      #trigger
      type="button"
      class="trigger"
      aria-haspopup="dialog"
      [attr.name]="name()"
      [attr.aria-label]="label()"
      [attr.aria-expanded]="open()"
      [attr.data-color]="color()"
      [title]="title() || color()"
      [disabled]="disabled()"
      [style.--swatch]="color()"
      [style.--swatch-solid]="solidColor(color())"
      [class.with-value]="showValue()"
      (click)="toggle()"
    >
      @if (showValue()) {
        <span class="value">{{ color() }}</span>
      }
    </button>
    @if (open()) {
      <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events -- the click only keeps a label around the picker from toggling it -->
      <div
        #panel
        class="panel floating"
        popover="manual"
        role="dialog"
        [attr.aria-label]="(label() ?? 'Color') + ' picker'"
        [style.top.px]="position().top"
        [style.left.px]="position().left"
        (click)="keepLabelFromToggling($event)"
        (focusout)="onFocusOut($event)"
      >
        @if (shownSwatches().length) {
          <div class="swatches">
            @for (swatch of shownSwatches(); track $index) {
              <button
                type="button"
                class="swatch color-box"
                [class.active]="read(swatch) === current()"
                [style.--color]="swatch"
                [style.--color-solid]="solidColor(swatch)"
                [attr.aria-label]="'Pick ' + swatch"
                [title]="swatch"
                (click)="pick(swatch)"
              ></button>
            }
          </div>
        }
        <div
          #area
          class="area"
          tabindex="0"
          role="slider"
          aria-label="Saturation and brightness"
          aria-valuemin="0"
          aria-valuemax="100"
          [attr.aria-valuenow]="percent(hsv().v)"
          [attr.aria-valuetext]="
            'Saturation ' + percent(hsv().s) + '%, brightness ' + percent(hsv().v) + '%'
          "
          [style.background-color]="hueColor()"
          (pointerdown)="startDrag($event)"
          (pointermove)="drag($event)"
          (pointerup)="endDrag()"
          (lostpointercapture)="endDrag()"
          (keydown)="onAreaKey($event)"
        >
          <span
            class="thumb"
            [style.left.%]="hsv().s * 100"
            [style.top.%]="(1 - hsv().v) * 100"
            [style.background]="solid()"
          ></span>
        </div>
        <input
          type="range"
          class="hue"
          min="0"
          max="359"
          step="1"
          aria-label="Hue"
          [value]="round(hsv().h)"
          (input)="setHue(numberOf($event))"
          (change)="commit()"
        />
        @if (alpha()) {
          <input
            type="range"
            class="opacity"
            min="0"
            max="100"
            step="1"
            aria-label="Opacity"
            [attr.aria-valuetext]="percent(opacity()) + '%'"
            [style.--solid]="solid()"
            [value]="percent(opacity())"
            (input)="setOpacity(numberOf($event) / 100)"
            (change)="commit()"
          />
        }
        <div class="row">
          <span
            class="preview color-box"
            [style.--color]="current()"
            [style.--color-solid]="solid()"
          ></span>
          <input
            class="hex"
            aria-label="Hex color"
            spellcheck="false"
            autocomplete="off"
            [attr.maxlength]="alpha() ? 9 : 7"
            [value]="current()"
            (change)="onHex($event)"
            (keydown.enter)="onHexEnter($event)"
          />
          @if (eyeDropper) {
            <button
              type="button"
              class="dropper"
              aria-label="Pick a color from the screen"
              title="Pick a color from the screen"
              (click)="useEyeDropper()"
            >
              <svg
                viewBox="0 0 24 24"
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="m2 22 1-1h3l9-9" />
                <path d="M3 21v-3l9-9" />
                <path
                  d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z"
                />
              </svg>
            </button>
          }
        </div>
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    /* See-through colors are split along the diagonal, like every color box (.color-box in styles.css). */
    .trigger {
      display: block;
      width: 100%;
      height: 100%;
      min-height: 2rem;
      padding: var(--space-xs);
      background:
        linear-gradient(to top right, transparent 50%, var(--swatch-solid) 50%) content-box,
        linear-gradient(var(--swatch), var(--swatch)) content-box,
        repeating-conic-gradient(#9a9a9a 0 25%, #d6d6d6 0 50%) 0 0 / 8px 8px content-box,
        var(--field);
    }
    /* The value written on the swatch, for colors that are hard to see on the panel (a dark board background). */
    .trigger.with-value {
      display: flex;
      align-items: center;
    }
    .value {
      padding: 0 var(--space-xs);
      font-family: var(--font-mono);
      font-size: var(--text-sm);
      color: var(--text);
      background: var(--field);
      border-radius: var(--radius-sm);
    }
    /* A popover, so it lies in the top layer above everything: no z-index needed (it would have no effect). */
    .panel {
      position: fixed;
      inset: auto;
      margin: 0;
      width: 15rem;
      padding: var(--space-sm);
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      overflow: visible;
      color: var(--text);
      box-shadow: var(--shadow-dialog);
      font-size: var(--text-sm);
    }
    .swatches {
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: var(--space-xs);
    }
    .swatch {
      aspect-ratio: 1;
      padding: 0;
      border: 1px solid var(--muted);
      border-radius: var(--radius-sm);
    }
    .swatch.active {
      outline: 2px solid var(--accent);
      outline-offset: 1px;
    }
    .area {
      position: relative;
      height: 9rem;
      border-radius: var(--radius);
      background-image:
        linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent);
      cursor: crosshair;
      touch-action: none;
    }
    .thumb {
      position: absolute;
      width: 14px;
      height: 14px;
      border: 2px solid #fff;
      border-radius: 50%;
      box-shadow: 0 0 0 1px #000000aa;
      transform: translate(-50%, -50%);
      pointer-events: none;
    }
    .hue,
    .opacity {
      width: 100%;
      height: 0.9rem;
      padding: 0;
      border: 0;
      border-radius: 999px;
      appearance: none;
      background: linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00);
      cursor: pointer;
    }
    .opacity {
      background:
        linear-gradient(to right, transparent, var(--solid)),
        repeating-conic-gradient(#9a9a9a 0 25%, #d6d6d6 0 50%) 0 0 / 8px 8px;
    }
    .hue::-webkit-slider-thumb,
    .opacity::-webkit-slider-thumb {
      appearance: none;
      width: 14px;
      height: 14px;
      border: 2px solid #000000aa;
      border-radius: 50%;
      background: #fff;
    }
    .hue::-moz-range-thumb,
    .opacity::-moz-range-thumb {
      width: 10px;
      height: 10px;
      border: 2px solid #000000aa;
      border-radius: 50%;
      background: #fff;
    }
    .row {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
    }
    .preview {
      flex: none;
      width: 2rem;
      height: 2rem;
      border: 1px solid var(--border-strong);
      border-radius: var(--radius);
    }
    .hex {
      flex: 1;
      min-width: 0;
      padding: var(--space-xs) var(--space-sm);
      font-family: var(--font-mono);
    }
    .dropper {
      display: inline-flex;
      align-items: center;
      padding: var(--space-xs);
    }
  `,
})
export class ColorPicker {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly settings = inject(SettingsService);

  /** The current color, as #rrggbb, or #rrggbbaa when see-through. */
  readonly color = input.required<string>();
  /** Accessible name of the swatch; leave it out when a surrounding label names it. */
  readonly label = input<string | null>(null);
  /** The swatch's tooltip; the color itself when empty. */
  readonly title = input('');
  /** The swatch button's name attribute. */
  readonly name = input<string | null>(null);
  readonly disabled = input(false, { transform: booleanAttribute });
  /** Writes the color's value on the swatch. */
  readonly showValue = input(false, { transform: booleanAttribute });
  /** The colors offered for one click; the user's draw palette when not given. */
  readonly swatches = input<readonly string[] | null>(null);
  /**
   * Offers an opacity slider and keeps an alpha byte (#rrggbbaa). Without it every color is solid and any alpha byte
   * is dropped, as for walls, which are always drawn solid.
   */
  readonly alpha = input(false, { transform: booleanAttribute });

  /** Every change of the color, also while dragging. */
  readonly colorInput = output<string>();
  /** The picked color, once a pick is complete and only when it changed. */
  readonly colorChange = output<string>();

  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');
  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
  private readonly area = viewChild<ElementRef<HTMLElement>>('area');

  protected readonly open = signal(false);
  protected readonly position = signal({ top: 0, left: 0 });
  protected readonly hsv = signal<Hsv>({ h: 0, s: 0, v: 0 });
  /** From 0 (invisible) to 1 (solid); always 1 without {@link alpha}. */
  protected readonly opacity = signal(1);
  /** The color without its opacity. */
  protected readonly solid = computed(() => hsvToHex(this.hsv()));
  protected readonly current = computed(() => withAlpha(this.solid(), this.opacity()));
  protected readonly hueColor = computed(() => hsvToHex({ h: this.hsv().h, s: 1, v: 1 }));
  protected readonly shownSwatches = computed(
    () => this.swatches() ?? this.settings.paletteColors(),
  );
  protected readonly eyeDropper = typeof window !== 'undefined' && 'EyeDropper' in window;

  /** The color last reported through colorChange, or the one the picker opened with. */
  private committed = '';
  private dragging = false;
  private readonly reposition = () => this.place();

  constructor() {
    effect(() => {
      if (this.disabled() && this.open()) {
        this.close(false);
      }
    });
    inject(DestroyRef).onDestroy(() => this.stopListening());
  }

  protected toggle(): void {
    if (this.open()) {
      this.close(false);
    } else {
      this.show();
    }
  }

  private show(): void {
    const color = this.read(this.color()) ?? '#000000';
    this.committed = color;
    this.hsv.set(hexToHsv(color));
    this.opacity.set(alphaOf(color));
    const rect = this.trigger().nativeElement.getBoundingClientRect();
    this.position.set({ top: rect.bottom + GAP, left: rect.left });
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
    this.listen();
  }

  /** Closes the picker, reporting a pick still pending; focus goes back to the swatch when asked. */
  private close(focusTrigger: boolean): void {
    if (!this.open()) {
      return;
    }
    this.commit();
    this.dragging = false;
    this.open.set(false);
    this.stopListening();
    if (focusTrigger) {
      this.trigger().nativeElement.focus();
    }
  }

  /**
   * While the picker is open it follows its swatch as the window resizes or scrolls, and closes on a press elsewhere or
   * Escape; a closed picker listens to nothing, as many may be on the page.
   */
  private listen(): void {
    window.addEventListener('resize', this.reposition);
    window.addEventListener('scroll', this.reposition, true);
    document.addEventListener('pointerdown', this.onDocumentPointerDown);
    document.addEventListener('keydown', this.onDocumentKeydown);
  }

  private stopListening(): void {
    window.removeEventListener('resize', this.reposition);
    window.removeEventListener('scroll', this.reposition, true);
    document.removeEventListener('pointerdown', this.onDocumentPointerDown);
    document.removeEventListener('keydown', this.onDocumentKeydown);
  }

  /** Below the swatch, or above it when there is no room below, and always inside the window. */
  private place(): void {
    const panel = this.panel()?.nativeElement;
    if (!panel) {
      return;
    }
    const rect = this.trigger().nativeElement.getBoundingClientRect();
    const height = panel.offsetHeight;
    this.position.set(
      placeInViewport(
        { width: panel.offsetWidth, height },
        { left: rect.left, top: { after: rect.bottom + GAP, before: rect.top - height - GAP } },
      ),
    );
  }

  /** Pressing anywhere outside the swatch and its picker closes the picker. */
  private readonly onDocumentPointerDown = (event: PointerEvent): void => {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) {
      this.close(false);
    }
  };

  /** Escape closes the picker and is not passed on, so it does not also reach the board's shortcuts. */
  protected onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && this.open()) {
      event.preventDefault();
      event.stopPropagation();
      this.close(true);
    }
  }

  /** Escape with the focus elsewhere, e.g. in Safari, which does not focus a clicked button. */
  private readonly onDocumentKeydown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      this.close(false);
    }
  };

  /** Tabbing out of the picker closes it. */
  protected onFocusOut(event: FocusEvent): void {
    const next = event.relatedTarget as Node | null;
    if (next && !this.host.nativeElement.contains(next)) {
      this.close(false);
    }
  }

  /**
   * The picker usually sits inside a label, which would hand a click on its plain parts (the color area, the padding)
   * to the swatch button and so close it. Clicks on its own buttons and fields are left alone.
   */
  protected keepLabelFromToggling(event: MouseEvent): void {
    if (!(event.target as HTMLElement).closest('button, input')) {
      event.preventDefault();
    }
  }

  /** A color as this picker keeps it: normalized, and solid unless it offers opacity; null when not a color. */
  protected read(text: string): string | null {
    const hex = normalizeHex(text);
    return hex && !this.alpha() ? hex.slice(0, 7) : hex;
  }

  protected pick(color: string): void {
    const hex = this.read(color);
    if (hex) {
      this.update(hexToHsv(hex), alphaOf(hex));
      this.close(true);
    }
  }

  protected setHue(hue: number): void {
    this.update({ ...this.hsv(), h: hue });
  }

  protected setOpacity(opacity: number): void {
    this.update(this.hsv(), clamp01(opacity));
  }

  protected startDrag(event: PointerEvent): void {
    event.preventDefault();
    const area = event.currentTarget as HTMLElement;
    area.focus();
    area.setPointerCapture?.(event.pointerId);
    this.dragging = true;
    this.dragTo(event);
  }

  protected drag(event: PointerEvent): void {
    if (this.dragging) {
      this.dragTo(event);
    }
  }

  protected endDrag(): void {
    if (this.dragging) {
      this.dragging = false;
      this.commit();
    }
  }

  private dragTo(event: PointerEvent): void {
    const rect = this.area()!.nativeElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return;
    }
    this.update({
      ...this.hsv(),
      s: clamp01((event.clientX - rect.left) / rect.width),
      v: 1 - clamp01((event.clientY - rect.top) / rect.height),
    });
  }

  /** Arrow keys move through the area, in steps of 1%, or 10% with Shift. */
  protected onAreaKey(event: KeyboardEvent): void {
    const step = event.shiftKey ? 0.1 : 0.01;
    const { s, v } = this.hsv();
    const moves: Record<string, Partial<Hsv>> = {
      ArrowLeft: { s: s - step },
      ArrowRight: { s: s + step },
      ArrowUp: { v: v + step },
      ArrowDown: { v: v - step },
    };
    const move = moves[event.key];
    if (!move) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const next = { ...this.hsv(), ...move };
    this.update({ ...next, s: clamp01(next.s), v: clamp01(next.v) });
    this.commit();
  }

  /**
   * An entered hex value (#rgb or #rrggbb, the # optional, with an alpha digit or byte when the picker offers
   * opacity) is picked; anything else puts the current one back.
   */
  protected onHex(event: Event): void {
    const field = event.target as HTMLInputElement;
    const hex = this.read(field.value);
    if (hex) {
      if (hex !== this.current()) {
        this.update(hexToHsv(hex), alphaOf(hex));
      }
      this.commit();
    }
    field.value = this.current();
  }

  protected onHexEnter(event: Event): void {
    event.preventDefault();
    this.onHex(event);
    this.close(true);
  }

  protected async useEyeDropper(): Promise<void> {
    const Dropper = (window as unknown as { EyeDropper: new () => EyeDropperApi }).EyeDropper;
    try {
      // The screen has no transparency: the picked color keeps the current opacity.
      const picked = normalizeHex((await new Dropper().open()).sRGBHex);
      if (picked) {
        this.pick(withAlpha(picked.slice(0, 7), this.opacity()));
      }
    } catch {
      // Cancelled with Escape: keep the color.
    }
  }

  private update(hsv: Hsv, opacity = this.opacity()): void {
    this.hsv.set(hsv);
    this.opacity.set(opacity);
    this.colorInput.emit(this.current());
  }

  /** Reports the current color, unless it is the one reported last. */
  protected commit(): void {
    const color = this.current();
    if (color !== this.committed) {
      this.committed = color;
      this.colorChange.emit(color);
    }
  }

  protected readonly solidColor = solidColor;

  protected percent(fraction: number): number {
    return Math.round(fraction * 100);
  }

  protected round(value: number): number {
    return Math.round(value);
  }

  protected readonly numberOf = numberOf;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/**
 * #rgb, #rgba, #rrggbb or #rrggbbaa (the # optional, any case) as lower case #rrggbb, or #rrggbbaa when see-through
 * (a solid alpha byte, ff, is dropped); null when not a color.
 */
export function normalizeHex(text: string): string | null {
  let hex = text.trim().toLowerCase();
  if (!hex.startsWith('#')) {
    hex = '#' + hex;
  }
  if (/^#[0-9a-f]{3}([0-9a-f])?$/.test(hex)) {
    hex = '#' + [...hex.slice(1)].map((c) => c + c).join('');
  }
  if (!/^#[0-9a-f]{6}([0-9a-f]{2})?$/.test(hex)) {
    return null;
  }
  return hex.endsWith('ff') && hex.length === 9 ? hex.slice(0, 7) : hex;
}

/** The opacity of a normalized color, from 0 to 1: 1 without an alpha byte. */
export function alphaOf(hex: string): number {
  return hex.length === 9 ? parseInt(hex.slice(7), 16) / 255 : 1;
}

/** A #rrggbb color with the given opacity (0 to 1): unchanged when solid, else with an alpha byte. */
export function withAlpha(solid: string, opacity: number): string {
  const byte = Math.round(clamp01(opacity) * 255);
  return byte === 255 ? solid : solid + byte.toString(16).padStart(2, '0');
}

export function hexToHsv(hex: string): Hsv {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d > 0) {
    if (max === r) {
      h = 60 * (((g - b) / d) % 6);
    } else if (max === g) {
      h = 60 * ((b - r) / d + 2);
    } else {
      h = 60 * ((r - g) / d + 4);
    }
  }
  return { h: h < 0 ? h + 360 : h, s: max === 0 ? 0 : d / max, v: max };
}

export function hsvToHex({ h, s, v }: Hsv): string {
  const channel = (n: number) => {
    const k = (n + h / 60) % 6;
    const value = v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
    return Math.round(value * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return '#' + channel(5) + channel(3) + channel(1);
}
