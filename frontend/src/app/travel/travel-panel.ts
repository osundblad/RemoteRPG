import { Component, computed, inject, model } from '@angular/core';
import type { Tool } from '../board/pixi/tools';
import { BoardTravel } from '../pages/board/board-travel';
import { Icon } from '../ui/icon';
import { IconName } from '../ui/icons';
import { HexDetails } from './hex-details';
import { JourneyPanel } from './journey-panel';

interface TravelButton {
  readonly tool: Tool;
  readonly label: string;
  readonly icon: IconName;
  readonly hint: string;
}

const BUTTONS: readonly TravelButton[] = [
  {
    tool: 'explore',
    label: 'Mark as explored',
    icon: 'hex-explored',
    hint: 'press and drag over hexes to show them to the players.',
  },
  {
    tool: 'unexplore',
    label: 'Mark as unexplored',
    icon: 'hex-unexplored',
    hint: 'press and drag over hexes to hide them from the players.',
  },
];

/**
 * The Travel section of a travel map: for the GM the tools that mark hexes as explored or not, and for everybody what
 * there is in the hex picked, or else in the one the selected party is in.
 */
@Component({
  selector: 'app-travel-panel',
  imports: [HexDetails, Icon, JourneyPanel],
  template: `
    @if (travel.mayChange()) {
      <div class="tools" role="group" aria-label="Mark hexes">
        @for (button of buttons; track button.tool) {
          <button
            type="button"
            class="icon"
            [attr.aria-label]="button.label"
            [attr.aria-pressed]="tool() === button.tool"
            [class.active]="tool() === button.tool"
            [title]="button.label + ': ' + button.hint"
            (click)="tool.set(button.tool)"
          >
            <app-icon [name]="button.icon" />
          </button>
        }
      </div>
      @if (picked(); as button) {
        <p class="hint tool-caption" role="status">
          <strong>{{ button.label }}:</strong> {{ button.hint }}
        </p>
      }
      @if (!started()) {
        <p class="hint">
          {{
            travel.party()?.kind === 'NPC'
              ? 'Click the hex to place ' + travel.party()!.name + ' in.'
              : 'Paint the land, then click where the party starts.'
          }}
        </p>
      } @else if (tool() === 'select') {
        <p class="hint">Click a hex to read about it, or to send the party there.</p>
      }
    } @else if (travel.isGm()) {
      <p class="hint">Click a hex to read about it.</p>
    } @else {
      <p class="hint">Click a hex to read about it, or to suggest the way there.</p>
    }
    <app-journey-panel />
    @if (travel.here(); as hex) {
      <section class="here" aria-label="Here">
        <h3 class="caps-label">{{ travel.picked() ? 'The hex picked' : 'Here' }}</h3>
        <app-hex-details [facts]="hex" notes />
      </section>
    }
  `,
  styles: `
    /* The parts lie in the section's column as if they were its own. */
    :host {
      display: contents;
    }
    .hint {
      margin: 0;
    }
    .tools {
      display: flex;
      gap: var(--space-xs);
    }
    .tools button {
      flex: 1 1 0;
      min-width: 0;
      padding-inline: 0;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .here {
      padding: var(--space-sm);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
    }
    h3 {
      margin: 0 0 var(--space-xs);
    }
  `,
})
export class TravelPanel {
  /** The tool in hand; Travel is the ordinary move tool, which picks hexes on a travel map. */
  readonly tool = model.required<Tool>();
  protected readonly travel = inject(BoardTravel);
  protected readonly buttons = BUTTONS;
  protected readonly picked = computed(() => BUTTONS.find((b) => b.tool === this.tool()));
  protected readonly started = computed(() => this.travel.party()?.hex != null);
}
