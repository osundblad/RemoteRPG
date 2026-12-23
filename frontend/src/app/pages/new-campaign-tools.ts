import { Component, computed, inject, input, OnInit } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { ALL_TOOLS, BoardTool, TOOL_INFO, toolNames } from '../core/board-tools';
import { ToolDefaults } from '../core/tool-defaults';
import { Icon } from '../ui/icon';

/**
 * The tools of the board a campaign the user creates starts with, on the Settings page (for those who may create
 * one) and folded in the home page's create form: a checklist with an "All tools" row above it, saved as soon as it
 * is changed, with the account when signed in (it follows them to every device) or else in this browser. A campaign keeps its own set after it is made.
 */
@Component({
  selector: 'app-new-campaign-tools',
  imports: [Icon, NgTemplateOutlet],
  template: `
    <ng-template #list>
      <p class="saved" aria-live="polite">
        {{ defaults.savedWithAccount() ? 'Saved with your account.' : 'Saved in this browser.' }}
      </p>
      <ul [attr.aria-labelledby]="compact() ? null : 'new-campaign-tools-heading'">
        <li class="all">
          <label class="field check">
            <input
              type="checkbox"
              [checked]="allOn()"
              [indeterminate]="someOn()"
              [disabled]="!defaults.known()"
              (change)="setAll($event)"
            />
            <span class="name">All tools</span>
          </label>
        </li>
        @for (tool of tools; track tool) {
          <li>
            <label class="field check">
              <input
                type="checkbox"
                [checked]="has(tool)"
                [disabled]="!defaults.known()"
                (change)="set(tool, $event)"
              />
              <app-icon [name]="info[tool].icon" [size]="16" />
              <span class="name">{{ info[tool].label }}</span>
              @if (!compact()) {
                <span class="hint">{{ info[tool].purpose }}</span>
              }
            </label>
          </li>
        }
      </ul>
    </ng-template>
    @if (compact()) {
      <details>
        <summary>
          Tools on the board: {{ names() }}
          <span class="change">Change</span>
        </summary>
        <p class="hint keeps">Each campaign keeps its own; change it on its Campaign page.</p>
        <ng-container *ngTemplateOutlet="list" />
      </details>
    } @else {
      <h2 id="new-campaign-tools-heading">Tools on the board in new campaigns</h2>
      <p class="hint">
        Each campaign you create starts with these; you change a campaign's own on its Campaign page
        or with the + below its icons on the board. Play, Map, PCs/NPCs and Dice are always there.
      </p>
      <ng-container *ngTemplateOutlet="list" />
    }
  `,
  styles: `
    summary {
      color: var(--muted);
      font-size: var(--text-sm);
      cursor: pointer;
    }
    .change {
      margin-left: var(--space-xs);
      color: var(--accent-text);
      text-decoration: underline;
    }
    details[open] summary {
      margin-bottom: var(--space-sm);
    }
    h2,
    p {
      margin: 0 0 var(--space-xs);
    }
    .saved {
      color: var(--muted);
      font-size: var(--text-sm);
    }
    ul {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      margin: var(--space-sm) 0 0;
      padding: 0;
      list-style: none;
    }
    li.all {
      padding-bottom: var(--space-xs);
      border-bottom: 1px solid var(--tint);
    }
    label.check {
      gap: var(--space-sm);
    }
    label.check app-icon {
      flex-shrink: 0;
      color: var(--muted);
    }
    .name {
      min-width: 5.5rem;
      font-weight: 600;
    }
  `,
})
export class NewCampaignTools implements OnInit {
  /**
   * In the create form on the home page: a fold that names the tools, holding the checklist without heading, words or
   * purposes.
   */
  readonly compact = input(false);
  protected readonly defaults = inject(ToolDefaults);
  protected readonly tools: readonly BoardTool[] = ALL_TOOLS;
  protected readonly info = TOOL_INFO;

  /** The tools in words, for the fold: "Draw and Sheet"; "none". */
  protected readonly names = computed(() =>
    this.defaults.tools().length ? toolNames(this.defaults.tools()) : 'none',
  );
  protected readonly allOn = computed(() => this.defaults.tools().length === ALL_TOOLS.length);
  protected readonly someOn = computed(() => !this.allOn() && this.defaults.tools().length > 0);

  ngOnInit(): void {
    void this.defaults.load();
  }

  protected has(tool: BoardTool): boolean {
    return this.defaults.tools().includes(tool);
  }

  protected set(tool: BoardTool, event: Event): void {
    const on = (event.target as HTMLInputElement).checked;
    const others = this.defaults.tools().filter((t) => t !== tool);
    void this.defaults.save(on ? [...others, tool] : others);
  }

  protected setAll(event: Event): void {
    void this.defaults.save((event.target as HTMLInputElement).checked ? ALL_TOOLS : []);
  }
}
