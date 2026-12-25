import { Component, computed, inject } from '@angular/core';
import { versionLine } from '../core/app-version';
import { AuthService } from '../core/auth.service';
import { SOURCE_URL } from '../ui/about-credits';
import { CopyButton } from '../ui/copy-button';
import { SupportNav } from './support-nav';

/** Where feedback is mailed: to who makes RemoteRPG, whichever server it is written on. */
export const FEEDBACK_ADDRESS = 'remoterpg@eris.se';

/** Where a security hole is reported, in private (see SECURITY.md). */
export const SECURITY_REPORT_URL = `${SOURCE_URL}/security/advisories/new`;

/**
 * The links that start a mail and a GitHub issue, with the server's version filled in when it is known. Nothing else is
 * ever filled in: not the page's address, which may hold an invitation code, nor anything of the user or the campaign.
 */
export function feedbackLinks(version: string | null): { mail: string; issue: string } {
  const body = version ? `?body=${encodeURIComponent(`\n\n${version}`)}` : '';
  const mailBody = version ? `&body=${encodeURIComponent(`\r\n\r\n${version}`)}` : '';
  return {
    mail: `mailto:${FEEDBACK_ADDRESS}?subject=${encodeURIComponent('RemoteRPG feedback')}${mailBody}`,
    issue: `${SOURCE_URL}/issues/new${body}`,
  };
}

/**
 * How to tell the maker of RemoteRPG what works, what does not and what is missing: by email, which needs no account
 * and is read by nobody else, or as an issue on GitHub, which everybody sees. Open to everybody, linked from the home
 * page, the support pages, the tools and the board's menu. What the page is not for (one's game, one's account, a
 * security hole) says where to turn instead. Links to other sites open new tabs, as the page may be in the board's help tab; the mail's does not, as it
 * would leave an empty one behind with a mail program.
 */
@Component({
  selector: 'app-feedback-page',
  imports: [CopyButton, SupportNav],
  template: `
    <main class="page">
      <app-support-nav current="feedback" />
      <h1>Feedback</h1>
      <p>
        I'm Olle, and I make RemoteRPG in my spare time. I'd love to hear what you think, whether
        you run games or play in them. A single sentence helps.
      </p>
      <ul>
        <li>What works well?</li>
        <li>What is confusing or difficult?</li>
        <li>What is missing?</li>
        <li>What could be better?</li>
      </ul>
      <p>
        If something went wrong, tell me what you were doing and what happened. A screenshot helps,
        but check it first: no invitation codes, no rejoin links, calendar addresses or Discord
        webhook links, and no names or email addresses of people who have not said yes.
      </p>
      <p>English or Swedish are both fine. I read everything, but may be slow to answer.</p>

      <h2>Send an email</h2>
      <p>Only I read it.</p>
      <p class="way">
        <a class="button primary" [href]="links().mail" rel="noreferrer">Write an email</a>
        <span class="address">{{ address }}</span>
        <app-copy-button
          [text]="address"
          label="Copy"
          ariaLabel="Copy the email address"
          tooltip="Copy the email address, to write from your own mail program"
          fieldLabel="Email address"
        />
      </p>

      <h2>Write on GitHub</h2>
      <p>
        Everybody can read it and join in, so not for a security hole:
        <a [href]="securityUrl" target="_blank" rel="noopener noreferrer"
          >report that privately<span class="sr-only"> (opens in a new tab)</span></a
        >. You need a GitHub account.
      </p>
      <p class="way">
        <a class="button" [href]="links().issue" target="_blank" rel="noopener noreferrer"
          >Write on GitHub (public)<span class="sr-only"> (opens in a new tab)</span></a
        >
        <a [href]="issuesUrl" target="_blank" rel="noopener noreferrer"
          >See what others have written<span class="sr-only"> (opens in a new tab)</span></a
        >
      </p>
      @if (version(); as version) {
        <p class="hint filled-in">
          This server's version of RemoteRPG ({{ version }}) is filled in for you. Nothing else
          about you or your game is.
        </p>
      }

      <h2>Is it something else?</h2>
      <ul class="elsewhere">
        <li>
          <strong>Your game</strong>, such as a code that does not work or a character you cannot
          move: ask your Game Master.
        </li>
        <li>
          <strong>Your account, your data, or this server being down:</strong> write to whoever runs
          this server. <a href="#/terms">Terms &amp; privacy</a> says who.
        </li>
        <li>
          <strong>A security hole:</strong> please don't write about it in public. With a GitHub
          account,
          <a [href]="securityUrl" target="_blank" rel="noopener noreferrer"
            >report it privately on GitHub<span class="sr-only"> (opens in a new tab)</span></a
          >.
        </li>
      </ul>
      <app-support-nav end />
    </main>
  `,
  styles: `
    main {
      --page-width: 56rem;
      line-height: 1.5;
    }
    .way {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-sm) var(--space-md);
    }
    /* Selected whole by a click, for whoever copies it by hand. */
    .address {
      user-select: all;
    }
  `,
})
export class FeedbackPage {
  private readonly auth = inject(AuthService);

  protected readonly address = FEEDBACK_ADDRESS;
  protected readonly issuesUrl = `${SOURCE_URL}/issues`;
  protected readonly securityUrl = SECURITY_REPORT_URL;
  /** The version, e.g. "2026-12-15 · c570d8df"; null while it is not known (the server tells approved users only). */
  protected readonly version = computed(() => {
    const version = this.auth.status()?.version;
    return version ? versionLine(version).text.replace(/^Version /, '') : null;
  });
  protected readonly links = computed(() => {
    const version = this.version();
    return feedbackLinks(version ? `Version ${version}` : null);
  });

  constructor() {
    void this.auth.load(); // opened in a tab of its own, nothing has asked yet
  }
}
