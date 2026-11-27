import type { Texture } from 'pixi.js';

/** A loaded texture, with the decoded picture behind it when there is one (closed when the texture is let go). */
export interface LoadedTexture {
  texture: Texture;
  bitmap?: ImageBitmap;
}

/** A texture loaded or loading, with how many uses of it have not let it go, and what stops its loading. */
interface Entry {
  loading: Promise<LoadedTexture>;
  holders: number;
  stop: AbortController;
}

/**
 * The board's textures by key (a picture's URL, or e.g. "state:poisoned" for a texture drawn here), each loaded once
 * and kept while it is used. Each {@link get} is a use, which {@link release} ends; the texture is freed once every
 * use has ended, so a picture shown both as the map and on an object stays for the object when the map lets it go.
 * Map pictures are large (a 4096 pixel one is some 64 MB of graphics memory), so the board lets one go when it is no
 * longer shown; the other layers keep theirs until the board is destroyed, which frees every one.
 */
export class TextureCache {
  private readonly loaded = new Map<string, Entry>();

  /**
   * The texture for the key, loaded with `load` the first time, kept until this use is released (or the board is
   * destroyed); a failed load is forgotten, so the next use retries. The signal given to `load` aborts once the
   * texture is let go, so a picture still being tried again (`fetchPicture`) is no longer fetched.
   */
  get(key: string, load: (signal: AbortSignal) => Promise<LoadedTexture>): Promise<Texture> {
    let entry = this.loaded.get(key);
    if (!entry) {
      const stop = new AbortController();
      const loading = load(stop.signal);
      const made: Entry = { loading, holders: 0, stop };
      loading.catch(() => {
        if (this.loaded.get(key) === made) {
          this.loaded.delete(key);
        }
      });
      this.loaded.set(key, made);
      entry = made;
    }
    entry.holders++;
    return entry.loading.then((e) => e.texture);
  }

  /**
   * Ends one use of the texture. Once none is left it is freed with its decoded picture (once loaded, if it is still
   * loading), and the next use loads it again.
   */
  release(key: string): void {
    const entry = this.loaded.get(key);
    if (entry && --entry.holders <= 0) {
      this.free(key, entry);
    }
  }

  /** Frees every texture, whoever uses it, as the board is destroyed. */
  forgetAll(): void {
    for (const [key, entry] of [...this.loaded]) {
      this.free(key, entry);
    }
  }

  private free(key: string, entry: Entry): void {
    this.loaded.delete(key);
    entry.stop.abort();
    entry.loading
      .then(({ texture, bitmap }) => {
        texture.destroy(true);
        bitmap?.close();
      })
      .catch(() => undefined);
  }
}
