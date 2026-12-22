import { NgTemplateOutlet } from '@angular/common';
import { Component } from '@angular/core';
import { SupportNav } from '../support-nav';
import { childrenOf, GUIDE_GROUPS, GuideEntry, guideHref, topsOf } from './guide-list';

/** A guide on the map, with the guides that need it under it. */
interface GuideNode {
  entry: GuideEntry;
  children: GuideNode[];
}

/** The map of these guides, each with the guides of its own group that need it under it. */
function mapOf(entries: GuideEntry[]): GuideNode[] {
  return entries.map((entry) => ({
    entry,
    children: mapOf(childrenOf(entry.id).filter((child) => child.group === entry.group)),
  }));
}

/**
 * The step-by-step guides (`#/guide`): the Game Masters' in groups by what they are about, each group a tree with every
 * guide under the one it needs, and what each guide gets its reader; then the players'. The suggested order is not
 * shown here, where it would jump between the groups: each guide leads on to the next one in it. Open to everybody, as
 * the help is.
 */
@Component({
  selector: 'app-guides-page',
  imports: [NgTemplateOutlet, SupportNav],
  template: `
    <main class="page">
      <app-support-nav current="guide" />
      <h1>Step-by-step guides</h1>
      <p>
        One topic a page, to take your games further a step at a time. Follow the first steps, then
        go on with what your game needs: a guide only needs the first steps and the one it hangs
        under. Each ends with a link to the next one in our suggested order. Just starting? The
        help's <a href="#/help#start-here">Start here</a> gets you going in a minute, and the
        <a href="#/help">help</a> has the details of everything.
      </p>
      <h2>For Game Masters</h2>
      @for (group of groups; track group.id) {
        <h3>{{ group.title }}</h3>
        <ul class="plain-list tree" [attr.aria-label]="group.title">
          <ng-container *ngTemplateOutlet="branch; context: { $implicit: group.guides }" />
        </ul>
      }
      <h2>For players</h2>
      <ul class="plain-list tree" aria-label="Guides for players">
        <ng-container *ngTemplateOutlet="branch; context: { $implicit: players }" />
      </ul>
      <app-support-nav end />
    </main>

    <ng-template #branch let-nodes>
      @for (node of nodes; track node.entry.id) {
        <li>
          <div class="card">
            <a [href]="href(node.entry.id)">{{ node.entry.title }}</a>
            @if (node.entry.milestone) {
              <!-- &ngsp; keeps a space between the parts, for a screen reader (Angular drops the others) -->
              &ngsp;<span class="milestone">★ {{ node.entry.milestone }}</span>
            }
            <p class="goal">{{ node.entry.goal }}</p>
          </div>
          @if (node.children.length) {
            <ul class="plain-list">
              <ng-container *ngTemplateOutlet="branch; context: { $implicit: node.children }" />
            </ul>
          }
        </li>
      }
    </ng-template>
  `,
  styles: `
    main {
      --page-width: 56rem;
      --line: 2px solid var(--border-strong);
      /* Where a card's title is, from the top of its row: the row's gap and half the title's line. */
      --branch: calc(var(--space-sm) + 1.15rem);
      line-height: 1.5;
    }
    h2 {
      margin-top: 2rem;
    }
    h3 {
      margin: 1.5rem 0 0;
    }
    .tree ul {
      padding-left: 1.25rem;
    }
    .tree li {
      position: relative;
      padding-top: var(--space-sm);
    }
    /* A guide under another: a line down from the one above, and a branch to its card. */
    .tree ul > li {
      padding-left: 1.5rem;
    }
    .tree ul > li::before {
      content: '';
      position: absolute;
      left: 0;
      top: 0;
      bottom: 0;
      border-left: var(--line);
    }
    .tree ul > li:last-child::before {
      bottom: auto;
      height: var(--branch);
    }
    .tree ul > li::after {
      content: '';
      position: absolute;
      left: 0;
      top: var(--branch);
      width: 1.25rem;
      border-top: var(--line);
    }
    .card {
      max-width: 42rem;
      padding: 0.4rem 0.75rem;
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--panel);
    }
    .goal {
      margin: 0;
      font-size: var(--text-sm);
      color: var(--muted);
    }
    .milestone {
      margin-left: 0.2em;
      font-size: var(--text-sm);
      font-weight: 600;
      color: var(--gold);
    }
  `,
})
export class GuidesPage {
  protected readonly groups = GUIDE_GROUPS.map((group) => ({
    ...group,
    guides: mapOf(topsOf(group.id)),
  }));
  protected readonly players = mapOf(childrenOf(null, 'player'));
  protected readonly href = guideHref;
}
