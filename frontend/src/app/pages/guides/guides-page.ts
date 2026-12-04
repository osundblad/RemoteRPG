import { NgTemplateOutlet } from '@angular/common';
import { Component } from '@angular/core';
import { childrenOf, GuideEntry, guideHref, GuideTrack } from './guide-list';

/** A guide on the map, with the guides that need it under it. */
interface GuideNode {
  entry: GuideEntry;
  children: GuideNode[];
}

/** The map of a track's guides, from the ones to start with down to the ones that need the others. */
function mapOf(track: GuideTrack): GuideNode[] {
  const nodes = (entries: GuideEntry[]): GuideNode[] =>
    entries.map((entry) => ({ entry, children: nodes(childrenOf(entry.id)) }));
  return nodes(childrenOf(null, track));
}

/**
 * The step-by-step guides (`#/guide`): a map of them as a tree, each guide under the one it needs, numbered in the
 * suggested order, so a reader can follow that order or take their own route. Guides still to come are on the map,
 * dashed and not linked. Open to everybody, as the help is.
 */
@Component({
  selector: 'app-guides-page',
  imports: [NgTemplateOutlet],
  template: `
    <main class="page">
      <p class="links"><a href="#/help">Help</a> · <a href="#/about">About RemoteRPG</a></p>
      <h1>Step-by-step guides</h1>
      <p>
        One topic a page, with pictures, to take your games further a step at a time. The numbers
        are a suggested order, but each guide needs only the one above it on the map, so you can
        take your own route. Just starting? The help's
        <a href="#/help#start-here">Start here</a> gets you going in a minute, and the
        <a href="#/help">help</a> has the details of everything.
      </p>
      <h2>For Game Masters</h2>
      <ul class="tree" aria-label="Guides for Game Masters">
        <ng-container *ngTemplateOutlet="branch; context: { $implicit: gm }" />
      </ul>
      <h2>For players</h2>
      <ul class="tree" aria-label="Guides for players">
        <ng-container *ngTemplateOutlet="branch; context: { $implicit: players }" />
      </ul>
    </main>

    <ng-template #branch let-nodes>
      @for (node of nodes; track node.entry.id) {
        <li>
          <span class="card" [class.soon]="!node.entry.markdown">
            @if (node.entry.order) {
              <!-- &ngsp; keeps a space between the parts, for a screen reader (Angular drops the others) -->
              <span class="number">{{ node.entry.order }}</span
              >&ngsp;
            }
            @if (node.entry.markdown) {
              <a [href]="href(node.entry.id)">{{ node.entry.title }}</a>
            } @else {
              <span>{{ node.entry.title }}</span
              >&ngsp;<span class="to-come">to come</span>
            }
            @if (node.entry.milestone) {
              &ngsp;<span class="milestone">★ {{ node.entry.milestone }}</span>
            }
          </span>
          @if (node.children.length) {
            <ul>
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
      /* Where a card's middle is, from the top of its row: the row's gap and half a card. */
      --branch: calc(var(--space-sm) + 1.15rem);
      line-height: 1.5;
    }
    .links {
      float: right;
      margin: 0;
      font-size: var(--text-sm);
    }
    h2 {
      margin-top: 2rem;
    }
    .tree,
    .tree ul {
      list-style: none;
      margin: 0;
      padding: 0;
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
    /* Flowing as text, so a long title wraps on under its number. */
    .card {
      display: inline-block;
      padding: 0.4rem 0.75rem;
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--panel);
    }
    .card.soon {
      border-style: dashed;
      background: none;
      color: var(--muted);
    }
    .number {
      font-weight: 600;
      color: var(--accent);
    }
    .to-come,
    .milestone {
      margin-left: 0.2em;
    }
    .to-come {
      font-size: var(--text-sm);
    }
    .milestone {
      font-size: var(--text-sm);
      font-weight: 600;
      color: var(--gold);
    }
  `,
})
export class GuidesPage {
  protected readonly gm = mapOf('gm');
  protected readonly players = mapOf('player');
  protected readonly href = guideHref;
}
