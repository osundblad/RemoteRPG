import { Component, input, output, signal } from '@angular/core';
import { ConnectionState } from '../core/board-socket.service';

/** Top bar: campaign, who you are, the invite code (GM), connection status and the leave button. */
@Component({
  selector: 'app-board-header',
  template: `
    <strong>{{ sessionName() }}</strong>
    <span class="who">{{ displayName() }} ({{ isGm() ? 'Game Master' : 'Player' }})</span>
    @if (isGm() && joinCode(); as code) {
      <span class="invite">
        Join code <code>{{ code }}</code>
        <button type="button" class="small" (click)="copyInvite(code)">
          {{ copied() ? 'Copied' : 'Copy invite link' }}
        </button>
      </span>
    }
    <span class="spacer"></span>
    <span class="conn" [class.ok]="connection() === 'connected'">
      {{ connection() === 'connected' ? 'Connected' : 'Reconnecting...' }}
    </span>
    <button type="button" class="small" (click)="leave.emit()">Leave</button>
    @if (isGm()) {
      <button
        type="button"
        class="icon"
        aria-label="Admin"
        title="Admin"
        (click)="openAdmin.emit()"
      >
        <svg
          viewBox="0 0 24 24"
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M4 5h16M4 12h16M4 19h16" />
          <circle cx="7" cy="5" r="1.5" fill="currentColor" />
          <circle cx="16" cy="12" r="1.5" fill="currentColor" />
          <circle cx="10" cy="19" r="1.5" fill="currentColor" />
        </svg>
      </button>
    }
    <button
      type="button"
      class="icon"
      aria-label="Settings"
      title="Settings"
      (click)="openSettings.emit()"
    >
      <svg
        viewBox="0 0 24 24"
        width="18"
        height="18"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="3" />
        <path
          d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"
        />
      </svg>
    </button>
  `,
  styles: `
    :host {
      display: flex;
      align-items: center;
      gap: 1rem;
      padding: 0.5rem 1rem;
      background: var(--panel);
      flex-wrap: wrap;
    }
    .spacer {
      flex: 1;
    }
    .who,
    .conn {
      color: var(--muted);
      font-size: 0.9rem;
    }
    .conn.ok {
      color: #46c46a;
    }
    .invite code {
      background: #000;
      padding: 0.15rem 0.45rem;
      border-radius: 6px;
      letter-spacing: 0.1em;
    }
    .icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.35rem;
    }
  `,
})
export class BoardHeader {
  readonly sessionName = input.required<string>();
  readonly displayName = input.required<string>();
  readonly isGm = input.required<boolean>();
  readonly joinCode = input<string | null>(null);
  readonly connection = input.required<ConnectionState>();
  readonly leave = output<void>();
  readonly openAdmin = output<void>();
  readonly openSettings = output<void>();

  protected readonly copied = signal(false);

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
}
