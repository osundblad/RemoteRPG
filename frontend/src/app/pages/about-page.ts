import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AboutCredits } from '../ui/about-credits';
import { SupportNav } from './support-nav';

/**
 * Who made RemoteRPG, and the open-source projects it is made with, as a list (the projects the object generator's
 * objects are ported from are credited on that page). Open to everybody, linked from the home page and the help; the
 * board shows the same in a dialog.
 */
@Component({
  selector: 'app-about-page',
  imports: [RouterLink, AboutCredits, SupportNav],
  template: `
    <main class="page">
      <app-support-nav current="about" />
      <h1>About RemoteRPG</h1>
      <app-about-credits>
        <a routerLink="/help">The help</a> tells how everything works; the
        <a routerLink="/objects">object generator</a>'s own <strong>About</strong> credits the
        projects its trees and stones are ported from.
      </app-about-credits>
      <p class="terms">
        Using RemoteRPG here is governed by its <a routerLink="/terms">terms of use</a>, which also
        say what it keeps about you.
      </p>
      <app-support-nav end />
    </main>
  `,
  styles: `
    main {
      --page-width: 56rem;
    }
  `,
})
export class AboutPage {}
