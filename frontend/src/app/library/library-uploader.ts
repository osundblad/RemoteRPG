import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom, Observable } from 'rxjs';
import { apiError, errorText, leavesOpen } from '../core/api-error';
import { LibraryApiService } from '../core/library-api.service';
import { LibraryLabel, LibraryUploaded } from '../core/models';
import { labelKey } from './offered-labels';
import { PictureTooLarge, UploadPicture } from './upload-files';
import { LimitsService } from '../core/limits';

/** A picture that was not uploaded, and why. */
export interface FailedUpload {
  readonly picture: UploadPicture;
  readonly reason: string;
}

/** An upload of pictures, under way or stopped with something left. */
export interface UploadRun {
  readonly uploading: boolean;
  /** How many pictures were to be uploaded in all, and how many are. */
  readonly total: number;
  readonly uploaded: number;
  readonly failed: readonly FailedUpload[];
  /** The pictures whose turn has not come. */
  readonly left: readonly UploadPicture[];
  /** Why it stopped before the end; null when it did not, or when it was asked to. */
  readonly stoppedBy: string | null;
}

/** What one go of an upload did, for the notice and its Undo. */
export interface UploadResult {
  /** The ids of the pictures added. */
  readonly added: readonly string[];
  /** The pictures and samples the library had already, with the labels put on each now. */
  readonly known: readonly {
    readonly imageId: string | null;
    readonly sampleKey: string | null;
    readonly labels: readonly string[];
  }[];
  /** Labels that could not be created, in sentences. */
  readonly problems: readonly string[];
}

/** Which labels the pictures get. */
export interface UploadLabels {
  /** The ids of those every picture gets. */
  readonly forAll: readonly string[];
  /** Those put on the pictures that came with them, as {@link labelKey} gives them. */
  readonly ticked: ReadonlySet<string>;
  /** The library's labels as the upload starts. */
  readonly existing: readonly LibraryLabel[];
}

/** Whether what failed would fail for every other picture too: signed out, no answer, or the server cannot now. */
function failsForAll(error: unknown): boolean {
  const status = apiError(error)?.status;
  return status !== undefined && [0, 401, 403, 429, 502, 503, 504].includes(status);
}

/**
 * Uploads pictures to the library one after the other, for the library page: past those that fail, which can be tried
 * again, until the end, a stop, or a failure every other picture would meet too. A label the library lacks is created
 * when the first picture with it comes, so that a stop leaves none that nothing carries.
 */
@Injectable()
export class LibraryUploader {
  private readonly limits = inject(LimitsService).limits;
  private readonly api = inject(LibraryApiService);
  private readonly current = signal<UploadRun | null>(null);
  /** The upload under way, or stopped with something left; null when there is none, or nothing is left of it. */
  readonly run = this.current.asReadonly();
  private stopping = false;
  private destroyed = false;
  private labels: UploadLabels = { forAll: [], ticked: new Set(), existing: [] };
  /** The ids of the ticked labels, once known; null for one that could not be created. */
  private readonly ids = new Map<string, string | null>();
  /** When a picture was first sent (by this page's clock), of those the server may have added without saying so. */
  private readonly unsure = new Map<UploadPicture, number>();

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.stopping = true;
      this.destroyed = true;
    });
  }

  /** Uploads the pictures; what it did, once it ends or is stopped. */
  start(pictures: readonly UploadPicture[], labels: UploadLabels): Promise<UploadResult> {
    this.stopping = this.destroyed;
    this.labels = labels;
    this.ids.clear();
    this.unsure.clear();
    labels.existing.forEach((l) => this.ids.set(labelKey(l.name), l.id));
    return this.upload(pictures, pictures.length, 0);
  }

  /** Uploads those that failed and those left. */
  async goOn(): Promise<UploadResult> {
    const run = this.current();
    const pictures = run ? [...run.failed.map((f) => f.picture), ...run.left] : [];
    this.stopping = this.destroyed;
    this.current.set(run && { ...run, uploading: true });
    await this.readLabelsAgain();
    return this.upload(pictures, run?.total ?? 0, run?.uploaded ?? 0);
  }

  /** Lets go of the labels deleted since, and of those that could not be created, which get another try. */
  private async readLabelsAgain(): Promise<void> {
    const now = await firstValueFrom(this.api.libraryLabels()).catch(() => null);
    const there = now && new Set(now.map((l) => l.id));
    for (const [key, id] of [...this.ids]) {
      if (id === null || there?.has(id) === false) {
        this.ids.delete(key);
      }
    }
    if (now && there) {
      now.forEach((l) => this.ids.set(labelKey(l.name), l.id));
      this.labels = { ...this.labels, forAll: this.labels.forAll.filter((id) => there.has(id)) };
    }
  }

  /** Stops once the picture under way is uploaded. */
  stop(): void {
    this.stopping = true;
  }

  /** Forgets what is left of an upload that is not under way. */
  forget(): void {
    if (!this.current()?.uploading) {
      this.current.set(null);
    }
  }

  private async upload(
    pictures: readonly UploadPicture[],
    total: number,
    before: number,
  ): Promise<UploadResult> {
    const added: string[] = [];
    const known: UploadResult['known'][number][] = [];
    const problems: string[] = [];
    const failed: FailedUpload[] = [];
    let stoppedBy: string | null = null;
    let next = 0;
    const show = (uploading: boolean) =>
      this.current.set({
        uploading,
        total,
        uploaded: before + added.length + known.length,
        failed: [...failed],
        left: pictures.slice(next),
        stoppedBy,
      });
    show(true);
    for (; next < pictures.length && !this.stopping; next++) {
      const picture = pictures[next];
      show(true);
      let sent: number | null = null;
      try {
        const file = await picture.open(); // before its labels: one not sent has none created for it
        const labels = await this.labelsOf(picture, problems);
        sent = performance.now();
        const done = await firstValueFrom(this.api.uploadLibraryImage(file, labels, picture.name));
        if (done.image && (done.added || this.addedBefore(picture, done))) {
          added.push(done.image.id);
        } else {
          known.push({
            imageId: done.image?.id ?? null,
            sampleKey: done.sample?.key ?? null,
            labels: done.labelsPut,
          });
        }
      } catch (e) {
        const reason =
          e instanceof PictureTooLarge
            ? e.message
            : apiError(e)?.unreachable
              ? 'The server could not be reached.'
              : errorText(e, 'It could not be read or uploaded.');
        const unsure = sent !== null && leavesOpen(e);
        if (unsure && !this.unsure.has(picture)) {
          this.unsure.set(picture, sent!);
        }
        if (failsForAll(e)) {
          stoppedBy = unsure
            ? `${reason.replace(/\.$/, '')}. It is not certain whether ${picture.title} was uploaded: Continue finds out.`
            : reason;
          break;
        }
        failed.push({ picture, reason });
      }
    }
    if (failed.length || next < pictures.length) {
      show(false);
    } else {
      this.current.set(null);
    }
    return { added, known, problems };
  }

  /**
   * Whether a picture the library has was added by this upload, which got no answer then: it was added after it was
   * first sent. Told by how long ago each was, as the clocks of the server and of this computer may differ.
   */
  private addedBefore(picture: UploadPicture, { addedMsAgo }: LibraryUploaded): boolean {
    const sent = this.unsure.get(picture);
    return (
      sent !== undefined && typeof addedMsAgo === 'number' && addedMsAgo <= performance.now() - sent
    );
  }

  /** The ids of the labels the picture gets, creating those the library lacks. */
  private async labelsOf(picture: UploadPicture, problems: string[]): Promise<string[]> {
    const ids = new Set(this.labels.forAll);
    for (const name of picture.labels) {
      const key = labelKey(name);
      if (!this.labels.ticked.has(key)) {
        continue;
      }
      if (!this.ids.has(key)) {
        try {
          this.ids.set(key, (await firstValueFrom(this.api.createLabel(name))).id);
        } catch (e) {
          if (failsForAll(e)) {
            throw e;
          }
          this.ids.set(key, await this.madeMeanwhile(key));
          if (!this.ids.get(key)) {
            problems.push(`The label ${name} was not created: ${errorText(e, 'it failed')}.`);
          }
        }
      }
      const id = this.ids.get(key);
      if (id) {
        ids.add(id);
      }
    }
    return [...ids];
  }

  /** The label by that name that somebody else made since the upload started, if any. */
  private async madeMeanwhile(key: string): Promise<string | null> {
    const labels = await firstValueFrom(this.api.libraryLabels());
    return labels.find((l) => labelKey(l.name) === key)?.id ?? null;
  }

  /**
   * Undoes what a go did: the pictures added go to the trash, and the labels put on others come off again. A picture
   * somebody else moved to the trash or deleted meanwhile is passed over.
   */
  async undo(result: UploadResult): Promise<void> {
    const most = this.limits().libraryPicturesPerChange;
    for (let at = 0; at < result.added.length; at += most) {
      await withThoseThere(result.added.slice(at, at + most), (ids) =>
        this.api.trashLibraryImages(ids),
      );
    }
    const carrying = new Map<string, UploadResult['known'][number][]>();
    // One that came twice is both: it is in the trash now, with its labels, where they cannot be changed.
    const trashed = new Set(result.added);
    for (const picture of result.known.filter((k) => !trashed.has(k.imageId ?? ''))) {
      for (const label of picture.labels) {
        carrying.set(label, [...(carrying.get(label) ?? []), picture]);
      }
    }
    for (const [label, pictures] of carrying) {
      for (let at = 0; at < pictures.length; at += most) {
        await withThoseThere(pictures.slice(at, at + most), (some) =>
          this.api.changeLibraryLabels(
            [...new Set(some.flatMap((p) => p.imageId ?? []))],
            [...new Set(some.flatMap((p) => p.sampleKey ?? []))],
            [],
            [label],
          ),
        );
      }
    }
  }
}

/**
 * Changes things together, which the server refuses whole when it does not find one of them: then in halves, down to
 * the ones that are gone, which are passed over.
 */
async function withThoseThere<T>(
  things: readonly T[],
  change: (some: readonly T[]) => Observable<unknown>,
): Promise<void> {
  try {
    await firstValueFrom(change(things));
  } catch (e) {
    if (apiError(e)?.status !== 404) {
      throw e;
    }
    const half = Math.ceil(things.length / 2);
    if (things.length > 1) {
      await withThoseThere(things.slice(0, half), change);
      await withThoseThere(things.slice(half), change);
    }
  }
}

/** What an upload did, in sentences: "Uploaded 8 pictures. 7 were already in the library; their labels were added." */
export function uploadedText(result: UploadResult): string {
  const { added, known } = result;
  const labeled = known.some((k) => k.labels.length);
  const sentences: string[] = [];
  if (added.length) {
    sentences.push(`Uploaded ${added.length} picture${added.length === 1 ? '' : 's'}.`);
  }
  if (known.length) {
    const one = known.length === 1;
    const who = added.length ? `${known.length}` : `${known.length} picture${one ? '' : 's'}`;
    const labels = labeled ? `; ${one ? 'its' : 'their'} labels were added` : '';
    sentences.push(`${who} ${one ? 'was' : 'were'} already in the library${labels}.`);
  }
  return [...sentences, ...result.problems].join(' ');
}
