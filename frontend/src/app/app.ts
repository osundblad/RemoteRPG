import { Component, DestroyRef, DOCUMENT, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { guardBrowserMenu } from './core/browser-menu';
import { ConfirmHost } from './ui/confirm';

/**
 * The app: the page of the route, and the questions any page asks through the ConfirmService. The browser's context
 * menu is kept shut but where it helps (see guardBrowserMenu).
 */
@Component({
  selector: 'app-root',
  imports: [RouterOutlet, ConfirmHost],
  template: '<router-outlet /><app-confirm-host />',
})
export class App {
  constructor() {
    inject(DestroyRef).onDestroy(guardBrowserMenu(inject(DOCUMENT)));
  }
}
