import { computed, inject, Injectable, InjectionToken, signal, Type } from '@angular/core';
import { GuardsCheckEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { BoardStore } from '../core/board.store';
import { ImageType } from '../core/models';
import { SettingsService } from '../core/settings.service';
import { PictureQuestions } from '../pictures/picture-question';
import { readStillPicture } from '../tokens/shrink-picture';
import { NoticeService } from '../ui/notices';
import { UnsavedWork } from '../ui/unsaved-work';
import { PictureUploads } from './picture-uploads.service';

/** What reads a picture that stands still ({@link readStillPicture}), which a spec stands in for. */
export const PICTURE_READER = new InjectionToken('PICTURE_READER', {
  providedIn: 'root',
  factory: () => readStillPicture,
});

/** What loads the dialog, off the app's first download. */
export const PICTURE_DIALOG = new InjectionToken<() => Promise<Type<unknown>>>('PICTURE_DIALOG', {
  providedIn: 'root',
  factory: () => () => import('../pictures/picture-dialog').then((m) => m.PictureDialog),
});

/** How long the dialog may take to load, in milliseconds. */
export const DIALOG_WAIT_MS = 10_000;

/** Said when the dialog could not be loaded: nothing is uploaded then. */
export const TOOL_NOT_LOADED =
  'The picture tool could not be loaded, so nothing was uploaded. Reload the page, or turn the tool off in Settings, under Misc.';

/** What a picture is chosen for, when it is not only its type that matters. */
export interface PromptOptions {
  /** A file larger than this is made smaller when nothing is asked, as at {@link PictureUploads}. */
  large?: number;
  isMap?: boolean;
}

/**
 * Shows the picture tool for a picture just chosen for upload, when the user has asked for that in the settings. What
 * they make of it is uploaded as it is, and not made smaller again.
 */
@Injectable({ providedIn: 'root' })
export class PicturePrompt {
  private readonly settings = inject(SettingsService);
  private readonly store = inject(BoardStore);
  private readonly uploads = inject(PictureUploads);
  private readonly questions = inject(PictureQuestions);
  private readonly read = inject(PICTURE_READER);
  private readonly loadDialog = inject(PICTURE_DIALOG);
  private readonly notices = inject(NoticeService);

  /** The questions before, answered: two pictures chosen right after one another are asked about in turn. */
  private before: Promise<unknown> = Promise.resolve();
  /** How many pictures are chosen and not answered for, from the moment they are chosen. */
  private readonly waiting = signal(0);
  /** Counts the pages left: what was chosen on one is not asked about on the next. */
  private pagesLeft = 0;

  constructor() {
    // What is being cropped is kept nowhere else, so no new version may load by itself over it.
    inject(UnsavedWork).trackOpen(computed(() => this.waiting() > 0));
    inject(Router)
      .events.pipe(
        // Not as it starts: the page may have changes that are not saved, and the user stay to save them.
        filter((event) => event instanceof GuardsCheckEnd && event.shouldActivate),
      )
      .subscribe(() => {
        this.pagesLeft++;
        this.questions.answer(null);
      });
  }

  /** Whether the picture tool shows for a picture chosen here: only then is there anything to wait for. */
  shows(): boolean {
    return this.settings.pictureToolAtUploads() && this.store.me() !== null;
  }

  /**
   * The file to upload for the one chosen; null when that was canceled, or the page was left. It is the one chosen, with
   * nothing asked, while the setting is off, and for a picture the tool cannot work on: one that moves, or that the
   * browser cannot read.
   */
  async choose(file: File, type: ImageType, options: PromptOptions = {}): Promise<File | null> {
    const campaign = this.store.me()?.sessionId;
    if (!this.shows() || !campaign) {
      return file;
    }
    const page = this.pagesLeft;
    const stillHere = () => this.pagesLeft === page && this.store.me()?.sessionId === campaign;
    const answer = this.before.then(() => this.ask(file, type, options, campaign, stillHere));
    this.before = answer.catch(() => null);
    this.waiting.update((n) => n + 1);
    return answer.finally(() => this.waiting.update((n) => n - 1));
  }

  /** The dialog, or null when it cannot be loaded, or not soon: the picture would seem forgotten, and those after it. */
  private async dialogInTime(): Promise<Type<unknown> | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), DIALOG_WAIT_MS);
    });
    try {
      return await Promise.race([this.loadDialog(), late]);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  private async ask(
    file: File,
    type: ImageType,
    { large, isMap = false }: PromptOptions,
    campaign: string,
    stillHere: () => boolean,
  ): Promise<File | null> {
    const [source, dialog] = await Promise.all([this.read(file), this.dialogInTime()]);
    if (!stillHere()) {
      this.notices.info(`${file.name} was not used, as the page it was chosen on was left.`);
      return null;
    }
    if (!source) {
      return file;
    }
    if (!dialog) {
      // A new version took the place of this one, or the network is away. The whole picture is not uploaded in its
      // place: what was to be cut off may be a secret.
      this.notices.warning(TOOL_NOT_LOADED);
      return null;
    }
    // Fails when the campaign is left, which closes the dialog too.
    const automatic = this.uploads.smaller(file, type, campaign, large).catch(() => null);
    const chosen = await this.questions.ask(dialog, { file, source, type, isMap, automatic });
    if (!chosen || !stillHere()) {
      return null;
    }
    this.uploads.takeAsItIs(chosen);
    return chosen;
  }
}
