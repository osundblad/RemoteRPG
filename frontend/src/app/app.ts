import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ConfirmHost } from './ui/confirm';

/** The app: the page of the route, and the questions any page asks through the ConfirmService. */
@Component({
  selector: 'app-root',
  imports: [RouterOutlet, ConfirmHost],
  template: '<router-outlet /><app-confirm-host />',
})
export class App {}
