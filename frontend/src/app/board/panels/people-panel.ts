import { Component, input, output, signal } from '@angular/core';
import { Participant } from '../../core/models';

/**
 * Who is in the game. For the GM every player has a button that copies a personal link; opening it brings that
 * player back as themselves (same PC tokens), for example on a new device. The GM also sees who is online and can
 * remove a player who has gone.
 */
@Component({
  selector: 'app-people-panel',
  template: `
    <ul>
      @for (p of participants(); track p.id) {
        <li>
          <span class="name">
            {{ p.displayName }} <small>{{ p.role === 'GM' ? 'GM' : '' }}</small>
          </span>
          @if (rejoinLink() && p.role === 'PLAYER') {
            <span class="actions">
              <button
                type="button"
                class="small"
                [attr.aria-label]="'link for ' + p.displayName"
                title="Copy a personal link that brings this player back as themselves, with their characters"
                (click)="copyLink(p)"
              >
                {{ copied() === p.id ? 'Copied' : 'link' }}
              </button>
              @if (p.connected) {
                <span
                  class="dot"
                  role="img"
                  [attr.aria-label]="p.displayName + ' is connected'"
                  title="Connected"
                ></span>
              } @else {
                <button
                  type="button"
                  class="icon trash"
                  [attr.aria-label]="'remove ' + p.displayName"
                  title="Remove this player; their tokens become GM tokens"
                  (click)="remove.emit(p)"
                >
                  <svg
                    viewBox="0 0 24 24"
                    width="16"
                    height="16"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M3 6h18" />
                    <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                    <path d="M10 11v6" />
                    <path d="M14 11v6" />
                  </svg>
                </button>
              }
            </span>
          }
        </li>
      }
    </ul>
  `,
  styles: `
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
    }
    li {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
    }
    .name {
      overflow-wrap: anywhere;
    }
    .actions {
      display: flex;
      align-items: center;
      gap: 0.4rem;
      flex-shrink: 0;
    }
    .dot {
      width: 0.7rem;
      height: 0.7rem;
      border-radius: 50%;
      background: #46c46a;
      box-shadow: 0 0 0 2px #46c46a40;
    }
    .icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.2rem;
    }
    .trash {
      color: var(--muted);
    }
    .trash:hover {
      color: #e5534b;
    }
  `,
})
export class PeoplePanel {
  readonly participants = input.required<readonly Participant[]>();
  /** GM only: creates the personal rejoin link of a player. Without it no buttons are shown. */
  readonly rejoinLink = input<((participant: Participant) => Promise<string>) | null>(null);
  /** GM only: asks to remove a player (the page confirms first). */
  readonly remove = output<Participant>();

  protected readonly copied = signal<string | null>(null);

  protected async copyLink(participant: Participant): Promise<void> {
    const create = this.rejoinLink();
    if (!create) {
      return;
    }
    const link = await create(participant);
    try {
      await navigator.clipboard.writeText(link);
      this.copied.set(participant.id);
      setTimeout(() => this.copied.set(null), 2000);
    } catch {
      prompt(
        `Send this link to ${participant.displayName}. It brings them back as themselves:`,
        link,
      );
    }
  }
}
