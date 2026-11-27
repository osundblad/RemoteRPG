import { Component, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { GENERATOR_CREDITS } from '../objects/generator-credits';
import { Modal, ModalActions } from '../ui/modal';

/** The object generator's About: the open-source projects some of its objects are ported from, and their licences. */
@Component({
  selector: 'app-object-generator-about',
  imports: [Modal, ModalActions, RouterLink],
  template: `
    <app-modal heading="About the object generator" width="52rem" (cancelled)="closed.emit()">
      <p>Some of the objects are made with open-source projects, ported to draw them from above:</p>
      <table class="credits">
        <thead>
          <tr>
            <th scope="col">Project</th>
            <th scope="col">Used for</th>
            <th scope="col">Source and licence</th>
          </tr>
        </thead>
        <tbody>
          @for (credit of credits; track credit.name) {
            <tr>
              <th scope="row">
                <a [href]="credit.url" target="_blank" rel="noopener">{{ credit.name }}</a>
              </th>
              <td>{{ credit.use }}</td>
              <td>
                <a class="source" [href]="credit.url" target="_blank" rel="noopener">{{
                  credit.url
                }}</a>
                <span class="licence">{{ credit.licence }}</span>
              </td>
            </tr>
          }
        </tbody>
      </table>
      <p class="hint">
        What else RemoteRPG is made with is on its <a routerLink="/about">About</a> page.
      </p>
      <app-modal-actions>
        <button type="button" (click)="closed.emit()">Close</button>
      </app-modal-actions>
    </app-modal>
  `,
  styles: `
    /* The credits as a table: each project's name on one line, its use, then its repository over its licence;
       every cell read from its top left. */
    .credits {
      width: 100%;
      border-collapse: collapse;
      font-size: var(--text-sm);
    }
    .credits th,
    .credits td {
      text-align: left;
      vertical-align: top;
      padding: var(--space-xs) var(--space-sm) var(--space-xs) 0;
    }
    .credits thead th {
      color: var(--muted);
      font-weight: normal;
    }
    .credits tbody tr {
      border-top: 1px solid var(--border);
    }
    .credits tbody th {
      white-space: nowrap;
    }
    .credits tbody th a {
      font-weight: 600;
    }
    .credits a.source {
      display: block;
      overflow-wrap: anywhere;
    }
    .credits .licence {
      display: block;
      color: var(--muted);
    }
  `,
})
export class ObjectGeneratorAbout {
  /** Close, Escape or a click outside. */
  readonly closed = output<void>();
  protected readonly credits = GENERATOR_CREDITS;
}
