import { NgTemplateOutlet } from '@angular/common';
import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

/** An open-source project RemoteRPG uses: its name, where it lives, its licence, and what it does here. */
export interface Credit {
  name: string;
  url: string;
  licence: string;
  use: string;
}

/** Projects grouped by where they are used. */
export interface CreditGroup {
  heading: string;
  credits: readonly Credit[];
}

/** Who made RemoteRPG. */
export const AUTHOR = 'Olle Sundblad';

/** Projects whose code or designs are taken into RemoteRPG itself, ported or built upon. */
export const IMPORTANT: readonly Credit[] = [
  {
    name: 'EZ-Tree',
    url: 'https://github.com/dgreenheck/ez-tree',
    licence: 'MIT, © 2024 Daniel Greenheck',
    use:
      "How the object generator's trees grow, branch by branch, and its tree presets: ported to TypeScript and drawn " +
      'from above, for the Lifelike trees and the EZ-Tree tab.',
  },
];

/** The frameworks, libraries and services RemoteRPG runs on, by where they are used. */
export const STANDARD: readonly CreditGroup[] = [
  {
    heading: 'Server',
    credits: [
      {
        name: 'Spring Boot',
        url: 'https://spring.io/projects/spring-boot',
        licence: 'Apache-2.0',
        use: 'The server: web, WebSocket (STOMP), security, sign-in (OAuth2), sessions and data access.',
      },
      {
        name: 'Hibernate ORM',
        url: 'https://hibernate.org/orm/',
        licence: 'Apache-2.0',
        use: 'Reading and writing the database (JPA).',
      },
      {
        name: 'PostgreSQL',
        url: 'https://www.postgresql.org',
        licence: 'PostgreSQL License',
        use: 'The database, and its JDBC driver.',
      },
      {
        name: 'Flyway',
        url: 'https://github.com/flyway/flyway',
        licence: 'Apache-2.0',
        use: "The database's migrations.",
      },
      {
        name: 'Project Lombok',
        url: 'https://projectlombok.org',
        licence: 'MIT',
        use: 'Shorter Java, when the server is built.',
      },
      {
        name: 'Eclipse Temurin (OpenJDK)',
        url: 'https://adoptium.net',
        licence: 'GPL-2.0 with the Classpath Exception',
        use: 'The Java the server runs on.',
      },
    ],
  },
  {
    heading: 'Browser',
    credits: [
      {
        name: 'Angular',
        url: 'https://angular.dev',
        licence: 'MIT',
        use: 'The app in the browser.',
      },
      {
        name: 'RxJS',
        url: 'https://rxjs.dev',
        licence: 'Apache-2.0',
        use: 'Streams of events and replies from the server.',
      },
      {
        name: 'tslib',
        url: 'https://github.com/microsoft/tslib',
        licence: '0BSD',
        use: "TypeScript's helpers in the built app.",
      },
      {
        name: 'PixiJS',
        url: 'https://pixijs.com',
        licence: 'MIT',
        use: 'Draws the board: maps, tokens, walls, drawings and fog.',
      },
      {
        name: 'STOMP.js',
        url: 'https://github.com/stomp-js/stompjs',
        licence: 'Apache-2.0',
        use: 'The live connection to the server.',
      },
      {
        name: 'marked',
        url: 'https://marked.js.org',
        licence: 'MIT',
        use: 'Markdown in notes, descriptions and the help.',
      },
      {
        name: 'DOMPurify',
        url: 'https://github.com/cure53/DOMPurify',
        licence: 'Apache-2.0 or MPL-2.0',
        use: 'Makes that Markdown safe to show.',
      },
      {
        name: 'JSON5',
        url: 'https://json5.org',
        licence: 'MIT',
        use: 'Reading hand-written tables and forms.',
      },
      {
        name: 'YAML',
        url: 'https://eemeli.org/yaml/',
        licence: 'ISC',
        use: 'Reading and writing tables, forms and gear as YAML.',
      },
    ],
  },
  {
    heading: 'Hosting',
    credits: [
      {
        name: 'Caddy',
        url: 'https://caddyserver.com',
        licence: 'Apache-2.0',
        use: 'The web server in front: HTTPS and its certificates.',
      },
      {
        name: 'Docker',
        url: 'https://www.docker.com',
        licence: 'Apache-2.0',
        use: 'Runs the server, the database, Caddy and the backups as containers.',
      },
    ],
  },
  {
    heading: 'Building and testing',
    credits: [
      {
        name: 'TypeScript',
        url: 'https://www.typescriptlang.org',
        licence: 'Apache-2.0',
        use: 'The language of the browser app.',
      },
      {
        name: 'Apache Maven',
        url: 'https://maven.apache.org',
        licence: 'Apache-2.0',
        use: 'Builds the server.',
      },
      {
        name: 'JUnit',
        url: 'https://junit.org',
        licence: 'EPL-2.0',
        use: "The server's tests.",
      },
      {
        name: 'Testcontainers',
        url: 'https://testcontainers.com',
        licence: 'MIT',
        use: 'A real database for each test run.',
      },
      {
        name: 'Vitest',
        url: 'https://vitest.dev',
        licence: 'MIT',
        use: "The browser app's tests.",
      },
    ],
  },
];

/**
 * Who made RemoteRPG, and the open source it is made with: the projects whose code or designs it takes in, and the
 * frameworks, libraries and services it runs on. Open to everybody, linked from the home page and the help.
 */
@Component({
  selector: 'app-about-page',
  imports: [NgTemplateOutlet, RouterLink],
  template: `
    <main class="page">
      <h1>About RemoteRPG</h1>
      <p class="author">Made by {{ author }}.</p>
      <p>
        RemoteRPG is made with open source. Thank you to everybody behind these projects.
        <a routerLink="/help">The help</a> tells how everything works.
      </p>

      <section aria-labelledby="important-heading">
        <h2 id="important-heading">Built upon</h2>
        <p class="hint">Projects whose code or designs are taken into RemoteRPG itself.</p>
        <ul class="credits important">
          @for (credit of important; track credit.name) {
            <ng-container
              *ngTemplateOutlet="entry; context: { $implicit: credit, showUrl: true }"
            />
          }
        </ul>
      </section>

      <section aria-labelledby="standard-heading">
        <h2 id="standard-heading">Runs on</h2>
        <p class="hint">The frameworks, libraries and services RemoteRPG uses.</p>
        @for (group of standard; track group.heading) {
          <h3>{{ group.heading }}</h3>
          <ul class="credits standard">
            @for (credit of group.credits; track credit.name) {
              <ng-container *ngTemplateOutlet="entry; context: { $implicit: credit }" />
            }
          </ul>
        }
      </section>

      <!-- The projects built upon show where their source is, not only link to it. -->
      <ng-template #entry let-credit let-showUrl="showUrl">
        <li>
          <a [href]="credit.url" target="_blank" rel="noopener">{{ credit.name }}</a>
          <span class="licence">{{ credit.licence }}</span>
          <p>{{ credit.use }}</p>
          @if (showUrl) {
            <a class="source" [href]="credit.url" target="_blank" rel="noopener">{{
              credit.url
            }}</a>
          }
        </li>
      </ng-template>
    </main>
  `,
  styles: `
    main {
      --page-width: 56rem;
      line-height: 1.5;
    }
    .author {
      font-size: var(--text-lg);
    }
    h2 {
      margin-top: 2rem;
      padding-bottom: var(--space-xs);
      border-bottom: 1px solid var(--border);
    }
    .credits {
      list-style: none;
      padding: 0;
      display: grid;
      gap: var(--space-sm);
    }
    .credits li a {
      font-weight: 600;
    }
    .credits li a.source {
      font-weight: normal;
      font-size: var(--text-sm);
    }
    .licence {
      margin-left: var(--space-sm);
      font-size: var(--text-sm);
      color: var(--muted);
    }
    .credits li p {
      margin: 0;
    }
    .important li {
      padding: var(--space-sm) var(--space-md);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--panel);
    }
  `,
})
export class AboutPage {
  protected readonly author = AUTHOR;
  protected readonly important = IMPORTANT;
  protected readonly standard = STANDARD;
}
