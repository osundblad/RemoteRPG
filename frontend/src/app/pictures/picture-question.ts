import { Injectable, signal } from '@angular/core';
import { ImageType } from '../core/models';
import { DecodedPicture } from '../tokens/token-pictures.service';

/** A picture chosen for upload, for the picture tool's dialog to ask about. */
export interface PictureQuestion {
  readonly file: File;
  readonly source: DecodedPicture;
  readonly type: ImageType;
  /** Whether it is the picture of a map, whose size in pixels says how many squares it covers. */
  readonly isMap: boolean;
  /** What is uploaded when nothing is asked: the picture made smaller, or null for the file as it is. */
  readonly automatic: Promise<File | null>;
}

/** The question the picture tool's dialog shows: one at a time, kept apart from it so that it loads when first asked. */
@Injectable({ providedIn: 'root' })
export class PictureQuestions {
  private readonly pending = signal<PictureQuestion | null>(null);
  private reply: ((file: File | null) => void) | null = null;

  /** The question waiting for an answer, or null. */
  readonly question = this.pending.asReadonly();

  /** Asks what to upload: the file to, or null when it was canceled. One still open is canceled by a new one. */
  ask(question: PictureQuestion): Promise<File | null> {
    this.answer(null);
    return new Promise((resolve) => {
      this.reply = resolve;
      this.pending.set(question);
    });
  }

  answer(file: File | null): void {
    const reply = this.reply;
    this.reply = null;
    this.pending.set(null);
    reply?.(file);
  }
}
