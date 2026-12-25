import { Component, input } from '@angular/core';
import {
  TOKEN_RADIUS,
  TOKEN_RIM_COLORS,
  tokenPictureRadius,
  tokenRimWidth,
} from '../board/pixi/board-context';

const css = (color: number) => `#${color.toString(16).padStart(6, '0')}`;

/**
 * How a token looks on the board: as a PC and as an NPC, with the rim the board draws round it, at the board's own size
 * and at twice that.
 */
@Component({
  selector: 'app-token-preview',
  template: `
    @for (zoom of [1, 2]; track zoom) {
      <div class="row">
        @for (kind of kinds; track kind.name) {
          <figure>
            <div
              class="disc"
              [style.width.px]="2 * picture * zoom"
              [style.height.px]="2 * picture * zoom"
              [style.border]="rim * zoom + 'px solid ' + kind.rim"
            >
              @if (src(); as url) {
                <img [src]="url" [alt]="'The token as ' + kind.article" />
              }
            </div>
            @if (zoom === 2) {
              <figcaption>{{ kind.name }}</figcaption>
            }
          </figure>
        }
      </div>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      padding: var(--space-md);
      border-radius: var(--radius);
      /* About the ground of a map, so that a dark and a light rim both show as they will. */
      background: #6d7358;
    }
    .row {
      display: flex;
      justify-content: space-around;
      align-items: center;
    }
    figure {
      margin: 0;
      color: #fff;
      font-size: var(--text-xs);
      text-align: center;
    }
    .disc {
      box-sizing: content-box;
      margin: auto;
      border-radius: 50%;
      /* A token's own color shows where its picture is see-through. */
      background: #4562e0;
      overflow: hidden;
    }
    img {
      display: block;
      width: 100%;
      height: 100%;
      border-radius: 50%;
    }
  `,
})
export class TokenPreview {
  /** The token's picture; null while it is being drawn. */
  readonly src = input.required<string | null>();

  protected readonly kinds = [
    { name: 'PC', article: 'a PC', rim: css(TOKEN_RIM_COLORS.PC) },
    { name: 'NPC', article: 'an NPC', rim: css(TOKEN_RIM_COLORS.NPC) },
  ];
  protected readonly picture = tokenPictureRadius(TOKEN_RADIUS);
  protected readonly rim = tokenRimWidth(TOKEN_RADIUS);
}
