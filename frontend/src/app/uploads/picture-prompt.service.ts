import { computed, inject, Injectable, InjectionToken } from '@angular/core';
import { BoardStore } from '../core/board.store';
import { ImageType } from '../core/models';
import { SettingsService } from '../core/settings.service';
import { PictureQuestions } from '../pictures/picture-question';
import { readStillPicture } from '../tokens/shrink-picture';
import { UnsavedWork } from '../ui/unsaved-work';
import { PictureUploads } from './picture-uploads.service';

/** What reads a picture that stands still ({@link readStillPicture}), which a spec stands in for. */
export const PICTURE_READER = new InjectionToken('PICTURE_READER', {
  providedIn: 'root',
  factory: () => readStillPicture,
});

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

  constructor() {
    // What is being cropped is kept nowhere else, so no new version may load by itself over it.
    inject(UnsavedWork).trackOpen(computed(() => this.questions.question() !== null));
  }

  /** Whether the picture tool shows for a picture chosen here: only then is there anything to wait for. */
  shows(): boolean {
    return this.settings.pictureToolAtUploads() && this.store.me() !== null;
  }

  /**
   * The file to upload for the one chosen; null when that was canceled. It is the one chosen, with nothing asked, while
   * the setting is off, or for a picture the tool cannot work on: one that moves, or that the browser cannot read.
   */
  async choose(
    file: File,
    type: ImageType,
    { large, isMap = false }: PromptOptions = {},
  ): Promise<File | null> {
    const campaign = this.store.me()?.sessionId;
    if (!this.shows() || !campaign) {
      return file;
    }
    const source = await this.read(file);
    if (!source) {
      return file;
    }
    // Fails when the campaign is left, which closes the dialog too.
    const automatic = this.uploads.smaller(file, type, campaign, large).catch(() => null);
    const chosen = await this.questions.ask({ file, source, type, isMap, automatic });
    if (chosen) {
      this.uploads.takeAsItIs(chosen);
    }
    return chosen;
  }
}
