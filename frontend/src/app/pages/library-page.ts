import { Component, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { LibraryApiService } from '../core/library-api.service';
import { onLibraryAdded } from '../core/library-tab';
import { LibraryBrowser } from '../library/library-browser';
import { PageHeader } from '../ui/page-header';

/**
 * The image library page: pictures anyone signed in may browse by name and labels, and a game master may use in a
 * campaign; admins upload, label, rename and delete them here (see AccessControl.md).
 */
@Component({
  selector: 'app-library-page',
  imports: [LibraryBrowser, PageHeader, RouterLink],
  template: `
    <main class="page">
      <app-page-header
        heading="Image library"
        subtitle="Pictures for maps: objects, tokens and backgrounds. Find them by name and labels; in a campaign, press Library wherever you pick a picture."
      >
        <a class="button" routerLink="/tokens" title="Cut round tokens out of your own pictures"
          >Token maker</a
        >
        <a class="button" routerLink="/picture-tool" title="Crop a picture or make its file smaller"
          >Picture tool</a
        >
      </app-page-header>
      <app-library-browser [canEdit]="canEdit()" [canDownloadSeveral]="canDownloadSeveral()" />
    </main>
  `,
})
export class LibraryPage {
  private readonly libraryApi = inject(LibraryApiService);
  protected readonly canEdit = signal(false);
  protected readonly canDownloadSeveral = signal(false);

  private readonly browser = viewChild.required(LibraryBrowser);

  constructor() {
    onLibraryAdded(() => this.browser().addedElsewhere());
    void firstValueFrom(this.libraryApi.libraryAccess()).then(
      (access) => {
        this.canEdit.set(access.canEdit);
        this.canDownloadSeveral.set(access.canDownloadSeveral);
      },
      () => this.canEdit.set(false),
    );
  }
}
