import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Observable, of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { provideApi } from '../../testing/api';
import { AdminMessages, TestMessageSent } from '../core/models';
import { AdminMessagesSection } from './admin-messages';

const away = new HttpErrorResponse({ status: 503, error: { message: "The server can't save" } });

async function render(
  mine: Partial<AdminMessages> | HttpErrorResponse = {},
  api: {
    setOutageMessages?: (outages: boolean) => Observable<AdminMessages>;
    sendTestMessage?: () => Observable<{ sent: TestMessageSent }>;
  } = {},
) {
  const all = { bot: true, connected: true, outages: true };
  const setOutageMessages = vi.fn(
    api.setOutageMessages ?? ((outages: boolean) => of({ ...all, outages })),
  );
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      ...provideApi({
        adminMessages: () =>
          mine instanceof HttpErrorResponse ? throwError(() => mine) : of({ ...all, ...mine }),
        setOutageMessages,
        sendTestMessage: api.sendTestMessage ?? (() => of({ sent: 'TAKEN' as const })),
      }),
    ],
  });
  const fixture = TestBed.createComponent(AdminMessagesSection);
  const settle = async () => {
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  };
  await settle();
  const root = fixture.nativeElement as HTMLElement;
  const box = () => root.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
  const click = async (element: HTMLElement) => {
    element.click();
    await settle();
  };
  const test = () => click(root.querySelector('button')!);
  return { root, box, click, test, settle, setOutageMessages };
}

describe('AdminMessagesSection', () => {
  it('saves the choice as it is ticked', async () => {
    const { box, click, setOutageMessages } = await render();
    expect(box().checked).toBe(true);
    expect(box().closest('label')!.textContent).toContain("can't use its database");

    await click(box());

    expect(setOutageMessages).toHaveBeenCalledExactlyOnceWith(false);
    expect(box().checked).toBe(false);
    expect(box().disabled).toBe(false);
  });

  it('puts the choice back when it cannot be saved, and says so', async () => {
    const { root, box, click } = await render(
      { outages: false },
      { setOutageMessages: () => throwError(() => away) },
    );

    await click(box());

    expect(box().checked).toBe(false);
    expect(root.querySelector('[role="alert"]')!.textContent).toContain("The server can't save");
  });

  it.each([
    ['TAKEN', 'Sent. Look in Telegram.', false],
    ['REFUSED', 'unblock or start it', true],
    ['NOT_NOW', 'could not reach Telegram', true],
    ['NO_ANSWER', 'did not answer in time', true],
    ['NO_BOT', 'no bot', true],
  ] as const)('says what became of the test message: %s', async (sent, text, problem) => {
    const { root, test } = await render({}, { sendTestMessage: () => of({ sent }) });

    await test();

    const status = root.querySelector('[role="status"]')!;
    expect(status.textContent).toContain(text);
    expect(status.classList.contains('problem')).toBe(problem);
  });

  it('no longer says that the test message was sent once something else is done', async () => {
    const { root, box, click, test } = await render();
    await test();

    await click(box());

    expect(root.querySelector('[role="status"]')!.textContent).toBe('');
  });

  it('says that the test message is being sent, and when it could not be', async () => {
    const answer = new Subject<{ sent: TestMessageSent }>();
    const { root, test, settle } = await render({}, { sendTestMessage: () => answer });

    await test();
    expect(root.querySelector('[role="status"]')!.textContent).toContain('Sending...');
    expect(root.querySelector('button')!.disabled).toBe(true);

    answer.error(new HttpErrorResponse({ status: 0 }));
    await settle();
    expect(root.querySelector('[role="status"]')!.textContent).toBe('');
    expect(root.querySelector('[role="alert"]')).not.toBeNull();
    expect(root.querySelector('button')!.disabled).toBe(false);
  });

  it('leads an admin without Telegram to their ways to sign in', async () => {
    const { root } = await render({ connected: false });

    expect(root.querySelector('input')).toBeNull();
    expect(root.querySelector('button')).toBeNull();
    expect(root.querySelector('a')!.getAttribute('href')).toBe('/ways');
  });

  it('is not there on a server without a bot', async () => {
    const { root } = await render({ bot: false });

    expect(root.querySelector('section')).toBeNull();
  });

  it('says when it could not be loaded', async () => {
    const { root } = await render(new HttpErrorResponse({ status: 500 }));

    expect(root.querySelector('[role="alert"]')!.textContent).toContain(
      'Could not load which messages you get.',
    );
  });
});
