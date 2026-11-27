import { Directive, computed, effect, input, signal } from '@angular/core';
import { fetchPicture } from '../core/picture-fetch';

/**
 * Shows the picture at a URL of this server in an `<img>` (`<img [appPicture]="url">` in place of `[src]`), and asks
 * for it again when it fails to load: the server answers a caller's requests beyond 16 at once with 429 once they have
 * waited too long, which a list of many pictures on a slow line can meet. The `<img>` does not say why it failed, so
 * after 5 s the picture is fetched ({@link fetchPicture}: a few more tries, after the wait the server asks for, and
 * none for a picture that is not there or not the caller's) and shown from what came back. When those fail too, or
 * what came back cannot be shown, the picture is left as it is until its URL changes.
 */
@Directive({
  selector: 'img[appPicture]',
  host: { '[src]': 'shown()', '(error)': 'failed()' },
})
export class RetryingPicture {
  /** The picture's URL on this server. */
  readonly appPicture = input.required<string>();

  /** The picture fetched again after its URL failed to load, for that URL. */
  private readonly fetched = signal<{ url: string; objectUrl: string } | null>(null);

  /** The picture's own URL, or the copy fetched again once that has failed. */
  protected readonly shown = computed(() => {
    const url = this.appPicture();
    const fetched = this.fetched();
    return fetched?.url === url ? fetched.objectUrl : url;
  });

  /** What stops fetching the picture again; set from the first failure until the URL changes. */
  private retrying: AbortController | null = null;

  constructor() {
    // A new URL (or the picture going away) ends the tries for the last one and lets its copy go.
    effect((onCleanup) => {
      this.appPicture();
      onCleanup(() => this.forget());
    });
  }

  /** The picture failed to load: fetches it again, once per URL. */
  protected failed(): void {
    if (this.retrying) {
      return;
    }
    const url = this.appPicture();
    const retrying = new AbortController();
    this.retrying = retrying;
    fetchPicture(url, { signal: retrying.signal, waitFirst: true }).then(
      (blob) => {
        if (!retrying.signal.aborted) {
          this.fetched.set({ url, objectUrl: URL.createObjectURL(blob) });
        }
      },
      () => undefined,
    );
  }

  private forget(): void {
    this.retrying?.abort();
    this.retrying = null;
    const fetched = this.fetched();
    if (fetched) {
      URL.revokeObjectURL(fetched.objectUrl);
      this.fetched.set(null);
    }
  }
}
