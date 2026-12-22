import { booleanAttribute, Component, input } from '@angular/core';
import { DescriptionTip } from './description-tip';
import { Icon } from '../ui/icon';

/** What the shield says, everywhere it is shown: the tooltip, screen readers and the help page. */
export const ADMIN_OF_THIS_SERVER = 'Admin of this server';

/**
 * The shield by the name of an admin of the server, drawn from their account (never from their name, which can hold no
 * emoji that would pass for it). Says what it is to screen readers, and in a tooltip on hover, and on focus where it
 * is {@link focusable} (in the people list, not on each line of the dice log, which would add a stop per line).
 */
@Component({
  selector: 'app-admin-mark',
  imports: [DescriptionTip, Icon],
  template: `<span
    #mark
    class="admin-mark"
    role="img"
    [attr.aria-label]="label"
    [attr.tabindex]="focusable() ? 0 : null"
    ><app-icon name="shield" [size]="14" /><app-description-tip
      compact
      [anchor]="mark"
      [description]="label"
  /></span>`,
  styles: `
    :host {
      display: inline-flex;
    }
    .admin-mark {
      display: inline-flex;
      color: var(--accent);
      vertical-align: middle;
    }
  `,
})
export class AdminMark {
  /** Whether the shield takes keyboard focus, which shows its tooltip. */
  readonly focusable = input(false, { transform: booleanAttribute });
  protected readonly label = ADMIN_OF_THIS_SERVER;
}
