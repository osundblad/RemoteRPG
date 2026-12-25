import { booleanAttribute, Component, input } from '@angular/core';
import { Icon } from './icon';
import { QUIET_LINK_STYLES } from './tea-link';

/** What the links to the feedback page say they are for, as their title. */
export const FEEDBACK_TITLE = 'Something wrong, confusing or missing? Tell the maker of RemoteRPG';

/**
 * The link to the feedback page, in the upper right corner of the home page and of the tools (the generators, the token
 * maker): as quiet as the link for a tea. In a tool it opens a new tab, so that what is being made there stays.
 */
@Component({
  selector: 'app-feedback-link',
  imports: [Icon],
  template: `
    <a
      class="quiet-link"
      href="#/feedback"
      [attr.target]="newTab() ? '_blank' : null"
      [attr.rel]="newTab() ? 'noopener' : null"
      [title]="title"
      ><app-icon name="feedback" [size]="16" />Feedback
      @if (newTab()) {
        <span class="sr-only"> (opens in a new tab)</span>
      }
    </a>
  `,
  styles: QUIET_LINK_STYLES,
})
export class FeedbackLink {
  /** Whether it opens a tab of its own, for a page with work that leaving it would lose. */
  readonly newTab = input(false, { transform: booleanAttribute });
  protected readonly title = FEEDBACK_TITLE;
}
