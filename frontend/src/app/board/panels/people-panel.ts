import { Component, input, signal } from '@angular/core';
import { Participant } from '../../core/models';

/**
 * Who is in the game. For the GM every player has a button that copies a personal link; opening it brings that
 * player back as themselves (same PC tokens), for example on a new device.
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
            <button
              type="button"
              class="small"
              [attr.aria-label]="'Copy rejoin link for ' + p.displayName"
              title="Copy a personal link that brings this player back as themselves, with their characters"
              (click)="copyLink(p)"
            >
              {{ copied() === p.id ? 'Copied' : 'Copy rejoin link' }}
            </button>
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
  `,
})
export class PeoplePanel {
  readonly participants = input.required<readonly Participant[]>();
  /** GM only: creates the personal rejoin link of a player. Without it no buttons are shown. */
  readonly rejoinLink = input<((participant: Participant) => Promise<string>) | null>(null);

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
