import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { provideApi } from '../../testing/api';
import { AdminSiteNotice, SiteNoticeChange } from '../core/models';
import { VIEWER_CLOCK } from '../core/session-times';
import { NoticeService } from '../ui/notices';
import { UnsavedWork } from '../ui/unsaved-work';
import { AdminNotices } from './admin-notices';

const restart: AdminSiteNotice = {
  id: 'r',
  level: 'WARNING',
  text: 'Restart at 18:00',
  putUpAt: '2026-12-20T13:05:00Z',
  takeDownAt: '2026-12-23T17:30:00Z',
};
const news: AdminSiteNotice = {
  id: 'n',
  level: 'INFO',
  text: 'Hex maps',
  putUpAt: '2026-12-23T07:00:00Z',
  takeDownAt: null,
};

const refused = (status: number, message: string) =>
  throwError(() => new HttpErrorResponse({ status, error: { message } }));

/** The admin's section over a server in memory that has these notices up. */
async function render(up: AdminSiteNotice[]) {
  let notices = [...up];
  const down = new Map<string, AdminSiteNotice>();
  const api = {
    siteNotices: vi.fn(() => of([...notices])),
    putUpNotice: vi.fn((n: SiteNoticeChange) => {
      const notice = { ...n, id: 'new-one', putUpAt: '2026-12-23T11:00:00Z' };
      notices = [notice, ...notices];
      return of(notice);
    }),
    changeNotice: vi.fn((id: string, n: SiteNoticeChange) => {
      const before = notices.find((x) => x.id === id);
      if (!before) {
        return refused(404, 'This notice was taken down meanwhile');
      }
      notices = notices.map((x) => (x.id === id ? { ...x, ...n } : x));
      return of({ ...before, ...n });
    }),
    takeDownNotice: vi.fn((id: string) => {
      notices.filter((x) => x.id === id).forEach((x) => down.set(id, x));
      notices = notices.filter((x) => x.id !== id);
      return of(undefined);
    }),
    putBackNotice: vi.fn((id: string) => {
      notices = [...notices, down.get(id)!];
      return of(undefined);
    }),
  };
  TestBed.configureTestingModule({
    providers: [
      ...provideApi(api),
      { provide: VIEWER_CLOCK, useValue: { zone: 'Europe/Stockholm' } },
    ],
  });
  const fixture = TestBed.createComponent(AdminNotices);
  const settle = async () => {
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  };
  await settle();
  const el = fixture.nativeElement as HTMLElement;
  const button = (label: string, at = 0) =>
    [...el.querySelectorAll('button')].filter((b) => b.textContent?.trim() === label)[at];
  const press = async (label: string, at = 0) => {
    button(label, at).click();
    await settle();
  };
  const type = (selector: string, value: string) => {
    const field = el.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
    field.value = value;
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  const pick = (level: string) => {
    el.querySelector<HTMLInputElement>(`input[type=radio][aria-label="${level}"]`)!.click();
    fixture.detectChanges();
  };
  const texts = () =>
    [...el.querySelectorAll('app-site-notice-card .md')].map((x) => x.textContent?.trim());
  return { el, api, fixture, settle, button, press, type, pick, texts };
}

describe('AdminNotices', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-23T11:00:00Z') });
  });
  afterEach(() => vi.useRealTimers());

  it('lists the notices up as everybody sees them, with how long they have been up and when they go', async () => {
    const { el, texts } = await render([restart, news]);

    expect(texts()).toEqual(['Restart at 18:00', 'Hex maps']);
    expect([...el.querySelectorAll('.row .muted')].map((x) => x.textContent)).toEqual([
      'Put up on Sun 20 Dec at 14:05 · Comes down today at 18:30',
      'Put up today at 08:00',
    ]);
  });

  it('puts up a notice: news unless another level is chosen, seen as it will look', async () => {
    const { el, api, press, type, pick, button, texts } = await render([]);
    expect(el.textContent).toContain('None is up.');

    await press('Add notice');
    expect(el.querySelector('app-notice-form .muted')?.textContent).toContain('News.');
    expect(button('Put up').disabled).toBe(true);
    type('textarea', 'Restart at **18:00**');
    pick('Warning');

    const preview = el.querySelector('.preview app-site-notice-card')!;
    expect(preview.classList).toContain('warning');
    expect(preview.querySelector('strong')?.textContent).toBe('18:00');
    expect(el.querySelector('.count')?.textContent).toBe('20 of 500');
    await press('Put up');

    expect(api.putUpNotice).toHaveBeenCalledWith({
      level: 'WARNING',
      text: 'Restart at **18:00**',
      takeDownAt: null,
    });
    expect(texts()).toEqual(['Restart at 18:00']);
    expect(el.querySelector('app-notice-form')).toBeNull();
  });

  it("takes a time to come down in the admin's clock: a whole one, not passed", async () => {
    const { el, api, press, type, button } = await render([]);
    await press('Add notice');
    type('textarea', 'Restart');

    type('input[type=date]', '2026-12-23');
    expect(button('Put up').disabled).toBe(true);
    expect(el.textContent).toContain('Give both the date and the time');
    type('input[type=time]', '11:00');
    expect(button('Put up').disabled).toBe(true);
    expect(el.textContent).toContain('That time has passed.');
    type('input[type=time]', '18:30');
    await press('Put up');

    expect(api.putUpNotice).toHaveBeenCalledWith({
      level: 'INFO',
      text: 'Restart',
      takeDownAt: '2026-12-23T17:30:00.000Z',
    });
  });

  it('changes a notice in its place, its time and level as they were until changed', async () => {
    const { el, api, press, type, texts } = await render([restart, news]);

    await press('Edit');
    expect(el.querySelector<HTMLInputElement>('input[type=date]')!.value).toBe('2026-12-23');
    expect(el.querySelector<HTMLInputElement>('input[type=time]')!.value).toBe('18:30');
    type('textarea', 'Restart at 19:00');
    await press('Clear');
    await press('Save');

    expect(api.changeNotice).toHaveBeenCalledWith('r', {
      level: 'WARNING',
      text: 'Restart at 19:00',
      takeDownAt: null,
    });
    expect(texts()).toEqual(['Restart at 19:00', 'Hex maps']);
  });

  it('takes a notice down at once, and Undo puts it back', async () => {
    const { api, press, settle, texts } = await render([restart, news]);

    await press('Take down');
    expect(texts()).toEqual(['Hex maps']);

    const told = TestBed.inject(NoticeService);
    told.act(told.notices().find((n) => n.action?.label === 'Undo')!.id);
    await settle();
    expect(api.putBackNotice).toHaveBeenCalledWith('r');
    expect(texts()).toContain('Restart at 18:00');
  });

  it('says why a notice cannot be put back', async () => {
    const { api, press, settle } = await render([restart]);
    api.putBackNotice.mockReturnValueOnce(refused(409, 'At most 3 notices are up at once'));

    await press('Take down');
    const told = TestBed.inject(NoticeService);
    told.act(told.notices()[0].id);
    await settle();

    expect(told.notices().map((n) => n.text)).toContain('At most 3 notices are up at once');
  });

  it('keeps what is written when another admin took the notice down meanwhile, to put up anew', async () => {
    const { el, api, press, type, texts } = await render([restart]);
    await press('Edit');
    type('textarea', 'Restart at 19:00');
    api.takeDownNotice('r'); // elsewhere

    await press('Save');
    expect(el.querySelector('app-notice-form [role="alert"]')?.textContent).toContain(
      'taken down meanwhile',
    );
    expect(el.querySelector('textarea')!.value).toBe('Restart at 19:00');
    await press('Put up');

    expect(texts()).toEqual(['Restart at 19:00']);
  });

  it('says why saving failed and keeps what is written', async () => {
    const { el, api, press, type } = await render([]);
    api.putUpNotice.mockReturnValueOnce(refused(409, 'At most 3 notices are up at once'));
    await press('Add notice');
    type('textarea', 'A fourth');

    await press('Put up');

    expect(el.querySelector('app-notice-form [role="alert"]')?.textContent).toContain('At most 3');
    expect(el.querySelector('textarea')!.value).toBe('A fourth');
  });

  it('offers no fourth, and one to write at a time', async () => {
    const full = await render([restart, news, { ...news, id: 'm' }]);
    expect(full.button('Add notice').disabled).toBe(true);
    expect(full.el.textContent).toContain('Three are up');
    TestBed.resetTestingModule();

    const { press, button } = await render([restart, news]);
    await press('Edit');
    expect(button('Edit').disabled).toBe(true); // the other notice's
    expect(button('Add notice').disabled).toBe(true);
    await press('Cancel');
    expect(button('Edit').disabled).toBe(false);
  });

  it('holds back a reload for a new version while something is written', async () => {
    const { press, type } = await render([]);
    const unsaved = TestBed.inject(UnsavedWork);
    await press('Add notice');
    expect(unsaved.anyDraft()).toBe(false);

    type('textarea', 'Restart');
    expect(unsaved.anyDraft()).toBe(true);
    await press('Cancel');
    expect(unsaved.anyDraft()).toBe(false);
  });

  it('says when the notices cannot be read, or one not be taken down', async () => {
    const { el, api, press, texts } = await render([restart]);
    api.takeDownNotice.mockReturnValueOnce(throwError(() => new Error('offline')));
    await press('Take down');
    expect(el.querySelector('.problem')?.textContent).toBe('Could not take down the notice.');
    expect(texts()).toEqual(['Restart at 18:00']);

    api.siteNotices.mockReturnValueOnce(throwError(() => new Error('offline')) as never);
    await press('Take down');
    expect(el.querySelector('.problem')?.textContent).toBe('Could not load the notices.');
  });
});
