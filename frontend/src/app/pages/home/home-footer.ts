import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FEEDBACK_TITLE } from '../../ui/feedback-link';

/**
 * The quiet links at the bottom of the home page: the tools on the left (help, the step-by-step guides, the
 * generators, the token maker, the image library), on the right feedback and the server's own pages (about, the terms
 * of use and what it keeps about you). What each is for shows as its title.
 */
@Component({
  selector: 'app-home-footer',
  imports: [RouterLink],
  template: `
    <footer class="tools">
      <nav class="links" aria-label="Tools">
        <a routerLink="/help" title="How everything works">Help</a>
        <a routerLink="/guide" title="One topic a page, with pictures, in a suggested order"
          >Step-by-step guides</a
        >
        <a
          routerLink="/backgrounds"
          title="Seamless map backgrounds of grass, stone, water and more"
          >Background generator</a
        >
        <a
          routerLink="/objects"
          title="Trees, ponds, pools, furniture, statues, buildings, effects, barrels and chests for your maps"
          >Object generator</a
        >
        <a routerLink="/tokens" title="Round tokens with a border, cut out of your own pictures"
          >Token maker</a
        >
        <a
          routerLink="/library"
          title="Ready-made pictures for objects, tokens and backgrounds, once you are signed in or in a campaign"
          >Image library</a
        >
      </nav>
      <nav class="links" aria-label="About this server">
        <a routerLink="/feedback" [title]="feedbackTitle">Feedback</a>
        <a routerLink="/about" title="Who made it, and the open source it is made with">About</a>
        <a routerLink="/terms" title="The rules of this server, and what it keeps about you"
          >Terms &amp; privacy</a
        >
      </nav>
    </footer>
  `,
  styles: `
    :host {
      display: block;
    }
    /* Quiet links at the bottom, the tools on the left and the server's pages on the right. */
    .tools {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: var(--space-md);
      padding-top: var(--space-lg);
      border-top: 1px solid var(--border);
      font-size: var(--text-sm);
    }
    .links {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
    }
    .links a {
      color: var(--muted);
      text-decoration: none;
    }
    .links a:hover {
      color: var(--text);
      text-decoration: underline;
    }
    .links a + a::before {
      content: '•';
      display: inline-block;
      margin: 0 var(--space-md);
      color: var(--muted);
    }
  `,
})
export class HomeFooter {
  protected readonly feedbackTitle = FEEDBACK_TITLE;
}
