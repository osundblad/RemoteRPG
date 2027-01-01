import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { LimitsService } from '../core/limits';
import { SettingsService } from '../core/settings.service';
import { TokenPictures } from '../tokens/token-pictures.service';
import { Box, Source } from '../tokens/token-rendering';
import { NoticeService } from '../ui/notices';
import { PictureDialog, TOOL_TURNED_OFF } from './picture-dialog';
import { PictureMaker, SaveFormat } from './picture-maker.service';
import { PictureQuestion, PictureQuestions } from './picture-question';
import { WRITE_DELAY_MS } from './picture-work';

const MB = 1024 * 1024;

/** The dialog asking about a picture of 1400 by 700 pixels; a file written has a byte for each ten pixels. */
async function ask(
  asked: Partial<PictureQuestion> = {},
  mostBytes = 50 * MB,
  playersBytes?: number,
) {
  const maker = {
    draw: vi.fn(async (_s: Source, _crop: Box, size: { width: number; height: number }) => ({
      canvas: Object.assign(document.createElement('canvas'), size),
      opaque: true,
    })),
    write: vi.fn(
      async ({ canvas }: { canvas: HTMLCanvasElement }, _format: SaveFormat, _quality: number) =>
        new Blob(['x'.repeat((canvas.width * canvas.height) / 10)], { type: 'image/webp' }),
    ),
  };
  TestBed.configureTestingModule({
    providers: [
      ...provideBoardStore({
        board: signal({ settings: { tokenPictureSize: 128 } }),
        me: signal({ role: playersBytes ? 'PLAYER' : 'GM' }),
      }),
      { provide: PictureMaker, useValue: maker },
      { provide: TokenPictures, useValue: { writesWebp: async () => true } },
      {
        provide: LimitsService,
        useValue: {
          sizeProblem: (limit: string, bytes: number) =>
            bytes > (limit === 'playerPictureBytes' ? playersBytes! : mostBytes)
              ? 'Too large'
              : null,
        },
      },
    ],
  });
  const questions = TestBed.inject(PictureQuestions);
  const question: PictureQuestion = {
    file: new File(['x'.repeat(5000)], 'cave.png', { type: 'image/png' }),
    source: { image: document.createElement('img'), width: 1400, height: 700 },
    type: 'OBJECT',
    isMap: false,
    automatic: Promise.resolve(null),
    ...asked,
  };
  const answers: (File | null)[] = [];
  void questions.ask(PictureDialog, question).then((file) => answers.push(file));
  const fixture = TestBed.createComponent(PictureDialog);
  fixture.componentRef.setInput('question', question);
  const el = fixture.nativeElement as HTMLElement;
  const settle = async () => {
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(WRITE_DELAY_MS);
    fixture.detectChanges();
  };
  await settle();
  const button = (text: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent!.trim() === text)!;
  const press = async (text: string) => {
    button(text).click();
    await settle();
  };
  const pick = async (label: string) => {
    el.querySelector<HTMLInputElement>(`input[type=radio][aria-label="${label}"]`)!.click();
    await settle();
  };
  const sizes = () => el.querySelector('.sizes')!.textContent!.replace(/\s+/g, ' ').trim();
  return { el, maker, question, questions, answers, button, press, pick, sizes, settle };
}

describe('PictureDialog', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    vi.spyOn(URL, 'revokeObjectURL').mockReturnValue();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('gives what is uploaded when nothing is asked, when nothing is changed', async () => {
    const small = new File(['x'.repeat(2000)], 'cave.jpg');
    const { maker, answers, press, sizes } = await ask({ automatic: Promise.resolve(small) });
    expect(sizes()).toBe('4.9 KB → 2 KB, 1400 × 700');
    await press('Use this');
    expect(answers).toEqual([small]);
    expect(maker.draw).not.toHaveBeenCalled();
  });

  it('gives the file itself when nothing is changed and it would not be made smaller', async () => {
    const { question, answers, press, sizes } = await ask();
    expect(sizes()).toBe('4.9 KB → 4.9 KB, 1400 × 700');
    await press('Use this');
    expect(answers[0]).toBe(question.file);
  });

  it('gives the picture as it was cropped and resized, under its own name', async () => {
    const { maker, answers, press, pick, sizes } = await ask();
    await pick('Square');
    await pick('50%');
    expect(sizes()).toContain('350 × 350');
    await press('Use this');
    expect(maker.draw).toHaveBeenLastCalledWith(
      expect.anything(),
      { x: 350, y: 0, width: 700, height: 700 },
      { width: 350, height: 350 },
    );
    expect(answers[0]!.name).toBe('cave.webp');
    expect(answers[0]!.size).toBe(12_250);
  });

  it("starts a token at the campaign's size, with the circle that is seen of it", async () => {
    const { el, maker, pick, sizes, press, answers } = await ask({ type: 'TOKEN' });
    expect(el.querySelector('.circle')).not.toBeNull();
    expect(el.querySelector<HTMLInputElement>('[aria-label="128 pixels"]')!.checked).toBe(true);
    await pick('256 pixels');
    expect(sizes()).toContain('512 × 256');
    expect(maker.write).toHaveBeenLastCalledWith(expect.anything(), 'webp', 0.8);
    await press('Use this');
    expect(answers).toHaveLength(1);
  });

  it('uploads no token larger than one may be as it is, however it was cropped', async () => {
    const { el, maker, button, pick, answers } = await ask({ type: 'TOKEN' });
    maker.write.mockResolvedValue(new Blob([new Uint8Array(3 * MB)], { type: 'image/png' }));
    await pick('512 pixels');
    expect(el.querySelector('[role=alert]')?.textContent).toContain(
      "A token's picture can be at most 2 MB",
    );
    expect(button('Use this').disabled).toBe(true);
    expect(answers).toEqual([]);
  });

  it("holds a player's picture to what players may upload", async () => {
    const { button, pick } = await ask({ type: 'TOKEN' }, 50 * MB, 4000);
    expect(button('Use the original').disabled).toBe(true); // 5000 bytes
    await pick('512 pixels');
    expect(button('Use this').disabled).toBe(true);
    await pick('128 pixels');
    expect(button('Use the original').disabled).toBe(true);
  });

  it('says no more what went wrong once everything is as it was', async () => {
    const { el, maker, button, pick } = await ask();
    maker.draw.mockRejectedValue(new Error('No room for it.'));
    await pick('50%');
    expect(el.querySelector('[role=alert]')?.textContent).toContain('No room for it.');
    await pick('100%');
    expect(el.querySelector('[role=alert]')).toBeNull();
    expect(button('Use this').disabled).toBe(false);
  });

  it('says how many squares a map gets wide, once that changes', async () => {
    const { el, pick } = await ask({ type: 'BACKGROUND', isMap: true });
    expect(el.textContent).not.toContain('squares wide');
    await pick('50%');
    expect(el.textContent).toContain('The map gets 10 squares wide, not 20.');
  });

  it('gives the original when asked, but not one too large for a token', async () => {
    const first = await ask();
    await first.press('Use the original');
    expect(first.answers[0]).toBe(first.question.file);

    TestBed.resetTestingModule();
    const file = new File([new Uint8Array(2 * MB + 1)], 'orc.png');
    const token = await ask({ type: 'TOKEN', file });
    expect(token.button('Use the original').disabled).toBe(true);
    expect(token.button('Use the original').title).toContain('at most 2 MB');
  });

  it('does not give a file the server would refuse', async () => {
    const { el, button, pick } = await ask({}, 20_000);
    await pick('75%');
    expect(el.querySelector('[role=alert]')?.textContent).toBe('Too large');
    expect(button('Use this').disabled).toBe(true);
    await pick('25%');
    expect(button('Use this').disabled).toBe(false);
  });

  it('takes no more changes once Use this is pressed', async () => {
    let made!: (file: File | null) => void;
    const automatic = new Promise<File | null>((resolve) => (made = resolve));
    const { el, press, settle, answers } = await ask({ automatic });
    expect(el.querySelector('.layout[inert]')).toBeNull();
    await press('Use this');
    expect(el.querySelector('.layout[inert]')).not.toBeNull();
    const small = new File(['s'], 'small.jpg');
    made(small);
    await settle();
    expect(answers).toEqual([small]);
  });

  it('stays, and says why, when no file could be written', async () => {
    const { el, maker, answers, pick, press } = await ask();
    maker.draw.mockRejectedValue(new Error('No room for it'));
    await pick('50%');
    await press('Use this');
    expect(el.querySelector('[role=alert]')?.textContent).toBe('No room for it');
    expect(answers).toEqual([]);
  });

  it('is canceled by its button and by Escape, not by a click beside it', async () => {
    const { el, answers, press } = await ask();
    el.querySelector<HTMLElement>('.backdrop')!.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(answers).toEqual([]);
    await press('Cancel');
    expect(answers).toEqual([null]);

    TestBed.resetTestingModule();
    const escaped = await ask();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await escaped.settle();
    expect(escaped.answers).toEqual([null]);
  });

  it('turns the setting off when it is not to show again, unless it is canceled', async () => {
    const turnOff = async (button: string) => {
      const { el, press } = await ask();
      const settings = TestBed.inject(SettingsService);
      settings.setPictureToolAtUploads(true);
      el.querySelector<HTMLInputElement>('[name=showAgain]')!.click();
      await press(button);
      return settings.pictureToolAtUploads();
    };
    expect(await turnOff('Cancel')).toBe(true);
    TestBed.resetTestingModule();
    expect(await turnOff('Use this')).toBe(false);
    expect(
      TestBed.inject(NoticeService)
        .notices()
        .map((n) => n.text),
    ).toEqual([TOOL_TURNED_OFF]);
  });
});
