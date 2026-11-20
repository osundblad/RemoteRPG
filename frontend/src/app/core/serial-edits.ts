import { Signal, signal } from '@angular/core';

/**
 * Values changed with quick clicks (+ and -), shown at once and saved one at a time, in order. Each click builds on the
 * value shown, not on the last one the server answered with, so clicks made before an answer are not lost.
 */
export class SerialEdits<K, V> {
  private readonly unsaved = signal<ReadonlyMap<K, V>>(new Map());
  private saving: Promise<unknown> = Promise.resolve();
  /** The latest change per key, by number, so an earlier save of the same value does not end its showing. */
  private readonly latest = new Map<K, number>();
  private changes = 0;

  /** The values changed and not saved yet, by key; show these over the saved ones. */
  readonly edits: Signal<ReadonlyMap<K, V>> = this.unsaved.asReadonly();

  /**
   * Shows the value at once and saves it with `save` once the changes before it are saved. The value stays shown until
   * its save is done, failed or not (`save` handles its own errors), unless a later change replaced it.
   */
  set(key: K, value: V, save: () => Promise<unknown>): void {
    const change = ++this.changes;
    this.latest.set(key, change);
    this.unsaved.update((map) => new Map(map).set(key, value));
    this.saving = this.saving
      .then(save)
      .catch(() => undefined)
      .finally(() => {
        if (this.latest.get(key) !== change) {
          return; // a later change to it is shown
        }
        this.latest.delete(key);
        this.unsaved.update((map) => {
          const next = new Map(map);
          next.delete(key);
          return next;
        });
      });
  }

  /** Done once every change made so far is saved. */
  settled(): Promise<unknown> {
    return this.saving;
  }

  /** Forgets the values shown, e.g. for another sheet; saves under way still finish. */
  clear(): void {
    this.latest.clear();
    this.unsaved.set(new Map());
  }
}
