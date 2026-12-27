import { HttpErrorResponse } from '@angular/common/http';
import { provideBoardStore } from '../../testing/board-store';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { chooseFile } from '../../testing/dom-helpers';
import { provideApi } from '../../testing/api';

import { AuthStatus, Participant, SessionInfo } from '../core/models';
import { RejoinKeysService } from '../core/rejoin-keys.service';
import { CampaignArchive } from './campaign-archive';
import { NoticeService } from '../ui/notices';

const imported: SessionInfo = {
  sessionId: 'session-3',
  sessionName: 'The Lost Mine',
  joinCode: 'NEWCODE2',
  participantId: 'gm-3',
  displayName: 'Ulla',
  role: 'GM',
  rejoinKey: 'new-key',
};

async function render(
  status: AuthStatus | Error = { loginRequired: true, canHost: true, email: 'u@x.se' },
  importSession = vi.fn(() => of(imported)),
  participants: Partial<Participant>[] = [{ id: 'me', role: 'GM', owner: true }],
) {
  const joinSession = vi.fn(() => of(imported));
  const enter = vi.fn();
  const remember = vi.fn();
  const navigate = vi.fn(async () => true);
  TestBed.configureTestingModule({
    providers: [
      ...provideApi({
        authStatus: () => (status instanceof Error ? throwError(() => status) : of(status)),
        exportSessionUrl: (id: string) => `/export/${id}`,
        importSession,
        joinSession,
      }),
      ...provideBoardStore({
        me: signal({ sessionId: 'session-1', participantId: 'me' }),
        board: signal({ participants }),
        enter,
      }),
      { provide: RejoinKeysService, useValue: { remember } },
      { provide: Router, useValue: { navigate } },
    ],
  });
  const fixture = TestBed.createComponent(CampaignArchive);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const button = (label: string) =>
    [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === label);
  return { fixture, root, button, importSession, joinSession, enter, remember, navigate };
}

/** What was told in notices, kind and words. */
function told(): string[] {
  return TestBed.inject(NoticeService)
    .notices()
    .map((n) => `${n.kind}: ${n.text}`);
}

describe('CampaignArchive', () => {
  it('downloads the campaign the GM is in as one file', async () => {
    const { root } = await render();
    const link = root.querySelector('a[download]') as HTMLAnchorElement;
    expect(link.textContent?.trim()).toBe('Download campaign');
    expect(link.getAttribute('href')).toBe('/export/session-1');
  });

  it('imports a campaign file as a new campaign, remembers the GM in it and opens it on request', async () => {
    const { fixture, root, button, importSession, joinSession, enter, remember, navigate } =
      await render();
    expect(button('Import as new campaign')).toBeDefined();

    chooseFile(root, 'lost-mine.rrpg.zip');
    await fixture.whenStable();
    fixture.detectChanges();

    expect(importSession).toHaveBeenCalled();
    expect(remember).toHaveBeenCalledWith('NEWCODE2', {
      rejoinKey: 'new-key',
      displayName: 'Ulla',
      role: 'GM',
      sessionId: 'session-3', // so that leaving the campaign forgets the key
    });
    expect(root.querySelector('[role=status]')?.textContent?.replace(/\s+/g, ' ')).toContain(
      'Imported The Lost Mine as a new campaign, with you as its game master.',
    );

    button('Open it now')!.click();
    await fixture.whenStable();
    expect(joinSession).toHaveBeenCalledWith('NEWCODE2', 'Ulla', 'new-key');
    expect(enter).toHaveBeenCalledWith(imported);
    expect(navigate).toHaveBeenCalledWith(['/board']);
  });

  it('says why a file could not be imported', async () => {
    const { fixture, root } = await render(
      undefined,
      vi.fn(() =>
        throwError(
          () =>
            new HttpErrorResponse({
              status: 413,
              error: { message: 'A file can be at most 40 MB' },
            }),
        ),
      ),
    );
    chooseFile(root, 'huge.zip');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(told()).toEqual(['error: The file is too large to import. A file can be at most 40 MB']);
  });

  it("leaves the download to the campaign's owner, as the server does", async () => {
    const coGm = await render(undefined, undefined, [
      { id: 'owner', role: 'GM', owner: true },
      { id: 'me', role: 'GM' },
    ]);
    expect(coGm.root.querySelector('a[download]')).toBeNull();
    expect(coGm.root.textContent).toContain(
      "Only the campaign's owner can download the whole campaign.",
    );
    TestBed.resetTestingModule();

    const unowned = await render(undefined, undefined, [{ id: 'me', role: 'GM' }]);
    expect(unowned.root.querySelector('a[download]')).not.toBeNull();
    TestBed.resetTestingModule();

    const superadmin = await render(
      { loginRequired: true, canHost: true, email: 's@x.se', role: 'SUPERADMIN' },
      undefined,
      [{ id: 'owner', role: 'GM', owner: true }],
    );
    expect(superadmin.root.querySelector('a[download]')).not.toBeNull();
  });

  it('offers no import to a GM who may not make campaigns', async () => {
    const { button } = await render({ loginRequired: true, canHost: false, email: null });
    expect(button('Import as new campaign')).toBeUndefined();
  });

  it('offers both while the server cannot say who the caller is: it refuses what they may not', async () => {
    const { root, button } = await render(new Error('offline'), undefined, [
      { id: 'owner', role: 'GM', owner: true },
      { id: 'me', role: 'GM' },
    ]);
    expect(root.querySelector('a[download]')).not.toBeNull();
    expect(button('Import as new campaign')).toBeDefined();
  });
});
