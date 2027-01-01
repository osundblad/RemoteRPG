import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TokenPictures } from '../tokens/token-pictures.service';
import { DrawnPicture, PictureMaker } from './picture-maker.service';
import { PictureWork, WRITE_DELAY_MS } from './picture-work';

describe('PictureWork', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    vi.spyOn(URL, 'revokeObjectURL').mockReturnValue();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('draws one picture at a time, and of those asked for meanwhile only the last', async () => {
    const drawing: ((drawn: DrawnPicture) => void)[] = [];
    const draw = vi.fn(() => new Promise<DrawnPicture>((resolve) => drawing.push(resolve)));
    const write = vi.fn(async () => new Blob(['x'], { type: 'image/jpeg' }));
    TestBed.configureTestingModule({
      providers: [
        PictureWork,
        { provide: PictureMaker, useValue: { draw, write } },
        { provide: TokenPictures, useValue: { writesWebp: async () => true } },
      ],
    });
    const work = TestBed.inject(PictureWork);
    const rest = async () => {
      TestBed.tick();
      await vi.advanceTimersByTimeAsync(WRITE_DELAY_MS);
    };
    const drawn = { canvas: document.createElement('canvas'), opaque: true };
    const source = { image: document.createElement('img'), width: 100, height: 100 };
    work.show(new File(['x'], 'a.png'), { source, moves: false });
    await rest();
    for (const scale of [0.9, 0.8, 0.7]) {
      work.scale.set(scale);
      await rest();
    }
    expect(draw).toHaveBeenCalledOnce();

    drawing[0](drawn);
    await rest();
    expect(write).not.toHaveBeenCalled(); // what was drawn first is not wanted any more
    expect(draw).toHaveBeenCalledTimes(2);
    drawing[1](drawn);
    await rest();
    expect(write).toHaveBeenCalledOnce();
    expect(work.written()?.of.size).toEqual({ width: 70, height: 70 });
  });
});
