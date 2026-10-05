import { Component, input, output, signal } from '@angular/core';
import { ConnectionState } from '../core/board-socket.service';
import { Icon } from '../ui/icon';

/** Top bar: campaign, who you are, the invite code (GM), connection status and the leave button. */
@Component({
  selector: 'app-board-header',
  imports: [Icon],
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
        <app-icon name="admin" />
      </button>
    }
    <button
      type="button"
      class="icon"
      aria-label="Settings"
      title="Settings"
      (click)="openSettings.emit()"
    >
      <app-icon name="settings" />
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
