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
import { MapState, SessionInfo, SessionSettings, WallKind } from '../core/models';
import { Bounds } from './board-growth';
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

export interface NoteMove {
  noteId: string;
  x: number;
  y: number;
  done: boolean;
}

/** A booklet hovered (id with page coordinates for the tooltip) or left (null). */
export interface NoteHover {
  noteId: string | null;
  x: number;
  y: number;
}

/**
 * Hosts the PixiJS board. It only knows how to show one map and to report what the user did;
 * what happens next (network, permissions) is up to the parent.
 */
@Component({
  selector: 'app-board-canvas',
  template: `
    <div class="canvas" #host></div>
    @if (!map()) {
      <p class="empty">The game master has not revealed a map yet.</p>
    }
  `,
  styles: `
    :host {
      display: block;
      flex: 1;
      min-width: 0;
      position: relative;
    }
    .empty {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      margin: 0;
      color: var(--muted, #aaa);
      pointer-events: none;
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
  /** The map to show; null when the player has not been shown any. */
  readonly map = input.required<MapState | null>();
  readonly settings = input.required<SessionSettings | null>();
  readonly me = input.required<SessionInfo | null>();
  /** Resolves an image id to a URL. */
  readonly imageUrl = input.required<(imageId: string) => string>();
  readonly tool = input<Tool>('select');
  readonly penColor = input('#ff3b30');
  readonly penWidth = input(4);
  /** The color walls being drawn are previewed in. */
  readonly wallColor = input('#000000');
  readonly selectedTokenId = input<string | null>(null);

  readonly tokenMoved = output<TokenMove>();
  readonly strokeDrawn = output<StrokeDraft>();
  readonly strokeErased = output<string>();
  readonly tokenSelected = output<string | null>();
  readonly wallDrawn = output<WallDraft>();
  readonly doorToggled = output<string>();
  readonly secretRevealed = output<string>();
  readonly wallErased = output<string>();
  readonly notePlaced = output<{ x: number; y: number }>();
  readonly noteMoved = output<NoteMove>();
  readonly noteOpened = output<string>();
  readonly noteHovered = output<NoteHover>();

  private readonly host = viewChild.required<ElementRef<HTMLElement>>('host');
  private pixi: PixiBoard | null = null;
  private readonly ready = signal(false);
  private destroyed = false;

  constructor() {
    effect(() => {
      const map = this.map();
      const settings = this.settings();
      const me = this.me();
      const imageUrl = this.imageUrl();
      if (!this.ready() || !map || !settings || !me || !this.pixi) {
        return;
      }
      this.pixi.render({
        mapId: map.id,
        originX: map.originX,
        originY: map.originY,
        worldWidth: map.worldWidth,
        worldHeight: map.worldHeight,
        showGrid: map.showGrid,
        gridColor: map.gridColor,
        gridOpacity: map.gridOpacity,
        imageScale: map.imageScale,
        imageOffsetX: map.imageOffsetX,
        imageOffsetY: map.imageOffsetY,
        tokens: map.tokens,
        strokes: map.strokes,
        walls: map.walls,
        notes: map.notes,
        fog: map.fog,
        mapUrl: map.mapImageId ? imageUrl(map.mapImageId) : null,
        tokenImageUrl: imageUrl,
        myParticipantId: me.participantId,
        isGm: me.role === 'GM',
        playersDraw: settings.playersDraw,
        playersMoveAnyPc: settings.playersMoveAnyPc,
        doorThickness: settings.doorThickness,
      });
    });

    effect(() => {
      if (!this.ready() || !this.pixi) {
        return;
      }
      this.pixi.setPen(this.penColor(), this.penWidth());
      this.pixi.setWallColor(this.wallColor());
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

  /** The area covered by everything on the shown map, the picture included, or null when it is empty. */
  contentBounds(): Bounds | null {
    return this.pixi?.contentBounds() ?? null;
  }

  /** Ends an in-progress wall polyline. Returns whether a chain was open, so the caller can swallow the key. */
  endWallChain(): boolean {
    return this.pixi?.endWallChain() ?? false;
  }

  /** The current view (map centre and zoom), for sharing the GM's view with players. */
  getView(): { centerX: number; centerY: number; scale: number } | null {
    return this.pixi?.getView() ?? null;
  }

  /**
   * Jumps to a shared view on the given map. Used when a player follows the GM: the view is applied after the map
   * switch (not on a timer), so it cannot be overwritten by the default fit.
   */
  showView(mapId: string, centerX: number, centerY: number, scale: number): void {
    this.pixi?.showView(mapId, centerX, centerY, scale);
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
      placeNote: (x, y) => this.notePlaced.emit({ x, y }),
      moveNote: (noteId, x, y, done) => this.noteMoved.emit({ noteId, x, y, done }),
      openNote: (id) => this.noteOpened.emit(id),
      hoverNote: (noteId, clientX, clientY) =>
        this.noteHovered.emit({ noteId, x: clientX, y: clientY }),
    });
    if (this.destroyed) {
      pixi.destroy();
      return;
    }
    this.pixi = pixi;
    this.ready.set(true);
  }
}
