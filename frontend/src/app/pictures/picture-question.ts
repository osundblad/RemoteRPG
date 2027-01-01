import { Injectable, signal, Type } from '@angular/core';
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

/** A question with the dialog that asks it, which takes it as its input {@code question}. */
interface Asked {
  readonly dialog: Type<unknown>;
  readonly inputs: { readonly question: PictureQuestion };
}

/**
 * The question the picture tool's dialog shows, one at a time. The dialog comes with it, as it is loaded when first
 * needed; the app's root shows it, a new one for each question.
 */
@Injectable({ providedIn: 'root' })
export class PictureQuestions {
  private readonly pending = signal<Asked | null>(null);
  private reply: ((file: File | null) => void) | null = null;

  /** The question waiting for an answer, or null. */
  readonly asked = this.pending.asReadonly();

  /** Asks what to upload: the file to, or null when it was canceled. */
  ask(dialog: Type<unknown>, question: PictureQuestion): Promise<File | null> {
    return new Promise((resolve) => {
      this.reply = resolve;
      this.pending.set({ dialog, inputs: { question } });
    });
  }

  answer(file: File | null): void {
    const reply = this.reply;
    this.reply = null;
    this.pending.set(null);
    reply?.(file);
  }
}
