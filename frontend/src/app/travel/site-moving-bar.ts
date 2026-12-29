import { Component, computed, inject } from '@angular/core';
import { BoardTravel } from '../pages/board/board-travel';
import { siteName } from './site-kinds';

/** GM: what the next click does while a site is moved with Move in its window, at the top of the board. */
@Component({
  selector: 'app-site-moving-bar',
  template: `
    @if (name(); as name) {
      <div class="board-notice floating" role="status">
        <span>Click where {{ name }} moves to: the middle of a hex, or a corner.</span>
        <button type="button" class="small" (click)="travel.placing.set(null)">Cancel</button>
      </div>
    }
  `,
})
export class SiteMovingBar {
  protected readonly travel = inject(BoardTravel);
  protected readonly name = computed(() => {
    const id = this.travel.placing()?.siteId;
    const site = this.travel.travel()?.sites.find((s) => s.id === id);
    return site ? siteName(site) : null;
  });
}
