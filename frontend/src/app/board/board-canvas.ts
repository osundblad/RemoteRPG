import {
  afterNextRender,
  Component,
  effect,
  ElementRef,
  input,
  OnDestroy,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { BoardState } from '../core/board-state';
import { SessionInfo, WallKind } from '../core/models';
import { PixiBoard, Tool } from './pixi-board';

export interface TokenMove {
  tokenId: string;
  x: number;
  y: number;
  /** True when the token was dropped; false for in-flight drag updates. */
  done: boolean;
}

export interface StrokeDraft {
  color: string;
  width: number;
  points: number[];
}

export interface WallDraft {
  kind: WallKind;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * Hosts the PixiJS board. It only knows how to show a {@link BoardState} and to report what the user did;
 * what happens next (network, permissions) is up to the parent.
 */
@Component({
  selector: 'app-board-canvas',
  template: '<div class="canvas" #host></div>',
  styles: `
    :host {
      display: block;
      flex: 1;
      min-width: 0;
    }
    .canvas {
      width: 100%;
      height: 100%;
      position: relative;
      overflow: hidden;
      touch-action: none;
    }
  `,
})
export class BoardCanvas implements OnDestroy {
  readonly board = input.required<BoardState | null>();
  readonly me = input.required<SessionInfo | null>();
  /** Resolves an image id to a URL. */
  readonly imageUrl = input.required<(imageId: string) => string>();
  readonly tool = input<Tool>('select');
  readonly penColor = input('#ff3b30');
  readonly penWidth = input(4);
  readonly selectedTokenId = input<string | null>(null);

  readonly tokenMoved = output<TokenMove>();
  readonly strokeDrawn = output<StrokeDraft>();
  readonly strokeErased = output<string>();
  readonly tokenSelected = output<string | null>();
  readonly wallDrawn = output<WallDraft>();
  readonly doorToggled = output<string>();
  readonly secretRevealed = output<string>();
  readonly wallErased = output<string>();

  private readonly host = viewChild.required<ElementRef<HTMLElement>>('host');
  private pixi: PixiBoard | null = null;
  private readonly ready = signal(false);
  private destroyed = false;

  constructor() {
    effect(() => {
      const board = this.board();
      const me = this.me();
      const imageUrl = this.imageUrl();
      if (!this.ready() || !board || !me || !this.pixi) {
        return;
      }
      this.pixi.render({
        tokens: board.tokens,
        strokes: board.strokes,
        walls: board.walls,
        fog: board.fog,
        mapUrl: board.mapImageId ? imageUrl(board.mapImageId) : null,
        tokenImageUrl: imageUrl,
        myParticipantId: me.participantId,
        isGm: me.role === 'GM',
        playersDraw: board.settings.playersDraw,
        playersMoveAnyPc: board.settings.playersMoveAnyPc,
      });
    });

    effect(() => {
      if (!this.ready() || !this.pixi) {
        return;
      }
      this.pixi.setPen(this.penColor(), this.penWidth());
      this.pixi.setSelected(this.selectedTokenId());
      this.pixi.setTool(this.tool());
    });

    afterNextRender(() => void this.init());
  }

  /** Centre of the visible area in map coordinates; where new tokens should appear. */
  viewCenter(): { x: number; y: number } {
    return this.pixi?.viewCenter() ?? { x: 100, y: 100 };
  }

  resetView(): void {
    this.pixi?.resetView();
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.pixi?.destroy();
    this.pixi = null;
  }

  private async init(): Promise<void> {
    const pixi = await PixiBoard.create(this.host().nativeElement, {
      moveToken: (tokenId, x, y, done) => this.tokenMoved.emit({ tokenId, x, y, done }),
      addStroke: (points) =>
        this.strokeDrawn.emit({ color: this.penColor(), width: this.penWidth(), points }),
      eraseStroke: (id) => this.strokeErased.emit(id),
      selectToken: (id) => this.tokenSelected.emit(id),
      addWall: (kind, x1, y1, x2, y2) => this.wallDrawn.emit({ kind, x1, y1, x2, y2 }),
      toggleDoor: (id) => this.doorToggled.emit(id),
      revealSecretDoor: (id) => this.secretRevealed.emit(id),
      removeWall: (id) => this.wallErased.emit(id),
    });
    if (this.destroyed) {
      pixi.destroy();
      return;
    }
    this.pixi = pixi;
    this.ready.set(true);
  }
}
