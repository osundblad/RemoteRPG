import { HttpErrorResponse } from '@angular/common/http';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { Observable, of, Subject, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { provideApi } from '../../../testing/api';
import { provideBoardStore } from '../../../testing/board-store';
import { chooseFile } from '../../../testing/dom-helpers';
import { SessionInfo } from '../../core/models';
import { NOTICE_FADE_MS, NOTICE_SHOWN_MS } from '../../core/notice-time';
import { RejoinKeysService } from '../../core/rejoin-keys.service';
import { CreateFromFile } from './create-from-file';

const made: SessionInfo = {
  sessionId: 'session-4',
  sessionName: 'Cellar',
  joinCode: 'CELLAR42',
  participantId: 'gm-4',
  displayName: 'Gwen',
  role: 'GM',
  rejoinKey: 'cellar-key',
};

@Component({
  imports: [CreateFromFile],
  template: `<app-create-from-file [disabled]="busy()" />`,
})
class Host {
  readonly busy = signal(false);
}

async function render(importSession: () => Observable<SessionInfo> = () => of(made)) {
  const importCalls = vi.fn(importSession);
  const joinSession = vi.fn(() => of(made));
  const enter = vi.fn();
  const navigate = vi.fn(async () => true);
  TestBed.configureTestingModule({
    providers: [
      ...provideApi({ importSession: importCalls, joinSession }),
      ...provideBoardStore({ enter }),
      { provide: RejoinKeysService, useValue: { remember: vi.fn() } },
      { provide: Router, useValue: { navigate } },
    ],
  });
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  await fixture.whenStable();
  const root = fixture.nativeElement as HTMLElement;
  const button = () => root.querySelector('button') as HTMLButtonElement;
  const settle = async () => {
    await fixture.whenStable();
    fixture.detectChanges();
  };
  return { fixture, root, button, settle, importCalls, joinSession, enter, navigate };
}

describe('CreateFromFile', () => {
  afterEach(() => vi.useRealTimers());

  it('offers a campaign file or a Universal VTT map, saying which', async () => {
    const { root, button } = await render();

    expect(button().textContent?.trim()).toBe('Create from file...');
    expect(root.querySelector('input[type=file]')?.getAttribute('accept')).toBe(
      '.zip,application/zip,.dd2vtt,.df2vtt,.uvtt',
    );
    expect(root.querySelector('.hint')?.textContent).toContain('Download campaign');
    expect(root.querySelector('.hint')?.textContent).toContain('.dd2vtt');
  });

  it('makes the campaign from the file chosen and opens it as its game master, on the board', async () => {
    const { root, settle, importCalls, joinSession, enter, navigate } = await render();

    chooseFile(root, 'Cellar.dd2vtt');
    await settle();

    expect(importCalls).toHaveBeenCalledWith(expect.objectContaining({ name: 'Cellar.dd2vtt' }));
    expect(joinSession).toHaveBeenCalledWith('CELLAR42', 'Gwen', 'cellar-key');
    expect(enter).toHaveBeenCalledWith(made);
    expect(navigate).toHaveBeenCalledWith(['/board']);
  });

  it('says Importing while the file goes up, and why it was refused', async () => {
    const answer = new Subject<SessionInfo>();
    const { root, button, settle, navigate } = await render(() => answer);

    chooseFile(root, 'notes.zip');
    await settle();
    expect(button().textContent?.trim()).toBe('Importing...');
    expect(button().disabled).toBe(true);

    answer.error(
      new HttpErrorResponse({
        status: 400,
        error: {
          message: 'The file is neither a campaign file (from Download campaign) nor a map',
        },
      }),
    );
    await settle();

    expect(root.querySelector('.problem')?.textContent).toContain('neither a campaign file');
    expect(button().disabled).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('lets why the file was refused fade away, as the board errors do, but not while the pointer is on it', async () => {
    const { fixture, root } = await render(() =>
      throwError(() => new HttpErrorResponse({ status: 400, error: { message: 'Not a map' } })),
    );
    vi.useFakeTimers();
    // Waiting for the page to be stable would wait for the timers: the clock goes on by hand.
    const wait = async (ms: number) => {
      await vi.advanceTimersByTimeAsync(ms);
      fixture.detectChanges();
    };
    chooseFile(root, 'notes.zip');
    await wait(0);
    const problem = () => root.querySelector('.problem');
    expect(problem()?.textContent).toContain('Not a map');

    problem()!.dispatchEvent(new MouseEvent('mouseenter'));
    await wait(NOTICE_SHOWN_MS * 2);
    expect(problem()?.classList.contains('fading-away')).toBe(false);

    problem()!.dispatchEvent(new MouseEvent('mouseleave'));
    await wait(NOTICE_SHOWN_MS - NOTICE_FADE_MS);
    expect(problem()?.classList.contains('fading-away')).toBe(true);
    await wait(NOTICE_FADE_MS);
    expect(problem()).toBeNull();
  });

  it('cannot be used while the page is busy otherwise', async () => {
    const { fixture, button } = await render(() => throwError(() => new Error('not called')));

    fixture.componentInstance.busy.set(true);
    fixture.detectChanges();

    expect(button().disabled).toBe(true);
  });
});
