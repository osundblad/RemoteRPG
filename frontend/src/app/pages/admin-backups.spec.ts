import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable, of, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { provideApi } from '../../testing/api';

import { BackupStatus } from '../core/models';
import { AdminBackups, BACKUP_POLL_MS, readableSize } from './admin-backups';

const status = (extra: Partial<BackupStatus> = {}): BackupStatus => ({
  destination: 'GOOGLE_DRIVE',
  running: true,
  googleDriveAvailable: true,
  requested: false,
  seenAt: '2026-11-20T19:00:00Z',
  last: {
    startedAt: '2026-11-20T03:00:00Z',
    finishedAt: '2026-11-20T03:00:02Z',
    succeeded: true,
    destination: 'GOOGLE_DRIVE',
    file: 'remoterpg-2026-11-20-0400.dump',
    size: 6_500_000,
    message: null,
  },
  ...extra,
});

async function render(
  first: BackupStatus | HttpErrorResponse,
  api: Partial<Record<'setBackupDestination' | 'backUpNow' | 'backupStatus', unknown>> = {},
) {
  TestBed.configureTestingModule({
    providers: [
      ...provideApi({
        backupStatus: () =>
          first instanceof HttpErrorResponse ? throwError(() => first) : of(first),
        setBackupDestination: vi.fn(),
        backUpNow: vi.fn(),
        ...api,
      }),
    ],
  });
  const fixture = TestBed.createComponent(AdminBackups);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return { fixture, root: fixture.nativeElement as HTMLElement };
}

const radio = (root: HTMLElement, value: string) =>
  root.querySelector(`input[value="${value}"]`) as HTMLInputElement;
const button = (root: HTMLElement) =>
  [...root.querySelectorAll('button')].find((b) => b.textContent?.includes('Back up now'))!;

describe('AdminBackups', () => {
  afterEach(() => vi.useRealTimers());

  it('shows where the backups go and how the last one went', async () => {
    const { root } = await render(status());

    expect(radio(root, 'GOOGLE_DRIVE').checked).toBe(true);
    expect(radio(root, 'LOCAL').checked).toBe(false);
    expect(root.textContent).toContain('remoterpg-2026-11-20-0400.dump');
    expect(root.textContent).toContain('6.5 MB');
    expect(root.textContent).toContain('in Google Drive');
    expect(root.querySelector('.warning')).toBeNull();
  });

  it('says why the last backup failed, and when the backup service is not running', async () => {
    const { root } = await render(
      status({
        running: false,
        last: { ...status().last!, succeeded: false, message: 'disk full', file: null, size: null },
      }),
    );

    expect(root.querySelector('.failed')?.textContent).toContain('disk full');
    expect(root.textContent).toContain('backup service is not running');
  });

  it('says when no Google Drive folder is set up, and when there is no backup yet', async () => {
    const { root } = await render(status({ googleDriveAvailable: false, last: null }));

    expect(root.textContent).toContain('No Google Drive folder is set up');
    expect(root.textContent).toContain('No backup yet');
  });

  it('changes where the backups go', async () => {
    const setBackupDestination = vi.fn(() => of(status({ destination: 'LOCAL' })));
    const { fixture, root } = await render(status(), { setBackupDestination });

    radio(root, 'LOCAL').dispatchEvent(new Event('change'));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(setBackupDestination).toHaveBeenCalledWith('LOCAL');
    expect(radio(root, 'LOCAL').checked).toBe(true);
  });

  it('checks the radio of where the backups go again when changing it fails', async () => {
    const setBackupDestination = vi.fn(() =>
      throwError(() => new HttpErrorResponse({ status: 500, error: { message: 'down' } })),
    );
    const { fixture, root } = await render(status(), { setBackupDestination });

    radio(root, 'LOCAL').checked = true; // as the click does
    radio(root, 'LOCAL').dispatchEvent(new Event('change'));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(root.querySelector('.problem')?.textContent).toContain('down');
    expect(radio(root, 'GOOGLE_DRIVE').checked).toBe(true);
    expect(radio(root, 'LOCAL').checked).toBe(false);
  });

  it.each([
    [403, 'Could not load the backups. Only superadmins can see them.'],
    [502, 'Could not load the backups.'],
    [0, 'Could not load the backups.'],
  ])('says who can see them only when the server refuses (%s)', async (code, text) => {
    const error = code === 0 ? new TypeError('Failed to fetch') : null;
    const { root } = await render(new HttpErrorResponse({ status: code, error }));

    expect(root.querySelector('.problem')?.textContent?.trim()).toBe(text);
  });

  it('keeps looking while a backup is asked for when a look fails, and takes the error away once one works', async () => {
    vi.useFakeTimers();
    const asked = status({ requested: true });
    const done = status({ last: { ...status().last!, file: 'remoterpg-2026-11-20-2030.dump' } });
    const backupStatus = vi
      .fn<() => Observable<BackupStatus>>()
      .mockReturnValueOnce(of(asked))
      .mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 502 })))
      .mockReturnValue(of(done));
    const { fixture, root } = await render(asked, { backupStatus });

    await vi.advanceTimersByTimeAsync(BACKUP_POLL_MS); // this look fails, the server restarting
    fixture.detectChanges();
    expect(root.querySelector('.problem')).not.toBeNull();
    expect(backupStatus).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(BACKUP_POLL_MS); // not yet: the next look waits twice as long
    expect(backupStatus).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(BACKUP_POLL_MS);
    fixture.detectChanges();
    expect(backupStatus).toHaveBeenCalledTimes(3);
    expect(root.querySelector('.problem')).toBeNull();
    expect(root.textContent).toContain('remoterpg-2026-11-20-2030.dump');
  });

  it('asks for a backup now and looks again until it is done', async () => {
    vi.useFakeTimers();
    const asked = status({ requested: true });
    const done = status({ last: { ...status().last!, file: 'remoterpg-2026-11-20-2030.dump' } });
    const backUpNow = vi.fn((): Observable<BackupStatus> => of(asked));
    const backupStatus = vi
      .fn<() => Observable<BackupStatus>>()
      .mockReturnValueOnce(of(status()))
      .mockReturnValue(of(done));
    const { fixture, root } = await render(status(), { backUpNow, backupStatus });

    button(root).click();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    expect(root.textContent).toContain('A backup has been asked for');
    expect(button(root).disabled).toBe(true);

    await vi.advanceTimersByTimeAsync(BACKUP_POLL_MS);
    fixture.detectChanges();
    expect(root.textContent).toContain('remoterpg-2026-11-20-2030.dump');
    expect(button(root).disabled).toBe(false);
  });

  it('takes a backup whose service stopped while it ran for cut short, not for one under way', async () => {
    vi.useFakeTimers();
    const stopped = status({
      running: false,
      last: { ...status().last!, finishedAt: null, succeeded: null, file: null, size: null },
    });
    const backupStatus = vi.fn(() => of(stopped));
    const { root } = await render(stopped, { backupStatus });

    expect(root.textContent).not.toContain('Backing up');
    expect(root.querySelector('.failed')?.textContent).toContain('did not finish');
    expect(button(root).disabled).toBe(false);
    await vi.advanceTimersByTimeAsync(BACKUP_POLL_MS * 3);
    expect(backupStatus).toHaveBeenCalledTimes(1); // nothing to wait for, so no looking again
  });

  it('shows a backup started while its service runs as under way', async () => {
    const { root } = await render(
      status({
        last: { ...status().last!, finishedAt: null, succeeded: null, file: null, size: null },
      }),
    );

    expect(root.textContent).toContain('Backing up to Google Drive since');
    expect(button(root).disabled).toBe(true);
  });

  it('says so when only a superadmin may see the backups', async () => {
    const { root } = await render(
      new HttpErrorResponse({
        status: 403,
        error: { message: 'Only a superadmin may manage the backups' },
      }),
    );

    expect(root.querySelector('.problem')?.textContent).toContain('superadmin');
  });

  it('shows sizes as people read them', () => {
    expect(readableSize(512)).toBe('512 B');
    expect(readableSize(6_500)).toBe('6.5 kB');
    expect(readableSize(12_300_000)).toBe('12.3 MB');
    expect(readableSize(2_000_000_000)).toBe('2.0 GB');
  });
});
