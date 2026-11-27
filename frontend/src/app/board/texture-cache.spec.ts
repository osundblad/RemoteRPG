import type { Texture } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { LoadedTexture, TextureCache } from './texture-cache';

function loaded(withBitmap = true): LoadedTexture & {
  texture: { destroy: ReturnType<typeof vi.fn> };
  bitmap?: { close: ReturnType<typeof vi.fn> };
} {
  return {
    texture: { destroy: vi.fn() } as unknown as Texture & { destroy: ReturnType<typeof vi.fn> },
    ...(withBitmap
      ? {
          bitmap: { close: vi.fn() } as unknown as ImageBitmap & {
            close: ReturnType<typeof vi.fn>;
          },
        }
      : {}),
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('TextureCache', () => {
  it('loads a texture once per key', async () => {
    const cache = new TextureCache();
    const picture = loaded();
    const load = vi.fn(async () => picture);
    const first = await cache.get('a.png', load);
    const second = await cache.get('a.png', load);
    expect(first).toBe(picture.texture);
    expect(second).toBe(picture.texture);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('frees a texture and its picture when let go, and loads it again on the next use', async () => {
    const cache = new TextureCache();
    const picture = loaded();
    const load = vi.fn(async () => picture);
    await cache.get('a.png', load);
    cache.release('a.png');
    await settle();
    expect(picture.texture.destroy).toHaveBeenCalledWith(true);
    expect(picture.bitmap!.close).toHaveBeenCalled();
    await cache.get('a.png', load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('keeps a texture used twice until both uses let it go', async () => {
    const cache = new TextureCache();
    const picture = loaded();
    const load = vi.fn(async () => picture);
    await cache.get('a.png', load); // the map picture
    await cache.get('a.png', load); // an object with the same picture

    cache.release('a.png');
    await settle();
    expect(picture.texture.destroy).not.toHaveBeenCalled();
    expect(await cache.get('a.png', load)).toBe(picture.texture); // still there, not loaded again
    expect(load).toHaveBeenCalledTimes(1);

    cache.release('a.png');
    cache.release('a.png');
    await settle();
    expect(picture.texture.destroy).toHaveBeenCalledWith(true);
  });

  it('frees every texture as the board is destroyed, also one still loading then', async () => {
    const cache = new TextureCache();
    const map = loaded();
    const icon = loaded(false);
    let finish!: (texture: LoadedTexture) => void;
    const token = loaded();
    void cache.get('map.png', async () => map);
    void cache.get('state:poisoned', async () => icon);
    void cache.get('token.png', () => new Promise((resolve) => (finish = resolve)));
    await settle();

    cache.forgetAll();
    finish(token);
    await settle();
    for (const freed of [map, icon, token]) {
      expect(freed.texture.destroy).toHaveBeenCalledWith(true);
    }
    expect(map.bitmap!.close).toHaveBeenCalled();
    expect(token.bitmap!.close).toHaveBeenCalled();
  });

  it('forgets a failed load, so the next use tries again', async () => {
    const cache = new TextureCache();
    const load = vi
      .fn<() => Promise<LoadedTexture>>()
      .mockRejectedValueOnce(new Error('HTTP 404'))
      .mockResolvedValueOnce(loaded());
    await expect(cache.get('a.png', load)).rejects.toThrow('HTTP 404');
    await settle();
    await cache.get('a.png', load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('frees the picture a load let go while loading brings, not the one loaded after it', async () => {
    const cache = new TextureCache();
    const old = loaded();
    const fresh = loaded();
    let finishOld!: (texture: LoadedTexture) => void;
    void cache.get('a.png', () => new Promise((resolve) => (finishOld = resolve)));
    cache.release('a.png');
    await cache.get('a.png', async () => fresh);
    finishOld(old);
    await settle();
    expect(old.texture.destroy).toHaveBeenCalled();
    expect(old.bitmap!.close).toHaveBeenCalled();
    expect(fresh.texture.destroy).not.toHaveBeenCalled();
    expect(fresh.bitmap!.close).not.toHaveBeenCalled();
  });

  it('stops a load still under way once every use has let it go, and not before', async () => {
    const cache = new TextureCache();
    let signal!: AbortSignal;
    const load = (given: AbortSignal) => {
      signal = given;
      return new Promise<LoadedTexture>(() => undefined);
    };
    void cache.get('a.png', load);
    void cache.get('a.png', load);
    cache.release('a.png');
    expect(signal.aborted).toBe(false);
    cache.release('a.png');
    expect(signal.aborted).toBe(true);
  });

  it('stops every load under way as the board is destroyed', () => {
    const cache = new TextureCache();
    const signals: AbortSignal[] = [];
    const load = (signal: AbortSignal) => {
      signals.push(signal);
      return new Promise<LoadedTexture>(() => undefined);
    };
    void cache.get('a.png', load);
    void cache.get('b.png', load);
    cache.forgetAll();
    expect(signals.map((s) => s.aborted)).toEqual([true, true]);
  });
});
