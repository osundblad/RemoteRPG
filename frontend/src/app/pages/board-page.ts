import { afterNextRender, Component, computed, effect, ElementRef, inject, OnDestroy, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { BoardStore } from '../core/board.store';
import { PixiBoard, Tool } from '../board/pixi-board';

@Component({
  selector: 'app-board-page',
  template: `
    <div class="layout">
      <header>
        <strong>{{ store.board()?.sessionName ?? store.me()?.sessionName }}</strong>
        <span class="who">{{ store.me()?.displayName }} ({{ store.isGm() ? 'Game Master' : 'Player' }})</span>
        @if (store.isGm() && store.board()?.joinCode; as code) {
          <span class="invite">
            Join code <code>{{ code }}</code>
            <button type="button" class="small" (click)="copyInvite(code)">{{ copied() ? 'Copied' : 'Copy invite link' }}</button>
          </span>
        }
        <span class="spacer"></span>
        <span class="conn" [class.ok]="store.connection() === 'connected'">
          {{ store.connection() === 'connected' ? 'Connected' : 'Reconnecting...' }}
        </span>
        <button type="button" class="small" (click)="leave()">Leave</button>
      </header>

      @if (store.lastError(); as message) {
        <div class="banner" role="alert">
          {{ message }}
          <button type="button" class="small" (click)="store.dismissError()">Dismiss</button>
        </div>
      }

      <div class="body">
        <aside class="tools">
          <button type="button" [class.active]="tool() === 'select'" (click)="setTool('select')" title="Move tokens, pan the board">Move</button>
          @if (store.isGm()) {
            <button type="button" [class.active]="tool() === 'pen'" (click)="setTool('pen')" title="Draw on the board">Draw</button>
            <button type="button" [class.active]="tool() === 'eraser'" (click)="setTool('eraser')" title="Click a line to erase it">Erase</button>
            <label class="inline">Colour
              <input type="color" [value]="penColor()" (input)="setPenColor($event)" />
            </label>
            <label class="inline">Width {{ penWidth() }}
              <input type="range" min="1" max="30" [value]="penWidth()" (input)="setPenWidth($event)" />
            </label>
            <button type="button" (click)="clearDrawing()">Clear drawing</button>
          }
          <button type="button" (click)="pixi?.resetView()">Fit view</button>
          <p class="hint">Scroll to zoom. Drag the background (or use the right mouse button) to pan.</p>
        </aside>

        <div class="canvas" #host></div>

        <aside class="panel">
          <section>
            <h3>People</h3>
            <ul>
              @for (p of store.board()?.participants ?? []; track p.id) {
                <li>{{ p.displayName }} <small>{{ p.role === 'GM' ? 'GM' : '' }}</small></li>
              }
            </ul>
          </section>

          @if (store.isGm()) {
            <section>
              <h3>Rules</h3>
              <label class="check">
                <input type="checkbox" [checked]="store.board()?.playersMoveAnyPc"
                       (change)="setPlayersMoveAnyPc($event)" />
                Players can move every PC token
              </label>
            </section>

            <section>
              <h3>Map</h3>
              <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" (change)="uploadMap($event)" />
            </section>

            <section>
              <h3>Add token</h3>
              <label>Type
                <select (change)="tokenType.set(selectValue($event) === 'NPC' ? 'NPC' : 'PC')">
                  <option value="PC">Player character</option>
                  <option value="NPC">NPC / monster</option>
                </select>
              </label>
              <label>Name
                <input maxlength="50" [value]="tokenLabel()" (input)="tokenLabel.set(inputValue($event))" />
              </label>
              <label>Colour
                <input type="color" [value]="tokenColor()" (input)="tokenColor.set(inputValue($event))" />
              </label>
              @if (tokenType() === 'PC') {
                <label>Controlled by
                  <select (change)="tokenOwner.set(selectValue($event))">
                    <option value="" [selected]="ownerChoice() === ''">Nobody (GM only)</option>
                    @for (p of players(); track p.id) {
                      <option [value]="p.id" [selected]="ownerChoice() === p.id">{{ p.displayName }}</option>
                    }
                  </select>
                </label>
              }
              <label>Picture (optional)
                <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" (change)="pickTokenImage($event)" />
              </label>
              <button type="button" [disabled]="!tokenLabel().trim()" (click)="addToken()">Add to board</button>
            </section>

            <section>
              <h3>Selected token</h3>
              @if (selectedToken(); as t) {
                <p>{{ t.label }} ({{ t.type }})</p>
                @if (t.type === 'PC') {
                  <label>Controlled by
                    <select (change)="assignOwner(t.id, selectValue($event))">
                      <option value="" [selected]="!t.ownerParticipantId">Nobody (GM only)</option>
                      @for (p of players(); track p.id) {
                        <option [value]="p.id" [selected]="t.ownerParticipantId === p.id">{{ p.displayName }}</option>
                      }
                    </select>
                  </label>
                  @if (!t.ownerParticipantId) {
                    <p class="hint">No player can move this token yet.</p>
                  }
                }
                <button type="button" class="danger" (click)="removeSelected()">Remove from board</button>
              } @else {
                <p class="hint">Click a token to select it.</p>
              }
            </section>
          }
        </aside>
      </div>
    </div>
  `,
  styles: `
    .layout { display: flex; flex-direction: column; height: 100vh; }
    header { display: flex; align-items: center; gap: 1rem; padding: 0.5rem 1rem; background: var(--panel); flex-wrap: wrap; }
    .spacer { flex: 1; }
    .who, .conn { color: var(--muted); font-size: 0.9rem; }
    .conn.ok { color: #46c46a; }
    .invite code { background: #000; padding: 0.15rem 0.45rem; border-radius: 6px; letter-spacing: 0.1em; }
    .banner { background: #5a1d1d; padding: 0.5rem 1rem; display: flex; gap: 1rem; align-items: center; }
    .body { display: flex; flex: 1; min-height: 0; }
    .tools, .panel { background: var(--panel); padding: 0.75rem; display: flex; flex-direction: column; gap: 0.6rem; overflow-y: auto; }
    .tools { width: 150px; }
    .panel { width: 260px; }
    .canvas { flex: 1; min-width: 0; position: relative; overflow: hidden; touch-action: none; }
    h3 { margin: 0 0 0.4rem; font-size: 0.95rem; }
    ul { margin: 0; padding-left: 1.1rem; }
    section { display: flex; flex-direction: column; gap: 0.5rem; border-bottom: 1px solid #ffffff18; padding-bottom: 0.8rem; }
    label { display: flex; flex-direction: column; gap: 0.2rem; font-size: 0.85rem; color: var(--muted); }
    label.inline input { width: 100%; }
    label.check { flex-direction: row; align-items: center; gap: 0.5rem; color: var(--text); }
    .hint { color: var(--muted); font-size: 0.8rem; margin: 0; }
    button.active { background: var(--accent); color: #fff; }
    button.danger { background: #8b2b2b; color: #fff; }
    button.small { padding: 0.2rem 0.6rem; font-size: 0.8rem; }
  `,
})
export class BoardPage implements OnDestroy {
  protected readonly store = inject(BoardStore);
  private readonly router = inject(Router);
  private readonly host = viewChild.required<ElementRef<HTMLElement>>('host');

  protected pixi: PixiBoard | null = null;
  private readonly pixiReady = signal(false);
  private destroyed = false;

  protected readonly tool = signal<Tool>('select');
  protected readonly penColor = signal('#ff3b30');
  protected readonly penWidth = signal(4);
  protected readonly selectedId = signal<string | null>(null);
  protected readonly copied = signal(false);

  protected readonly tokenType = signal<'PC' | 'NPC'>('PC');
  protected readonly tokenLabel = signal('');
  protected readonly tokenColor = signal('#3b82f6');
  /** null = untouched: default to the first player; '' = the GM explicitly chose "nobody". */
  protected readonly tokenOwner = signal<string | null>(null);
  protected readonly ownerChoice = computed(() => this.tokenOwner() ?? this.players()[0]?.id ?? '');
  private tokenImage: File | null = null;

  protected readonly players = computed(() => (this.store.board()?.participants ?? []).filter((p) => p.role === 'PLAYER'));
  protected readonly selectedToken = computed(() => {
    const id = this.selectedId();
    return this.store.board()?.tokens.find((t) => t.id === id) ?? null;
  });

  constructor() {
    // Re-render the PixiJS scene whenever the board state changes.
    effect(() => {
      const board = this.store.board();
      const me = this.store.me();
      if (!this.pixiReady() || !board || !me || !this.pixi) {
        return;
      }
      this.pixi.render({
        tokens: board.tokens,
        strokes: board.strokes,
        mapUrl: board.mapImageId ? this.store.imageUrl(board.mapImageId) : null,
        tokenImageUrl: (imageId) => this.store.imageUrl(imageId),
        myParticipantId: me.participantId,
        isGm: me.role === 'GM',
        playersMoveAnyPc: board.playersMoveAnyPc,
      });
    });

    effect(() => {
      this.pixi?.setPen(this.penColor(), this.penWidth());
      this.pixi?.setSelected(this.selectedId());
      if (this.pixiReady()) {
        this.pixi?.setTool(this.tool());
      }
    });

    afterNextRender(() => void this.initPixi());
  }

  /** Called once the view exists: creates the PixiJS application inside the host element. */
  async initPixi(): Promise<void> {
    const board = await PixiBoard.create(this.host().nativeElement, {
      moveToken: (id, x, y, done) => this.store.moveToken(id, x, y, done),
      addStroke: (points) => this.store.addStroke(this.penColor(), this.penWidth(), points),
      eraseStroke: (id) => this.store.eraseStroke(id),
      selectToken: (id) => this.selectedId.set(id),
    });
    if (this.destroyed) {
      board.destroy();
      return;
    }
    this.pixi = board;
    this.pixiReady.set(true);
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.pixi?.destroy();
    this.pixi = null;
  }

  protected setTool(tool: Tool): void {
    this.tool.set(tool);
  }

  protected setPenColor(event: Event): void {
    this.penColor.set(this.inputValue(event));
  }

  protected setPenWidth(event: Event): void {
    this.penWidth.set(Number(this.inputValue(event)));
  }

  protected clearDrawing(): void {
    if (confirm('Remove all drawings from the board?')) {
      this.store.clearStrokes();
    }
  }

  protected async uploadMap(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) {
      return;
    }
    try {
      await this.store.setMap(file);
    } catch {
      this.store.lastError.set('Could not upload the map. Use a PNG, JPEG, GIF or WebP image under 10 MB.');
    }
    input.value = '';
  }

  protected pickTokenImage(event: Event): void {
    this.tokenImage = (event.target as HTMLInputElement).files?.[0] ?? null;
  }

  protected async addToken(): Promise<void> {
    const center = this.pixi?.viewCenter() ?? { x: 100, y: 100 };
    let imageId: string | null = null;
    if (this.tokenImage) {
      try {
        imageId = await this.store.uploadImage(this.tokenImage);
      } catch {
        this.store.lastError.set('Could not upload the token picture.');
        return;
      }
    }
    this.store.addToken({
      type: this.tokenType(),
      label: this.tokenLabel().trim(),
      x: center.x,
      y: center.y,
      color: this.tokenColor(),
      ownerParticipantId: this.tokenType() === 'PC' && this.ownerChoice() ? this.ownerChoice() : null,
      imageId,
    });
    this.tokenLabel.set('');
    this.tokenImage = null;
  }

  protected setPlayersMoveAnyPc(event: Event): void {
    this.store.setPlayersMoveAnyPc((event.target as HTMLInputElement).checked);
  }

  protected assignOwner(tokenId: string, ownerId: string): void {
    this.store.assignOwner(tokenId, ownerId || null);
  }

  protected removeSelected(): void {
    const id = this.selectedId();
    if (id) {
      this.store.removeToken(id);
      this.selectedId.set(null);
    }
  }

  protected async copyInvite(code: string): Promise<void> {
    const link = `${location.origin}/#/join/${code}`;
    try {
      await navigator.clipboard.writeText(link);
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    } catch {
      prompt('Copy this invite link:', link);
    }
  }

  protected async leave(): Promise<void> {
    await this.store.leave();
    await this.router.navigate(['/']);
  }

  protected inputValue(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected selectValue(event: Event): string {
    return (event.target as HTMLSelectElement).value;
  }
}

