import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { provideApi } from '../../testing/api';
import { LimitsService } from '../core/limits';
import { AdminTrashedCampaign } from '../core/models';
import { RejoinKeysService } from '../core/rejoin-keys.service';
import { NoticeService } from '../ui/notices';
import { AdminTrash } from './admin-trash';

const DAY = 24 * 60 * 60 * 1000;
const gone: AdminTrashedCampaign = {
  id: 's1',
  name: 'Gone',
  gameMaster: 'Morgan',
  owner: 'morgan@example.com',
  participants: 4,
  trashedAt: new Date(Date.now() - 2 * DAY).toISOString(),
  goneAt: new Date(Date.now() + 28 * DAY - 1000).toISOString(),
  byAdmin: true,
};

async function render(api: Record<string, unknown>) {
  const forgetSession = vi.fn();
  TestBed.configureTestingModule({
    providers: [...provideApi(api), { provide: RejoinKeysService, useValue: { forgetSession } }],
  });
  const fixture = TestBed.createComponent(AdminTrash);
  const settle = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  await settle();
  const root = fixture.nativeElement as HTMLElement;
  const click = async (label: string) => {
    [...root.querySelectorAll('button')]
      .find((b) => b.getAttribute('aria-label') === label || b.textContent?.trim() === label)!
      .click();
    await settle();
  };
  const told = () =>
    TestBed.inject(NoticeService)
      .notices()
      .map((n) => n.text);
  return { fixture, root, click, told, forgetSession };
}

describe('AdminTrash', () => {
  it('lists whose each is, when it was deleted and by whom, and how long is left', async () => {
    const { root } = await render({
      trashedSessions: () => of([gone, { ...gone, id: 's2', owner: null, byAdmin: false }]),
    });
    const cells = [...root.querySelectorAll('tbody tr')].map((row) =>
      [...row.querySelectorAll('td')].map((td) => td.textContent?.trim()),
    );
    expect(cells[0].slice(0, 4)).toEqual(['Gone', 'Morgan', 'morgan@example.com', '4']);
    expect(cells[0][4]).toMatch(/ · 28 days left · by an admin$/);
    expect(cells[1][2]).toBe('Nobody');
    expect(cells[1][4]).toMatch(/ · 28 days left$/);
  });

  it('says how long they wait on this server', async () => {
    const { fixture, root } = await render({ trashedSessions: () => of([gone]) });
    expect(root.querySelector('.lead')?.textContent).toContain('wait here for 30 days, then');
    vi.stubGlobal('fetch', async () => Response.json({ campaignTrashDays: 90 }));

    await TestBed.inject(LimitsService).load();
    fixture.detectChanges();

    expect(root.querySelector('.lead')?.textContent).toContain('wait here for 90 days, then');
    vi.unstubAllGlobals();
  });

  it('says when it is empty, and when it could not be read', async () => {
    expect((await render({ trashedSessions: () => of([]) })).root.textContent).toContain(
      'The trash is empty.',
    );
    TestBed.resetTestingModule();
    const { root } = await render({ trashedSessions: () => throwError(() => new Error('down')) });
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('Could not load the trash');
  });

  it('restores one, or says why not', async () => {
    const restoreSession = vi
      .fn()
      .mockReturnValueOnce(throwError(() => new Error('down')))
      .mockReturnValue(of(void 0));
    const { fixture, root, click, told } = await render({
      trashedSessions: () => of([gone]),
      restoreSession,
    });
    const restored = vi.fn();
    fixture.componentInstance.restored.subscribe(restored);

    await click('Restore Gone');
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('Could not restore Gone');
    expect(restored).not.toHaveBeenCalled();

    await click('Restore Gone');
    expect(restoreSession).toHaveBeenCalledWith('s1');
    expect(restored).toHaveBeenCalledOnce();
    expect(root.querySelector('tbody')).toBeNull();
    expect(told()).toEqual(['Restored Gone.']);
  });

  it('says that it is not certain when no answer came', async () => {
    const lost = new HttpErrorResponse({ status: 0, error: new TypeError('Failed to fetch') });
    const { fixture, root, click } = await render({
      trashedSessions: () => of([gone]),
      restoreSession: () => throwError(() => lost),
      deleteSessionForGood: () => throwError(() => lost),
    });

    await click('Restore Gone');
    expect(root.querySelector('[role="alert"]')?.textContent).toContain(
      'not certain whether Gone was restored',
    );

    await click('Delete Gone for good');
    const field = root.querySelector<HTMLInputElement>('input[name="confirmDelete"]')!;
    field.value = 'delete';
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    await click('Delete for good');
    expect(root.querySelector('[role="dialog"] [role="alert"]')?.textContent).toContain(
      'not certain whether Gone was deleted',
    );
  });

  it('deletes one for good once the word is typed, as people are in it', async () => {
    const deleteSessionForGood = vi
      .fn()
      .mockReturnValueOnce(throwError(() => new Error('down')))
      .mockReturnValue(of(void 0));
    const { fixture, root, click, told, forgetSession } = await render({
      trashedSessions: () => of([gone]),
      deleteSessionForGood,
    });
    await click('Delete Gone for good');
    const field = root.querySelector<HTMLInputElement>('input[name="confirmDelete"]')!;
    expect(root.querySelector('a[download]')).toBeNull();
    field.value = 'delete';
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    await click('Delete for good');
    expect(root.querySelector('[role="dialog"] [role="alert"]')?.textContent).toContain(
      'Could not delete the campaign',
    );
    await click('Delete for good');
    expect(deleteSessionForGood).toHaveBeenCalledWith('s1');
    expect(root.querySelector('[role="dialog"], tbody')).toBeNull();
    expect(forgetSession).toHaveBeenCalledWith('s1');
    expect(told()).toEqual(['Deleted Gone for good.']);
  });
});
