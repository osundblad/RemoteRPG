import { DatePipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ConfirmDialog } from '../board/confirm-dialog';
import { ApiService } from '../core/api.service';
import { BoardStore } from '../core/board.store';
import { AdminSession } from '../core/models';

/** GM-only overview and deletion of every campaign stored by this installation. */
@Component({
  selector: 'app-admin-page',
  imports: [DatePipe, ConfirmDialog],
  template: `
    <main>
      <header>
        <div>
          <h1>Game sessions</h1>
          <p>All campaigns stored on this RemoteRPG server.</p>
        </div>
        <button type="button" (click)="router.navigate(['/board'])">Back to board</button>
      </header>

      @if (error(); as message) {
        <p class="error" role="alert">{{ message }}</p>
      }

      @if (loading()) {
        <p class="empty">Loading sessions...</p>
      } @else if (sessions().length === 0) {
        <p class="empty">No game sessions found.</p>
      } @else {
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Campaign</th>
                <th>Game Master</th>
                <th>Join code</th>
                <th>Participants</th>
                <th>Maps</th>
                <th>Images</th>
                <th>Created</th>
                <th><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              @for (session of sessions(); track session.id) {
                <tr [class.current]="session.id === currentSessionId()">
                  <td>
                    <strong>{{ session.name }}</strong>
                    @if (session.id === currentSessionId()) {
                      <span class="current-label">Current</span>
                    }
                    <code class="id">{{ session.id }}</code>
                  </td>
                  <td>{{ session.gameMaster }}</td>
                  <td><code>{{ session.joinCode }}</code></td>
                  <td>{{ session.participantCount }}</td>
                  <td>{{ session.mapCount }}</td>
                  <td>{{ session.imageCount }}</td>
                  <td>{{ session.createdAt | date: 'medium' }}</td>
                  <td>
                    <button
                      type="button"
                      class="danger"
                      [disabled]="deleting()"
                      (click)="sessionToDelete.set(session)"
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </main>

    <app-confirm-dialog
      [open]="sessionToDelete() !== null"
      heading="Delete game session?"
      [message]="
        sessionToDelete()?.id === currentSessionId()
          ? 'This is your current campaign. Deleting it will remove you from the game and return you to the home page. All maps, tokens, drawings, notes, fog, participants, and images will be permanently deleted. This cannot be undone.'
          : 'Campaign ' +
            (sessionToDelete()?.name ?? '') +
            ' and all of its maps, tokens, drawings, notes, fog, participants, and images will be permanently deleted. This cannot be undone.'
      "
      confirmLabel="Delete session"
      (confirmed)="deleteSession()"
      (cancelled)="sessionToDelete.set(null)"
    />
  `,
  styles: `
    main {
      max-width: 1280px;
      margin: 0 auto;
      padding: 2rem 1rem;
    }
    header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      margin-bottom: 1.5rem;
    }
    h1,
    p {
      margin: 0;
    }
    header p,
    .empty {
      color: var(--muted);
    }
    .table-wrap {
      overflow-x: auto;
      border: 1px solid #ffffff22;
      border-radius: 10px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      background: var(--panel);
    }
    th,
    td {
      padding: 0.75rem;
      border-bottom: 1px solid #ffffff16;
      text-align: left;
      white-space: nowrap;
    }
    th {
      color: var(--muted);
      font-size: 0.8rem;
    }
    tbody tr:last-child td {
      border-bottom: 0;
    }
    tbody tr.current {
      background: #ffffff0a;
    }
    td:first-child {
      white-space: normal;
      min-width: 14rem;
    }
    .id {
      display: block;
      margin-top: 0.25rem;
      color: var(--muted);
      font-size: 0.7rem;
    }
    .current-label {
      display: inline-block;
      margin-left: 0.5rem;
      padding: 0.1rem 0.4rem;
      border-radius: 999px;
      background: var(--accent);
      color: #fff;
      font-size: 0.7rem;
      font-weight: 600;
      vertical-align: middle;
    }
    .error {
      margin-bottom: 1rem;
      color: #ff8a8a;
    }
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
      border: 0;
    }
  `,
})
export class AdminPage implements OnInit {
  private readonly api = inject(ApiService);
  private readonly store = inject(BoardStore);
  protected readonly router = inject(Router);

  protected readonly sessions = signal<readonly AdminSession[]>([]);
  protected readonly sessionToDelete = signal<AdminSession | null>(null);
  protected readonly loading = signal(true);
  protected readonly deleting = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly currentSessionId = computed(() => this.store.me()?.sessionId ?? null);

  async ngOnInit(): Promise<void> {
    try {
      this.sessions.set(await firstValueFrom(this.api.adminSessions()));
    } catch {
      this.error.set('Could not load game sessions.');
    } finally {
      this.loading.set(false);
    }
  }

  protected async deleteSession(): Promise<void> {
    const session = this.sessionToDelete();
    if (!session || this.deleting()) {
      return;
    }
    this.deleting.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(this.api.deleteAdminSession(session.id));
      this.sessionToDelete.set(null);
      if (session.id === this.store.me()?.sessionId) {
        await this.store.leave();
        await this.router.navigate(['/']);
        return;
      }
      this.sessions.update((all) => all.filter((item) => item.id !== session.id));
    } catch {
      this.error.set('Could not delete the game session.');
    } finally {
      this.deleting.set(false);
    }
  }
}
