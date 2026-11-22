import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

/** An open-source project RemoteRPG is made with: its name, where it lives, and its licence. */
export interface Project {
  name: string;
  url: string;
  licence: string;
}

/** Who made RemoteRPG. */
export const AUTHOR = 'Olle Sundblad';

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
  { name: 'Caddy', url: 'https://caddyserver.com', licence: 'Apache-2.0' },
  { name: 'Docker', url: 'https://www.docker.com', licence: 'Apache-2.0' },
  { name: 'TypeScript', url: 'https://www.typescriptlang.org', licence: 'Apache-2.0' },
  { name: 'Apache Maven', url: 'https://maven.apache.org', licence: 'Apache-2.0' },
  { name: 'JUnit', url: 'https://junit.org', licence: 'EPL-2.0' },
  { name: 'Testcontainers', url: 'https://testcontainers.com', licence: 'MIT' },
  { name: 'Vitest', url: 'https://vitest.dev', licence: 'MIT' },
];

/**
 * Who made RemoteRPG, and the open-source projects it is made with, as a list (the projects the object generator's
 * objects are ported from are credited on that page). Open to everybody, linked from the home page and the help.
 */
@Component({
  selector: 'app-about-page',
  imports: [RouterLink],
  template: `
    <main class="page">
      <h1>About RemoteRPG</h1>
      <p class="author">Made by {{ author }}.</p>
      <p>
        RemoteRPG is made with these open-source projects. Thank you to everybody behind them.
        <a routerLink="/help">The help</a> tells how everything works; the
        <a routerLink="/objects">object generator</a>'s own <strong>About</strong> credits the
        projects its trees and stones are ported from.
      </p>

      <h2>Open source</h2>
      <ul class="projects">
        @for (project of projects; track project.name) {
          <li>
            <a [href]="project.url" target="_blank" rel="noopener">{{ project.name }}</a>
            <span class="licence">{{ project.licence }}</span>
          </li>
        }
      </ul>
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
    .projects {
      padding-left: var(--space-lg);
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
export class AboutPage {
  protected readonly author = AUTHOR;
  protected readonly projects = OPEN_SOURCE;
}
