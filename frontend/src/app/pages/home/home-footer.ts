import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FEEDBACK_TITLE } from '../../ui/feedback-link';

/**
 * The quiet links at the bottom of the home page, in three groups: help (with the step-by-step guides), the tools (the
 * generators, the token maker, the picture tool, the image library), and what is about the app and the server (about, the terms of use
 * and what it keeps about you, feedback). What each is for shows as its title.
 */
@Component({
  selector: 'app-home-footer',
  imports: [RouterLink],
  template: `
    <footer>
      <nav class="groups" aria-label="More pages">
        <ul class="plain-list" role="list" aria-label="Help">
          <li><a routerLink="/help" title="How everything works">Help</a></li>
          <li>
            <a routerLink="/guide" title="One topic a page, with pictures, in a suggested order"
              >Step-by-step guides</a
            >
          </li>
        </ul>
        <ul class="plain-list" role="list" aria-label="Tools">
          <li>
            <a
              routerLink="/backgrounds"
              title="Seamless map backgrounds of grass, stone, water and more"
              >Background generator</a
            >
          </li>
          <li>
            <a
              routerLink="/objects"
              title="Trees, ponds, pools, furniture, statues, buildings, effects, barrels and chests for your maps"
              >Object generator</a
            >
          </li>
          <li>
            <a routerLink="/tokens" title="Round tokens with a border, cut out of your own pictures"
              >Token maker</a
            >
          </li>
          <li>
            <a routerLink="/picture-tool" title="Crop a picture or make its file smaller"
              >Picture tool</a
            >
          </li>
          <li>
            <a
              routerLink="/library"
              title="Ready-made pictures for objects, tokens and backgrounds, once you are signed in or in a campaign"
              >Image library</a
            >
          </li>
        </ul>
        <ul class="plain-list" role="list" aria-label="About RemoteRPG">
          <li>
            <a routerLink="/about" title="Who made it, and the open source it is made with"
              >About</a
            >
          </li>
          <li>
            <a routerLink="/terms" title="The rules of this server, and what it keeps about you"
              >Terms &amp; privacy</a
            >
          </li>
          <li><a routerLink="/feedback" [title]="feedbackTitle">Feedback</a></li>
        </ul>
      </nav>
    </footer>
  `,
  styles: `
    :host {
      display: block;
    }
    /* Quiet links on one line, the groups set apart by the room between them; a group that does not fit goes below. */
    .groups {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: var(--space-sm) var(--space-2xl);
      padding-top: var(--space-lg);
      border-top: 1px solid var(--border);
      font-size: var(--text-sm);
    }
    ul {
      display: flex;
      flex-wrap: wrap;
    }
    li {
      white-space: nowrap;
    }
    a {
      color: var(--muted);
      text-decoration: none;
    }
    a:hover {
      color: var(--text);
      text-decoration: underline;
    }
    /* Beside the link, not in it, and not read out. */
    li + li::before {
      content: '•' / '';
      margin: 0 var(--space-sm);
      color: var(--muted);
    }
  `,
})
export class HomeFooter {
  protected readonly feedbackTitle = FEEDBACK_TITLE;
}
