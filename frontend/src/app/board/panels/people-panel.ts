import { Component, input } from '@angular/core';
import { Participant } from '../../core/models';

@Component({
  selector: 'app-people-panel',
  template: `
    <ul>
      @for (p of participants(); track p.id) {
        <li>
          {{ p.displayName }} <small>{{ p.role === 'GM' ? 'GM' : '' }}</small>
        </li>
      }
    </ul>
  `,
  styles: `
    ul {
      margin: 0;
      padding-left: 1.1rem;
    }
  `,
})
export class PeoplePanel {
  readonly participants = input.required<readonly Participant[]>();
}
