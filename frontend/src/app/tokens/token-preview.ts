import { Component, input, signal } from '@angular/core';
import { ColorPalette } from '../board/color-palette';
import { TOKEN_RADIUS, tokenPictureRadius } from '../board/pixi/board-context';
import { isRecord } from '../core/plain-values';
import { readJson, writeJson } from '../core/storage';

/** Where the preview keeps the color behind the tokens and those used last, in this browser only. */
export const GROUND_KEY = 'rrpg.tokenMaker.preview';
/** The colors always offered: black, gray and white, then the brown and the blue of the background palette. */
export const GROUNDS = ['#000000', '#808080', '#ffffff', '#7a6a4f', '#1f3b57'];
/** Black, on which the gray border a token starts with shows; on gray it does not. */
export const DEFAULT_GROUND = GROUNDS[0];
const RECENT_COLORS = 5;

interface Ground {
  readonly color: string;
  readonly recent: readonly string[];
}

const isColor = (value: unknown): value is string =>
  typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

/** What is kept in this browser; the default for whatever of it is missing or cannot be used. */
function storedGround(): Ground {
  const kept = readJson(GROUND_KEY, isRecord, {});
  const recent = kept['recent'];
  return {
    color: isColor(kept['color']) ? kept['color'] : DEFAULT_GROUND,
    recent: Array.isArray(recent) ? recent.filter(isColor).slice(0, RECENT_COLORS) : [],
  };
}

/**
 * A token's picture alone, without the rim the board draws round it, at the board's own size and at twice that, on a
 * color the user picks: {@link GROUNDS} and the five others used last are offered.
 */
@Component({
  selector: 'app-token-preview',
  imports: [ColorPalette],
  template: `
    <div class="ground" [style.background-color]="ground().color">
      @for (zoom of [1, 2]; track zoom) {
        <div class="token" [style.width.px]="across * zoom" [style.height.px]="across * zoom">
          @if (src(); as url) {
            <img [src]="url" [alt]="zoom === 1 ? 'The token' : 'The token, twice as large'" />
          }
        </div>
      }
    </div>
    <app-color-palette
      label="Background of the preview"
      [presetColors]="presets"
      [color]="ground().color"
      [recent]="ground().recent"
      (colorChange)="setGround({ color: $event })"
      (recentChange)="setGround({ recent: $event })"
    />
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    .ground {
      display: flex;
      justify-content: space-around;
      align-items: center;
      padding: var(--space-md);
      border-radius: var(--radius);
    }
    img {
      display: block;
      width: 100%;
      height: 100%;
    }
  `,
})
export class TokenPreview {
  /** The token's picture; null while it is being drawn. */
  readonly src = input.required<string | null>();

  /** How wide a token's picture is on the board, in pixels. */
  protected readonly across = 2 * tokenPictureRadius(TOKEN_RADIUS);
  protected readonly presets = GROUNDS;
  protected readonly ground = signal(storedGround());

  protected setGround(changed: Partial<Ground>): void {
    this.ground.update((ground) => ({ ...ground, ...changed }));
    writeJson(GROUND_KEY, this.ground());
  }
}
