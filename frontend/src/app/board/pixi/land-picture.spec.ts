import { Texture } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { fakeBoard } from '../../../testing/pixi-board';
import { travelMap } from '../../../testing/travel-map';
import { LandPicture } from './land-picture';

const settled = () => new Promise((resolve) => setTimeout(resolve));

function setup() {
  const { board } = fakeBoard();
  const loaded = vi.fn();
  const picture = new LandPicture(board, loaded);
  const load = vi.spyOn(board, 'loadTexture').mockResolvedValue(Texture.WHITE);
  const release = vi.spyOn(board.textures, 'release').mockReturnValue(undefined);
  const lay = (url: string | null, x = 5) =>
    picture.sync({
      travel: { ...travelMap(), picture: url ? { imageId: url, scale: 2, x, y: 7 } : null },
      travelPictureUrl: url,
    });
  return { picture, loaded, load, release, lay };
}

describe('LandPicture', () => {
  it('is loaded once it is to be shown, and lies where the GM put it', async () => {
    const { picture, loaded, load, lay } = setup();
    lay('a.png');
    expect(load).not.toHaveBeenCalled();
    picture.show(true);
    expect(picture.visible).toBe(false);
    await settled();
    expect(loaded).toHaveBeenCalledOnce();
    expect(picture.visible).toBe(true);
    lay('a.png', 30);
    expect(load).toHaveBeenCalledOnce();
    const lies = picture.layer.children[1];
    expect([lies.x, lies.y, lies.scale.x]).toEqual([30, 7, 2]);
    picture.show(false);
    expect(picture.visible).toBe(false);
  });

  it('is let go of for another, also one that comes too late', async () => {
    const { picture, load, release, lay } = setup();
    picture.show(true);
    lay('a.png');
    await settled();
    let come: (texture: Texture) => void = () => undefined;
    load.mockReturnValueOnce(new Promise((resolve) => (come = resolve)));
    lay('b.png');
    expect(release).toHaveBeenLastCalledWith('a.png');
    lay(null);
    come(Texture.WHITE);
    await settled();
    expect(release).toHaveBeenLastCalledWith('b.png');
    expect(picture.visible).toBe(false);
  });

  it('is not shown when it cannot be loaded', async () => {
    const { picture, loaded, load, lay } = setup();
    vi.spyOn(console, 'error').mockReturnValue(undefined);
    load.mockRejectedValueOnce(new Error('gone'));
    picture.show(true);
    lay('a.png');
    await settled();
    expect(picture.visible).toBe(false);
    expect(loaded).not.toHaveBeenCalled();
  });
});
