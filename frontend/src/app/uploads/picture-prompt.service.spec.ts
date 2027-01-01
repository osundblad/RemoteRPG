import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { SettingsService } from '../core/settings.service';
import { PictureQuestions } from '../pictures/picture-question';
import { NoticeService } from '../ui/notices';
import { UnsavedWork } from '../ui/unsaved-work';
import {
  DIALOG_WAIT_MS,
  PICTURE_DIALOG,
  PICTURE_READER,
  PicturePrompt,
  TOOL_NOT_LOADED,
} from './picture-prompt.service';
import { PICTURE_LIGHTENER, PICTURE_SHRINKER, PictureUploads } from './picture-uploads.service';

function setup({ on = true, readable = true, loads = true as boolean | 'never' } = {}) {
  const me = signal({ sessionId: 's1' });
  const source = { image: document.createElement('img'), width: 40, height: 30 };
  const lighten = vi.fn(async () => new File(['s'], 'small.jpg'));
  TestBed.configureTestingModule({
    providers: [
      ...provideBoardStore({
        me,
        board: signal(null),
      }),
      provideRouter([
        { path: 'kept', children: [], canActivate: [() => false] },
        { path: '**', children: [] },
      ]),
      {
        provide: PICTURE_READER,
        useValue: () =>
          new Promise((resolve) => setTimeout(() => resolve(readable ? source : null), 20)),
      },
      {
        provide: PICTURE_DIALOG,
        useValue: () =>
          loads === 'never'
            ? new Promise(() => undefined)
            : loads
              ? Promise.resolve(class {})
              : Promise.reject(new Error('gone')),
      },
      { provide: PICTURE_LIGHTENER, useValue: lighten },
      { provide: PICTURE_SHRINKER, useValue: lighten },
      { provide: SettingsService, useValue: { pictureToolAtUploads: signal(on) } },
    ],
  });
  return {
    me,
    notices: () =>
      TestBed.inject(NoticeService)
        .notices()
        .map((n) => n.text),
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
      expect(questions.asked()).toBeNull();
      expect((await uploads.smaller(file, 'OBJECT', 's1'))?.name).toBe('small.jpg');
    },
  );

  it('asks, with what would be uploaded otherwise, and has the answer uploaded as it is', async () => {
    const { prompt, questions, uploads, lighten } = setup();
    const chosen = prompt.choose(file, 'BACKGROUND', { large: 7, isMap: true });
    await vi.waitFor(() => expect(questions.asked()).not.toBeNull());
    expect(TestBed.inject(UnsavedWork).anyOpen()).toBe(true);
    expect(questions.asked()?.inputs.question).toMatchObject({
      file,
      type: 'BACKGROUND',
      isMap: true,
    });
    expect((await questions.asked()!.inputs.question.automatic)?.name).toBe('small.jpg');
    expect(lighten).toHaveBeenCalledExactlyOnceWith(file, 7);

    const cropped = new File(['c'], 'cave.jpg');
    questions.answer(cropped);
    expect(await chosen).toBe(cropped);
    expect(await uploads.smaller(cropped, 'BACKGROUND', 's1')).toBeNull();
    expect(lighten).toHaveBeenCalledOnce();
    expect(TestBed.inject(UnsavedWork).anyOpen()).toBe(false);
  });

  it('asks about two pictures chosen right after one another in turn', async () => {
    const { prompt, questions } = setup();
    const first = prompt.choose(file, 'OBJECT');
    const second = prompt.choose(new File(['y'], 'b.png'), 'TOKEN');
    await vi.waitFor(() => expect(questions.asked()?.inputs.question.file).toBe(file));
    questions.answer(null);
    expect(await first).toBeNull();
    await vi.waitFor(() => expect(questions.asked()?.inputs.question.file.name).toBe('b.png'));
    questions.answer(file);
    expect(await second).toBe(file);
  });

  it('uploads the picture as without the tool, and says so, when the dialog cannot be loaded', async () => {
    const { prompt, questions, uploads, notices } = setup({ loads: false });
    expect(await prompt.choose(file, 'OBJECT')).toBe(file);
    expect(questions.asked()).toBeNull();
    expect(notices()).toEqual([TOOL_NOT_LOADED]);
    expect((await uploads.smaller(file, 'OBJECT', 's1'))?.name).toBe('small.jpg');
    expect(TestBed.inject(UnsavedWork).anyOpen()).toBe(false);
  });

  it('waits only so long for the dialog, and holds a reload back meanwhile', async () => {
    vi.useFakeTimers();
    try {
      const { prompt, notices } = setup({ loads: 'never' });
      const chosen = prompt.choose(file, 'OBJECT');
      expect(TestBed.inject(UnsavedWork).anyOpen()).toBe(true);
      await vi.advanceTimersByTimeAsync(DIALOG_WAIT_MS);
      expect(await chosen).toBe(file);
      expect(notices()).toEqual([TOOL_NOT_LOADED]);
      expect(TestBed.inject(UnsavedWork).anyOpen()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('stays when the user is asked about leaving the page, and stays there', async () => {
    const { prompt, questions } = setup();
    const chosen = prompt.choose(file, 'OBJECT');
    await vi.waitFor(() => expect(questions.asked()).not.toBeNull());
    await TestBed.inject(Router).navigateByUrl('/kept');
    expect(questions.asked()).not.toBeNull();
    questions.answer(file);
    expect(await chosen).toBe(file);
  });

  it('is canceled when the page is left', async () => {
    const { prompt, questions } = setup();
    const chosen = prompt.choose(file, 'OBJECT');
    await vi.waitFor(() => expect(questions.asked()).not.toBeNull());
    await TestBed.inject(Router).navigateByUrl('/elsewhere');
    expect(await chosen).toBeNull();
    expect(questions.asked()).toBeNull();
  });

  it.each(['page', 'campaign'])(
    'asks nothing, and says so, when the %s is left while the picture is read',
    async (left) => {
      const { prompt, questions, me, notices } = setup();
      const chosen = prompt.choose(file, 'FLOOR');
      if (left === 'page') {
        await TestBed.inject(Router).navigateByUrl('/elsewhere');
      } else {
        me.set({ sessionId: 's2' });
      }
      expect(await chosen).toBeNull();
      expect(questions.asked()).toBeNull();
      expect(notices()).toEqual(['cave.png was not used, as the page it was chosen on was left.']);
    },
  );
});
