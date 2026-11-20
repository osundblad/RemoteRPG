import type { Texture } from 'pixi.js';

/** A loaded texture, with the decoded picture behind it when there is one (closed when the texture is let go). */
export interface LoadedTexture {
  texture: Texture;
  bitmap?: ImageBitmap;
}

/**
 * The board's textures by key (a picture's URL, or e.g. "state:poisoned" for a texture drawn here), each loaded once
 * and kept until let go. Map pictures are large (a 4096 pixel one is some 64 MB of graphics memory), so the board lets
 * one go when it is no longer shown, and every one when the board is destroyed.
 */
export class TextureCache {
  private readonly loaded = new Map<string, Promise<LoadedTexture>>();

  /** The texture for the key, loaded with `load` the first time; a failed load is forgotten, so the next use retries. */
  get(key: string, load: () => Promise<LoadedTexture>): Promise<Texture> {
    let entry = this.loaded.get(key);
    if (!entry) {
      const loading = load();
      loading.catch(() => {
        if (this.loaded.get(key) === loading) {
          this.loaded.delete(key);
        }
      });
      this.loaded.set(key, loading);
      entry = loading;
    }
    return entry.then((e) => e.texture);
  }

  /** Frees the texture and its decoded picture, once loaded if it is still loading; the next use loads it again. */
  forget(key: string): void {
    const entry = this.loaded.get(key);
    this.loaded.delete(key);
    entry
      ?.then(({ texture, bitmap }) => {
        texture.destroy(true);
        bitmap?.close();
      })
      .catch(() => undefined);
  }

  /** Frees every texture, as the board is destroyed. */
  forgetAll(): void {
    for (const key of [...this.loaded.keys()]) {
      this.forget(key);
    }
  }
}
