import { Component, input } from '@angular/core';
import { Icon } from './icon';

/** An open-source project RemoteRPG is made with: its name, where it lives, and its licence. */
export interface Project {
  name: string;
  url: string;
  licence: string;
}

/** Who made RemoteRPG. */
export const AUTHOR = 'Olle Sundblad';

/** Where RemoteRPG's source code is. */
export const SOURCE_URL = 'https://github.com/osundblad/RemoteRPG';

/** Where the background artwork (the picture behind Join a game on the home page) comes from. */
export const ARTWORK_CREDIT = 'Background artwork generated with OpenAI ChatGPT.';

/** The open-source projects RemoteRPG is made with: the server, the browser app, the hosting, building and testing. */
export const OPEN_SOURCE: readonly Project[] = [
  { name: 'Spring Boot', url: 'https://spring.io/projects/spring-boot', licence: 'Apache-2.0' },
  { name: 'Hibernate ORM', url: 'https://hibernate.org/orm/', licence: 'Apache-2.0' },
  { name: 'PostgreSQL', url: 'https://www.postgresql.org', licence: 'PostgreSQL License' },
  { name: 'Flyway', url: 'https://github.com/flyway/flyway', licence: 'Apache-2.0' },
  { name: 'Project Lombok', url: 'https://projectlombok.org', licence: 'MIT' },
  {
    name: 'Eclipse Temurin (OpenJDK)',
    url: 'https://adoptium.net',
    licence: 'GPL-2.0 with the Classpath Exception',
  },
  { name: 'Angular', url: 'https://angular.dev', licence: 'MIT' },
  { name: 'RxJS', url: 'https://rxjs.dev', licence: 'Apache-2.0' },
  { name: 'tslib', url: 'https://github.com/microsoft/tslib', licence: '0BSD' },
  { name: 'PixiJS', url: 'https://pixijs.com', licence: 'MIT' },
  { name: 'STOMP.js', url: 'https://github.com/stomp-js/stompjs', licence: 'Apache-2.0' },
  { name: 'marked', url: 'https://marked.js.org', licence: 'MIT' },
  {
    name: 'DOMPurify',
    url: 'https://github.com/cure53/DOMPurify',
    licence: 'Apache-2.0 or MPL-2.0',
  },
  { name: 'JSON5', url: 'https://json5.org', licence: 'MIT' },
  { name: 'YAML', url: 'https://eemeli.org/yaml/', licence: 'ISC' },
  { name: 'Rough.js', url: 'https://roughjs.com', licence: 'MIT' },
  { name: 'Caddy', url: 'https://caddyserver.com', licence: 'Apache-2.0' },
  { name: 'Docker', url: 'https://www.docker.com', licence: 'Apache-2.0' },
  { name: 'TypeScript', url: 'https://www.typescriptlang.org', licence: 'Apache-2.0' },
  { name: 'Apache Maven', url: 'https://maven.apache.org', licence: 'Apache-2.0' },
  { name: 'JUnit', url: 'https://junit.org', licence: 'EPL-2.0' },
  { name: 'Testcontainers', url: 'https://testcontainers.com', licence: 'MIT' },
  { name: 'Vitest', url: 'https://vitest.dev', licence: 'MIT' },
];

/**
 * Who made RemoteRPG, where its source code is (on GitHub), and the open-source projects it is made with, each a link in a new tab with its licence: the
 * About page and the About dialog on the board show it. What is projected follows the thanks, in the same paragraph
 * (where to read more, as links that suit the page or the dialog).
 */
@Component({
  selector: 'app-about-credits',
  imports: [Icon],
  template: `
    <p class="author">Made by {{ author }}.</p>
    <p class="source">
      <a [href]="sourceUrl" target="_blank" rel="noopener">
        <app-icon name="github" [size]="18" />{{ sourceText }}
      </a>
    </p>
    <p class="artwork">{{ artwork }}</p>
    <p>
      RemoteRPG is made with these open-source projects. Thank you to everybody behind them.
      <ng-content />
    </p>
    @if (headingLevel() === 2) {
      <h2>Open source</h2>
    } @else {
      <h3>Open source</h3>
    }
    <ul class="projects">
      @for (project of projects; track project.name) {
        <li>
          <a [href]="project.url" target="_blank" rel="noopener">{{ project.name }}</a>
          <span class="licence">{{ project.licence }}</span>
        </li>
      }
    </ul>
  `,
  styles: `
    :host {
      display: block;
      line-height: 1.5;
    }
    .author {
      font-size: var(--text-lg);
    }
    .source a {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs);
    }
    h2,
    h3 {
      margin-top: 2rem;
      padding-bottom: var(--space-xs);
      border-bottom: 1px solid var(--border);
    }
    .projects {
      padding-left: var(--space-lg);
    }
    /* In a dialog, two columns, so the list and the dialog's Close fit a laptop's window. */
    :host(.two-columns) h3 {
      margin-top: var(--space-lg);
    }
    :host(.two-columns) .projects {
      columns: 2;
      column-gap: var(--space-xl);
    }
    :host(.two-columns) .projects li {
      break-inside: avoid;
    }
    .projects a {
      font-weight: 600;
    }
    .licence {
      margin-left: var(--space-sm);
      font-size: var(--text-sm);
      color: var(--muted);
    }
  `,
})
export class AboutCredits {
  /** The level of the "Open source" heading: 2 on the page, under its h1; 3 in a dialog, under its h2. */
  readonly headingLevel = input<2 | 3>(2);
  protected readonly author = AUTHOR;
  protected readonly sourceUrl = SOURCE_URL;
  /** The link's text: the address without its scheme, e.g. "github.com/osundblad/RemoteRPG". */
  protected readonly sourceText = SOURCE_URL.replace(/^https:\/\//, '');
  protected readonly artwork = ARTWORK_CREDIT;
  protected readonly projects = OPEN_SOURCE;
}
