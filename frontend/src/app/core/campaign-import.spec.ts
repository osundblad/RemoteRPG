import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { provideApi } from '../../testing/api';

import { BoardStore } from './board.store';
import { CampaignImport } from './campaign-import';
import { NoticeService } from '../ui/notices';
import { SessionInfo } from './models';
import { RejoinKeysService } from './rejoin-keys.service';

const imported: SessionInfo = {
  sessionId: 's9',
  sessionName: 'Imported',
  joinCode: 'NEWCODE9',
  participantId: 'p-gm9',
  displayName: 'Gwen',
  role: 'GM',
  rejoinKey: 'key9',
};

/** The newest error told in a notice. */
function lastError(): string | undefined {
  return TestBed.inject(NoticeService)
    .notices()
    .filter((n) => n.kind === 'error')
    .at(-1)?.text;
}

function setup(api: object) {
  const store = { enter: vi.fn() };
  TestBed.configureTestingModule({
    providers: [
      CampaignImport,
      provideRouter([]),
      ...provideApi(api),
      { provide: BoardStore, useValue: store },
    ],
  });
  const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  return { importer: TestBed.inject(CampaignImport), store, navigate };
}

const file = new File(['zip'], 'campaign.zip');

describe('CampaignImport', () => {
  afterEach(() => {
    localStorage.clear();
    vi.useRealTimers();
  });

  it('imports a campaign file, remembering the key that makes this browser its game master', async () => {
    const { importer } = setup({ importSession: () => of(imported) });

    expect(await importer.importFile(file)).toBe(true);

    expect(importer.imported()).toBe(imported);
    expect(importer.importing()).toBe(false);
    expect(TestBed.inject(RejoinKeysService).get('NEWCODE9')).toMatchObject({
      rejoinKey: 'key9',
      displayName: 'Gwen',
      role: 'GM',
      sessionId: 's9',
    });
  });

  it('imports one file at a time', async () => {
    const answer = new Subject<SessionInfo>();
    const importSession = vi.fn(() => answer);
    const { importer } = setup({ importSession });

    const first = importer.importFile(file);
    expect(importer.importing()).toBe(true);
    expect(await importer.importFile(file)).toBe(false);
    answer.next(imported);
    answer.complete();

    expect(await first).toBe(true);
    expect(importSession).toHaveBeenCalledTimes(1);
  });

  it.each([
    [0, 'gave no answer'],
    [502, 'failed'],
  ])('does not blame the file when the campaign may be imported (%s)', async (status, why) => {
    const error = status === 0 ? new TypeError('Failed to fetch') : null;
    const { importer } = setup({
      importSession: () => throwError(() => new HttpErrorResponse({ status, error })),
    });

    expect(await importer.importFile(file)).toBe(false);
    expect(lastError()).toBe(
      `The server ${why}, so it is not certain whether the campaign was imported. ` +
        'Look among your campaigns before you try again.',
    );
  });

  it('says why a file could not be imported', async () => {
    const tooLarge = new HttpErrorResponse({
      status: 413,
      error: { message: 'A file can be at most 40 MB' },
    });
    const { importer } = setup({
      importSession: vi
        .fn()
        .mockReturnValueOnce(throwError(() => tooLarge))
        .mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 400 })))
        .mockReturnValueOnce(
          throwError(
            () =>
              new HttpErrorResponse({
                status: 400,
                error: { message: 'This archive was made by a newer version of RemoteRPG' },
              }),
          ),
        ),
    });

    expect(await importer.importFile(file)).toBe(false);
    expect(lastError()).toBe('The file is too large to import. A file can be at most 40 MB');
    await importer.importFile(file);
    expect(lastError()).toBe(
      'Could not import the campaign. Choose a file made with Download campaign.',
    );
    // The server's reason, when it gives one
    await importer.importFile(file);
    expect(lastError()).toBe('This archive was made by a newer version of RemoteRPG');
    expect(importer.imported()).toBeNull();
  });

  it('keeps the campaign just imported until the next import starts or it is put away, and its key', async () => {
    const { importer } = setup({ importSession: () => of(imported) });

    await importer.importFile(file);
    expect(importer.imported()).toEqual(imported);
    importer.dismissImported();

    expect(importer.imported()).toBeNull();
    expect(TestBed.inject(RejoinKeysService).get('NEWCODE9')).not.toBeNull();
  });

  it('opens the imported campaign as its game master, on the board', async () => {
    const joinSession = vi.fn(() => of(imported));
    const { importer, store, navigate } = setup({ joinSession });

    await importer.open(imported);

    expect(joinSession).toHaveBeenCalledWith('NEWCODE9', 'Gwen', 'key9');
    expect(store.enter).toHaveBeenCalledWith(imported);
    expect(navigate).toHaveBeenCalledWith(['/board']);
    expect(importer.opening()).toBe(false);
  });

  it('says so when the imported campaign could not be opened, and opens nothing without a join code', async () => {
    const joinSession = vi.fn(() => throwError(() => new Error('offline')));
    const { importer, navigate } = setup({ joinSession });

    await importer.open({ ...imported, joinCode: '' });
    expect(joinSession).not.toHaveBeenCalled();
    await importer.open(imported);

    expect(lastError()).toBe('Could not open the imported campaign.');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('takes the notice away when the imported campaign is found deleted, keeping its key for a restore', async () => {
    const { importer, navigate } = setup({
      importSession: () => of(imported),
      joinSession: () => throwError(() => new HttpErrorResponse({ status: 404 })),
    });
    await importer.importFile(file);

    await importer.open(imported);

    expect(lastError()).toBe('The imported campaign has been deleted.');
    expect(importer.imported()).toBeNull();
    expect(TestBed.inject(RejoinKeysService).get('NEWCODE9')).not.toBeNull();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('takes the notice away when the imported campaign is deleted, keeping its key for a restore', async () => {
    const { importer } = setup({ importSession: () => of(imported) });
    await importer.importFile(file);

    importer.deleted('another');
    expect(importer.imported()).toBe(imported);
    expect(TestBed.inject(RejoinKeysService).get('NEWCODE9')).not.toBeNull();

    importer.deleted('s9');
    expect(importer.imported()).toBeNull();
    expect(TestBed.inject(RejoinKeysService).get('NEWCODE9')).not.toBeNull();
  });
});
