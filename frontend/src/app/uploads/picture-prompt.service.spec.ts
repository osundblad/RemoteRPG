import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { SettingsService } from '../core/settings.service';
import { PictureQuestions } from '../pictures/picture-question';
import { UnsavedWork } from '../ui/unsaved-work';
import { PICTURE_READER, PicturePrompt } from './picture-prompt.service';
import { PICTURE_LIGHTENER, PICTURE_SHRINKER, PictureUploads } from './picture-uploads.service';

function setup({ on = true, readable = true } = {}) {
  const source = { image: document.createElement('img'), width: 40, height: 30 };
  const lighten = vi.fn(async () => new File(['s'], 'small.jpg'));
  TestBed.configureTestingModule({
    providers: [
      ...provideBoardStore({
        me: signal({ sessionId: 's1' }),
        board: signal(null),
      }),
      { provide: PICTURE_READER, useValue: async () => (readable ? source : null) },
      { provide: PICTURE_LIGHTENER, useValue: lighten },
      { provide: PICTURE_SHRINKER, useValue: lighten },
      { provide: SettingsService, useValue: { pictureToolAtUploads: signal(on) } },
    ],
  });
  return {
    lighten,
    prompt: TestBed.inject(PicturePrompt),
    questions: TestBed.inject(PictureQuestions),
    uploads: TestBed.inject(PictureUploads),
  };
}

const file = new File(['xxxx'], 'cave.png');

describe('PicturePrompt', () => {
  it.each([{ on: false }, { readable: false }])(
    'asks nothing, and leaves the file to be made smaller as ever, with %o',
    async (how) => {
      const { prompt, questions, uploads } = setup(how);
      expect(await prompt.choose(file, 'OBJECT')).toBe(file);
      expect(questions.question()).toBeNull();
      expect((await uploads.smaller(file, 'OBJECT', 's1'))?.name).toBe('small.jpg');
    },
  );

  it('asks, with what would be uploaded otherwise, and has the answer uploaded as it is', async () => {
    const { prompt, questions, uploads, lighten } = setup();
    const chosen = prompt.choose(file, 'BACKGROUND', { large: 7, isMap: true });
    await vi.waitFor(() => expect(questions.question()).not.toBeNull());
    expect(TestBed.inject(UnsavedWork).anyOpen()).toBe(true);
    expect(questions.question()).toMatchObject({ file, type: 'BACKGROUND', isMap: true });
    expect((await questions.question()!.automatic)?.name).toBe('small.jpg');
    expect(lighten).toHaveBeenCalledExactlyOnceWith(file, 7);

    const cropped = new File(['c'], 'cave.jpg');
    questions.answer(cropped);
    expect(await chosen).toBe(cropped);
    expect(await uploads.smaller(cropped, 'BACKGROUND', 's1')).toBeNull();
    expect(lighten).toHaveBeenCalledOnce();
    expect(TestBed.inject(UnsavedWork).anyOpen()).toBe(false);
  });

  it('gives nothing when it is canceled, also by another picture chosen', async () => {
    const { prompt, questions } = setup();
    const first = prompt.choose(file, 'OBJECT');
    await vi.waitFor(() => expect(questions.question()).not.toBeNull());
    const second = prompt.choose(new File(['y'], 'b.png'), 'OBJECT');
    expect(await first).toBeNull();
    await vi.waitFor(() => expect(questions.question()?.file.name).toBe('b.png'));
    questions.answer(null);
    expect(await second).toBeNull();
  });
});
