import { Component, DestroyRef, DOCUMENT, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { guardBrowserMenu } from './core/browser-menu';
import { ConfirmHost } from './ui/confirm';
import { NoticeHost } from './ui/notices';

/**
 * The app: the page of the route, the questions any page asks through the ConfirmService, and the notices of what was
 * just done that any page tells through the NoticeService. The browser's context menu is kept shut but where it helps
 * (see guardBrowserMenu).
 */
@Component({
  selector: 'app-root',
  imports: [RouterOutlet, ConfirmHost, NoticeHost],
  template: '<router-outlet /><app-notice-host /><app-confirm-host />',
})
export class App {
  constructor() {
    inject(DestroyRef).onDestroy(guardBrowserMenu(inject(DOCUMENT)));
  }
}
