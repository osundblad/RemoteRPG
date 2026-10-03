import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { BoardCanvas, StrokeDraft, TokenMove } from '../board/board-canvas';
import { BoardHeader } from '../board/board-header';
import { BoardToolbar } from '../board/board-toolbar';
import { ErrorBanner } from '../board/error-banner';
import { Tool } from '../board/pixi-board';
import { SidePanel } from '../board/panels/side-panel';
import { BoardStore } from '../core/board.store';
import { NewToken } from '../core/models';

/** The game screen. Wires the board components to the store; contains no markup of its own beyond the layout. */
@Component({
  selector: 'app-board-page',
  imports: [BoardHeader, ErrorBanner, BoardToolbar, BoardCanvas, SidePanel],
  template: `
    <app-board-header
      [sessionName]="store.board()?.sessionName ?? store.me()?.sessionName ?? ''"
      [displayName]="store.me()?.displayName ?? ''"
      [isGm]="store.isGm()"
      [joinCode]="store.board()?.joinCode ?? null"
      [connection]="store.connection()"
      (leave)="leave()"
    />

    @if (store.lastError(); as message) {
      <app-error-banner [message]="message" (dismissed)="store.dismissError()" />
    }

    <div class="body">
      <app-board-toolbar
        [isGm]="store.isGm()"
        [fogEnabled]="store.board()?.settings?.fogEnabled ?? false"
        (recalculateFog)="store.recalculateFog()"
        [(tool)]="tool"
        [(penColor)]="penColor"
        [(penWidth)]="penWidth"
        (clearDrawing)="clearDrawing()"
        (fitView)="canvas().resetView()"
      />

      <app-board-canvas
        [board]="store.board()"
        [me]="store.me()"
        [imageUrl]="imageUrl"
        [tool]="tool()"
        [penColor]="penColor()"
        [penWidth]="penWidth()"
        [selectedTokenId]="selectedId()"
        (tokenSelected)="selectedId.set($event)"
        (tokenMoved)="moveToken($event)"
        (strokeDrawn)="addStroke($event)"
        (strokeErased)="store.eraseStroke($event)"
        (wallDrawn)="store.addWall($event.kind, $event.x1, $event.y1, $event.x2, $event.y2)"
        (doorToggled)="store.toggleDoor($event)"
        (secretRevealed)="store.revealSecretDoor($event)"
        (wallErased)="store.removeWall($event)"
      />

      <app-side-panel
        [board]="store.board()"
        [me]="store.me()"
        [selectedToken]="selectedToken()"
        (settingsChange)="store.updateSettings($event)"
        (visionChange)="store.setVision($event.tokenId, $event.visionRadius)"
        (mapChosen)="uploadMap($event)"
        (tokenAdded)="addToken($event)"
        (ownerChange)="store.assignOwner($event.tokenId, $event.ownerParticipantId)"
        (tokenRemoved)="removeToken($event)"
      />
    </div>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      height: 100vh;
    }
    .body {
      display: flex;
      flex: 1;
      min-height: 0;
    }
  `,
})
export class BoardPage {
  protected readonly store = inject(BoardStore);
  private readonly router = inject(Router);
  protected readonly canvas = viewChild.required(BoardCanvas);

  protected readonly tool = signal<Tool>('select');
  protected readonly penColor = signal('#ff3b30');
  protected readonly penWidth = signal(4);
  protected readonly selectedId = signal<string | null>(null);

  protected readonly selectedToken = computed(() => {
    const id = this.selectedId();
    return this.store.board()?.tokens.find((t) => t.id === id) ?? null;
  });

  protected readonly imageUrl = (imageId: string): string => this.store.imageUrl(imageId);

  protected moveToken(move: TokenMove): void {
    this.store.moveToken(move.tokenId, move.x, move.y, move.done);
  }

  protected addStroke(draft: StrokeDraft): void {
    this.store.addStroke(draft.color, draft.width, draft.points);
  }

  protected clearDrawing(): void {
    if (confirm('Remove all drawings from the board?')) {
      this.store.clearStrokes();
    }
  }

  protected async uploadMap(file: File): Promise<void> {
    try {
      await this.store.setMap(file);
    } catch {
      this.store.lastError.set(
        'Could not upload the map. Use a PNG, JPEG, GIF or WebP image under 10 MB.',
      );
    }
  }

  protected async addToken(token: NewToken): Promise<void> {
    let imageId: string | null = null;
    if (token.image) {
      try {
        imageId = await this.store.uploadImage(token.image);
      } catch {
        this.store.lastError.set('Could not upload the token picture.');
        return;
      }
    }
    const center = this.canvas().viewCenter();
    this.store.addToken({
      type: token.type,
      label: token.label,
      x: center.x,
      y: center.y,
      color: token.color,
      // The server assigns players' own tokens to them whatever is sent here.
      ownerParticipantId: token.ownerParticipantId,
      imageId,
    });
  }

  protected removeToken(tokenId: string): void {
    this.store.removeToken(tokenId);
    this.selectedId.set(null);
  }

  protected async leave(): Promise<void> {
    await this.store.leave();
    await this.router.navigate(['/']);
  }
}
