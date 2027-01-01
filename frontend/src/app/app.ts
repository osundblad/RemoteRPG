import { NgComponentOutlet } from '@angular/common';
import { Component, DestroyRef, DOCUMENT, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { AppVersionService } from './core/app-version';
import { BoardStore } from './core/board.store';
import { LimitsService } from './core/limits';
import { keepLibraryTabForLibrary } from './core/library-tab';
import { keepPictureToolTabForPictureTool } from './core/picture-tool-tab';
import { keepTokenMakerTabForTokenMaker } from './core/token-maker-tab';
import { PageScroll } from './core/page-scroll';
import { SafetyCardHost } from './board/safety-card-notices';
import { guardBrowserMenu } from './core/browser-menu';
import { PictureQuestions } from './pictures/picture-question';
import { ConfirmHost } from './ui/confirm';
import { NoticeHost } from './ui/notices';

/**
 * The app: the page of the route, the questions any page asks through the ConfirmService, and the notices of what was
 * just done that any page tells through the NoticeService, with the campaign's safety cards above them on every page
 * but the board (which shows them itself). The browser's context menu is kept shut but where it helps (see
 * guardBrowserMenu), and a new version of the app is watched for (see AppVersionService).
 * The server is asked for its limits (see LimitsService).
 * Pages open at their top (see PageScroll), and the tab the image library was opened in is its own only while it shows
 * it (see keepLibraryTabForLibrary).
 */
@Component({
  selector: 'app-root',
  imports: [RouterOutlet, ConfirmHost, NgComponentOutlet, NoticeHost, SafetyCardHost],
  // The safety cards load with the first one open, off the app's first download.
  template: `
    <router-outlet />
    <app-notice-host>
      @defer (when store.openSafetyCards().length) {
        <app-safety-card-host />
      }
    </app-notice-host>
    @for (asked of questions.asked() ? [questions.asked()!] : []; track asked) {
      <ng-container *ngComponentOutlet="asked.dialog; inputs: asked.inputs" />
    }
    <app-confirm-host />
  `,
})
export class App {
  /** The campaign's board, with the safety cards open. */
  protected readonly store = inject(BoardStore);

  /** The picture chosen for upload that the picture tool is to show. */
  protected readonly questions = inject(PictureQuestions);

  constructor() {
    inject(DestroyRef).onDestroy(guardBrowserMenu(inject(DOCUMENT)));
    inject(AppVersionService).start();
    inject(PageScroll).start();
    void inject(LimitsService).load();
    keepLibraryTabForLibrary();
    keepTokenMakerTabForTokenMaker();
    keepPictureToolTabForPictureTool();
  }
}
