import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, input, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../core/api.service';
import { BoardStore } from '../core/board.store';
import { SessionInfo } from '../core/models';

@Component({
  selector: 'app-home-page',
  template: `
    <main class="home">
      <h1>RemoteRPG</h1>
      <p class="tagline">A shared tabletop for your paper RPG, over the internet.</p>

      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
      }

      <div class="cards">
        <form class="card" (submit)="$event.preventDefault(); create()">
          <h2>Run a game</h2>
          <label>
            Campaign name
            <input
              name="sessionName"
              maxlength="100"
              required
              [value]="sessionName()"
              (input)="sessionName.set(value($event))"
            />
          </label>
          <label>
            Your name
            <input
              name="gmName"
              maxlength="50"
              required
              [value]="gmName()"
              (input)="gmName.set(value($event))"
            />
          </label>
          <button type="submit" [disabled]="busy() || !sessionName().trim() || !gmName().trim()">
            Create game as Game Master
          </button>
        </form>

        <form class="card" (submit)="$event.preventDefault(); join()">
          <h2>Join a game</h2>
          <label>
            Join code
            <input
              name="joinCode"
              maxlength="16"
              required
              autocapitalize="characters"
              [value]="joinCode()"
              (input)="joinCode.set(value($event))"
            />
          </label>
          <label>
            Your name
            <input
              name="playerName"
              maxlength="50"
              required
              [value]="playerName()"
              (input)="playerName.set(value($event))"
            />
          </label>
          <button type="submit" [disabled]="busy() || !joinCode().trim() || !playerName().trim()">
            Join as player
          </button>
        </form>
      </div>
    </main>
  `,
  styles: `
    .home {
      max-width: 880px;
      margin: 0 auto;
      padding: 3rem 1rem;
    }
    h1 {
      margin-bottom: 0;
    }
    .tagline {
      color: var(--muted);
      margin-top: 0.25rem;
    }
    .cards {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
      gap: 1.5rem;
      margin-top: 2rem;
    }
    .card {
      display: flex;
      flex-direction: column;
      gap: 0.9rem;
      background: var(--panel);
      padding: 1.5rem;
      border-radius: 12px;
    }
    .card h2 {
      margin: 0;
    }
    label {
      display: flex;
      flex-direction: column;
      gap: 0.3rem;
      font-size: 0.9rem;
      color: var(--muted);
    }
    .error {
      background: #5a1d1d;
      padding: 0.7rem 1rem;
      border-radius: 8px;
    }
  `,
})
export class HomePage implements OnInit {
  private readonly api = inject(ApiService);
  private readonly store = inject(BoardStore);
  private readonly router = inject(Router);

  /** Bound from the route `join/:code`, so invite links prefill the join form. */
  readonly code = input<string>();

  protected readonly sessionName = signal('');
  protected readonly gmName = signal('');
  protected readonly joinCode = signal('');
  protected readonly playerName = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    const code = this.code();
    if (code) {
      this.joinCode.set(code.toUpperCase());
    }
    if (await this.store.restore()) {
      await this.router.navigate(['/board']);
    }
  }

  protected value(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected create(): Promise<void> {
    return this.enter(() =>
      this.api.createSession(this.sessionName().trim(), this.gmName().trim()),
    );
  }

  protected join(): Promise<void> {
    return this.enter(() => this.api.joinSession(this.joinCode().trim(), this.playerName().trim()));
  }

  private async enter(request: () => ReturnType<ApiService['me']>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      const info: SessionInfo = await firstValueFrom(request());
      this.store.enter(info);
      await this.router.navigate(['/board']);
    } catch (e) {
      this.error.set(this.describe(e));
    } finally {
      this.busy.set(false);
    }
  }

  private describe(e: unknown): string {
    if (e instanceof HttpErrorResponse) {
      if (e.status === 404) {
        return 'No game found with that join code.';
      }
      if (e.status === 0) {
        return 'Cannot reach the server.';
      }
    }
    return 'Something went wrong. Please try again.';
  }
}
