import { Component, computed, inject } from '@angular/core';
import { BoardStore } from '../core/board.store';
import { BoardJourney } from '../pages/board/board-journey';
import { BoardTravel } from '../pages/board/board-travel';
import { SiteWindow } from './site-window';

/** The open windows of the sites of the travel map shown, the last one used on top. */
@Component({
  selector: 'app-site-windows',
  imports: [SiteWindow],
  template: `
    @for (site of sites(); track site.id; let i = $index) {
      <app-site-window
        [site]="site"
        [editable]="travel.mayChange()"
        [maps]="maps()"
        [startX]="160 + i * 28"
        [startY]="120 + i * 28"
        [zIndex]="50 + travel.depthOf(site.id)"
        [focusName]="site.id === travel.newSiteId()"
        (typed)="travel.typeSite(site.id, $event)"
        (changed)="travel.editSite(site.id, $event)"
        (hiddenChanged)="travel.setSiteHidden(site.id, $event)"
        (focusout)="travel.flush(site.id)"
        [unsaved]="travel.unsavedOf(site.id)"
        [held]="travel.heldOf(site.id)"
        [why]="travel.unsavedWhy(site.id)"
        [maySave]="store.maySaveTexts()"
        (settled)="travel.settleUnsaved(site.id, $event)"
        (focused)="travel.bringToFront(site.id)"
        (mapRequested)="store.selectMap($event)"
        (everyoneRequested)="journey.takeEveryone($event.mapId, $event.tokenIds, site.hex)"
        (moveRequested)="travel.startPlacing(site.id)"
        (deleteRequested)="travel.deleteSite(site.id)"
        (closed)="travel.close(site.id)"
      />
    }
  `,
})
export class SiteWindows {
  protected readonly store = inject(BoardStore);
  protected readonly journey = inject(BoardJourney);
  protected readonly travel = inject(BoardTravel);
  protected readonly sites = computed(() =>
    this.travel.mayChange() && !this.store.boardOfGm() ? [] : this.travel.openSites(),
  );
  /** The maps a site can lead to: all but the one it is on. */
  protected readonly maps = computed(() =>
    (this.store.board()?.maps ?? []).filter((map) => map.id !== this.store.activeMapId()),
  );
}
