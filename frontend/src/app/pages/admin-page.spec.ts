import { HttpErrorResponse } from '@angular/common/http';
import { provideBoardStore } from '../../testing/board-store';
import { signal, WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { Observable, of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { provideApi } from '../../testing/api';

import { BoardStore } from '../core/board.store';
import {
  AdminSession,
  AuthStatus,
  CampaignDeletionPreview,
  NewOwnerChoices,
  SessionInfo,
} from '../core/models';
import { RejoinKeysService } from '../core/rejoin-keys.service';
import { chooseFile } from '../../testing/dom-helpers';
import { NoticeService } from '../ui/notices';
import { AdminPage } from './admin-page';

const campaign: AdminSession = {
  id: 'session-2',
  name: 'The Lost Mine',
  joinCode: 'ABCD2345',
  gameMaster: 'Morgan',
  participantCount: 4,
  mapCount: 3,
  imageCount: 7,
  createdAt: '2026-10-04T18:00:00Z',
  ownerEmail: null,
  ownerLeftAt: null,
  canOpen: true,
  canDownload: true,
};

const currentCampaign: AdminSession = {
  ...campaign,
  id: 'session-1',
  name: 'Current campaign',
  joinCode: 'CURRENT1',
  gameMaster: 'Admin',
};

const importedInfo: SessionInfo = {
  sessionId: 'session-3',
  sessionName: 'The Lost Mine',
  joinCode: 'NEWCODE2',
  participantId: 'gm-3',
  displayName: 'Admin',
  role: 'GM',
  rejoinKey: 'new-key',
};

/** No answer came, as the browser tells it. */
const lost = new HttpErrorResponse({ status: 0, error: new TypeError('Failed to fetch') });

async function render(
  campaigns: AdminSession[] = [campaign],
  authStatus: AuthStatus | Error = {
    loginRequired: true,
    canHost: true,
    email: 'a@b.c',
    role: 'ADMIN',
  },
) {
  const importSession = vi.fn(() => of(importedInfo));
  const joinSession = vi.fn(() => of(importedInfo));
  const enter = vi.fn();
  const remember = vi.fn();
  const forgetSession = vi.fn();
  const deleteAdminSession = vi.fn(() => of(void 0));
  const sessionDeletion = vi.fn((id: string): Observable<CampaignDeletionPreview> =>
    of({ name: campaigns.find((c) => c.id === id)!.name, others: [], nextSession: null }),
  );
  const restoreSession = vi.fn(() => of(void 0));
  const goHome = vi.fn();
  const trashedSessions = () =>
    of([
      {
        id: 'gone-1',
        name: 'Gone',
        gameMaster: 'Morgan',
        owner: null,
        participants: 1,
        trashedAt: '2026-12-20T10:00:00Z',
        goneAt: '2027-01-19T10:00:00Z',
        byAdmin: false,
      },
    ]);
  const setCampaignOwner = vi.fn((): Observable<void> => of(void 0));
  const newOwnerChoices = vi.fn((): Observable<NewOwnerChoices> => of(choices));
  const renameCampaign = vi.fn((_: string, name: string) => of({ name }));
  const campaignRenamed = vi.fn();
  const adminSessions = vi.fn(() => of(campaigns));
  const adminEnter = vi.fn((sessionId: string) => of({ ...importedInfo, sessionId }));
  const navigate = vi.fn(async () => true);
  const me = signal<SessionInfo | null>({
    sessionId: 'session-1',
    sessionName: 'Current campaign',
    joinCode: 'CURRENT1',
    participantId: 'gm-1',
    displayName: 'Admin',
    role: 'GM',
    rejoinKey: 'key',
  });
  TestBed.configureTestingModule({
    providers: [
      ...provideApi({
        adminSessions,
        adminEnter,
        authStatus: () =>
          authStatus instanceof Error ? throwError(() => authStatus) : of(authStatus),
        deleteAdminSession,
        sessionDeletion,
        restoreSession,
        trashedSessions,
        setCampaignOwner,
        newOwnerChoices,
        renameCampaign,
        adminImageUrl: (sessionId: string, imageId: string) => `/img/${sessionId}/${imageId}`,
        exportSessionUrl: (sessionId: string) => `/export/${sessionId}`,
        importSession,
        joinSession,
      }),
      ...provideBoardStore({ me, enter, goHome, campaignRenamed }),
      { provide: RejoinKeysService, useValue: { remember, forgetSession } },
      provideRouter([]),
    ],
  });
  vi.spyOn(TestBed.inject(Router), 'navigate').mockImplementation(navigate);
  const fixture = TestBed.createComponent(AdminPage);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return {
    fixture,
    root: fixture.nativeElement as HTMLElement,
    deleteAdminSession,
    restoreSession,
    goHome,
    sessionDeletion,
    setCampaignOwner,
    newOwnerChoices,
    renameCampaign,
    campaignRenamed,
    adminSessions,
    adminEnter,
    importSession,
    joinSession,
    enter,
    remember,
    forgetSession,
    navigate,
  };
}

const choices: NewOwnerChoices = {
  owner: 'Olle',
  ownerStays: true,
  you: null,
  users: [
    {
      id: 'u-alice',
      displayName: 'Alice',
      email: 'alice@example.com',
      methods: ['GOOGLE'],
      createdAt: '2026-10-04T18:00:00Z',
      place: null,
    },
  ],
};

describe('AdminPage', () => {
  it('lists session details', async () => {
    const { root } = await render();

    expect(root.textContent).toContain('The Lost Mine');
    expect(root.textContent).toContain('Morgan');
    expect(root.textContent).toContain('ABCD2345');
    // The campaign id is only for looking up, so it is on the name's tooltip rather than in the table.
    expect(root.textContent).not.toContain('session-2');
    const names = [...root.querySelectorAll('tbody strong')].map((n) => n.getAttribute('title'));
    expect(names).toContain('Campaign id: session-2');
    expect(root.querySelector('tbody')?.textContent).toContain('4');
    expect(root.querySelector('tbody')?.textContent).toContain('3');
    expect(root.querySelector('tbody')?.textContent).toContain('7');
  });

  const importButton = (root: HTMLElement) =>
    [...root.querySelectorAll('button')].find((b) => b.textContent?.includes('Import campaign'));

  it('lets an admin import and download every campaign', async () => {
    const { root } = await render();

    expect(root.querySelector('h1')?.textContent).toBe('All campaigns');
    expect(importButton(root)).toBeDefined();
    expect(root.querySelector('a.export')).not.toBeNull();
  });

  describe('giving a campaign to another owner', () => {
    const changeOwner = (root: HTMLElement) =>
      root.querySelector<HTMLButtonElement>('[aria-label="Change the owner of The Lost Mine"]')!;
    const dialog = (root: HTMLElement) => root.querySelector('[role="dialog"]');
    const give = (root: HTMLElement) =>
      dialog(root)!.querySelector<HTMLButtonElement>('button.primary')!;
    const owned = { ...campaign, ownerEmail: 'olle@example.com' };

    async function open(page: Awaited<ReturnType<typeof render>>) {
      changeOwner(page.root).click();
      await page.fixture.whenStable();
      page.fixture.detectChanges();
    }

    async function chooseAlice(page: Awaited<ReturnType<typeof render>>) {
      dialog(page.root)!.querySelector<HTMLInputElement>('input[type="radio"]')!.click();
      page.fixture.detectChanges();
      give(page.root).click();
      await page.fixture.whenStable();
      page.fixture.detectChanges();
    }

    it('shows the owners, asks who is next, and reads the campaigns again once it is given', async () => {
      const page = await render([owned]);
      const { root, setCampaignOwner, newOwnerChoices, adminSessions } = page;
      expect(root.querySelector('thead')?.textContent).toContain('Owner');
      expect(root.querySelector('tbody')?.textContent).toContain('olle@example.com');

      await open(page);
      expect(newOwnerChoices).toHaveBeenCalledWith('session-2');
      expect(dialog(root)?.querySelector('h2')?.textContent).toBe('New owner of The Lost Mine');
      expect(setCampaignOwner).not.toHaveBeenCalled();

      adminSessions.mockReturnValue(
        of([{ ...owned, ownerEmail: 'alice@example.com', participantCount: 55 }]),
      );
      await chooseAlice(page);

      expect(setCampaignOwner).toHaveBeenCalledWith('session-2', 'u-alice');
      expect(dialog(root)).toBeNull();
      expect(root.querySelector('tbody')?.textContent).toContain('alice@example.com');
      expect(root.querySelector('tbody')?.textContent).toContain('55');
      expect(TestBed.inject(NoticeService).notices().at(-1)?.text).toBe(
        '"Alice", who signs in as alice@example.com, now owns "The Lost Mine".',
      );
    });

    it('says that it is not certain whether it was given away when no answer came', async () => {
      const page = await render([owned]);
      page.setCampaignOwner.mockReturnValueOnce(throwError(() => lost));
      await open(page);
      await chooseAlice(page);

      expect(dialog(page.root)?.querySelector('[role="alert"]')?.textContent).toContain(
        'not certain whether The Lost Mine has a new owner',
      );
    });

    it('keeps the dialog open and says why the campaign was not given away', async () => {
      const page = await render([owned]);
      page.setCampaignOwner.mockReturnValueOnce(
        throwError(
          () =>
            new HttpErrorResponse({
              status: 404,
              error: { message: 'That user is not approved any more' },
            }),
        ),
      );
      await open(page);
      await chooseAlice(page);

      expect(dialog(page.root)?.querySelector('[role="alert"]')?.textContent).toBe(
        'That user is not approved any more',
      );
      expect(page.root.querySelector('tbody')?.textContent).toContain('olle@example.com');
      expect(give(page.root).disabled).toBe(false);
    });

    it('sets the names apart from how the new owner signs in, whatever they chose to be called', async () => {
      const page = await render([owned]);
      const name = 'Anna", who signs in as anna@example.com, "';
      const users = [{ ...choices.users[0], displayName: name }];
      page.newOwnerChoices.mockReturnValueOnce(of({ ...choices, users }));
      await open(page);
      await chooseAlice(page);
      expect(TestBed.inject(NoticeService).notices().at(-1)?.text).toBe(
        `"Anna', who signs in as anna@example.com, '", who signs in as alice@example.com, now owns "The Lost Mine".`,
      );
    });

    it('stays open while the campaign is given away, as closing it would not stop that', async () => {
      const page = await render([owned]);
      const saved = new Subject<void>();
      page.setCampaignOwner.mockReturnValueOnce(saved);
      await open(page);
      await chooseAlice(page);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      page.fixture.detectChanges();
      expect(dialog(page.root)).not.toBeNull();

      saved.next();
      saved.complete();
      await page.fixture.whenStable();
      page.fixture.detectChanges();
      expect(dialog(page.root)).toBeNull();
    });

    it('says when the users could not be loaded, and leaves an answer that comes after it was closed', async () => {
      const page = await render([owned]);
      page.newOwnerChoices.mockReturnValueOnce(throwError(() => new Error('down')));
      await open(page);
      expect(dialog(page.root)?.querySelector('[role="alert"]')?.textContent).toBe(
        'Could not load the users.',
      );

      const answer = new Subject<NewOwnerChoices>();
      page.newOwnerChoices.mockReturnValueOnce(answer);
      const cancel = () =>
        [...dialog(page.root)!.querySelectorAll('button')].find(
          (b) => b.textContent?.trim() === 'Cancel',
        )!;
      cancel().click();
      page.fixture.detectChanges();
      changeOwner(page.root).click();
      page.fixture.detectChanges();
      cancel().click();
      answer.next(choices);
      answer.complete();
      await page.fixture.whenStable();
      page.fixture.detectChanges();
      expect(dialog(page.root)).toBeNull();
    });

    it('says that a campaign has no owner, and since when', async () => {
      const cells = async (more: Partial<AdminSession>) => {
        const { root } = await render([{ ...campaign, ownerEmail: null, ...more }]);
        const give = root.querySelector('[aria-label="Give The Lost Mine to somebody"]')!;
        expect(give.textContent?.trim()).toBe('Give to...');
        return [...give.closest('tr')!.cells].map((c) =>
          c.textContent!.replace(/\s+/g, ' ').trim(),
        );
      };
      expect(await cells({})).toContain('No owner Give to...');

      TestBed.resetTestingModule();
      const left = await cells({ gameMaster: null, ownerLeftAt: '2026-12-26T12:00:00Z' });
      expect(left).toContain('No owner since 2026-12-26 Give to...');
      expect(left).toContain('None');
    });
  });

  describe('renaming a campaign', () => {
    const renameLink = (root: HTMLElement, name: string) =>
      root.querySelector<HTMLButtonElement>(`[aria-label="Rename ${name}"]`)!;

    async function rename(page: Awaited<ReturnType<typeof render>>, from: string, to: string) {
      renameLink(page.root, from)?.click();
      page.fixture.detectChanges();
      const input = page.root.querySelector<HTMLInputElement>(
        `input[aria-label="New name for ${from}"]`,
      )!;
      expect(input.maxLength).toBe(100);
      input.value = to;
      input.form!.requestSubmit();
      await page.fixture.whenStable();
      page.fixture.detectChanges();
      return input;
    }

    it('shows the name as the server stored it, in this tab too when it is in the campaign', async () => {
      const page = await render([campaign, currentCampaign]);
      await rename(page, 'The Lost Mine', '  Dark Woods ');

      expect(page.renameCampaign).toHaveBeenCalledWith('session-2', 'Dark Woods');
      expect(renameLink(page.root, 'Dark Woods')).not.toBeNull();
      expect(page.root.querySelector('tbody input')).toBeNull();
      expect(page.campaignRenamed).not.toHaveBeenCalled();

      await rename(page, 'Current campaign', 'Mine');
      expect(page.campaignRenamed).toHaveBeenCalledWith('Mine');
    });

    it('asks the server nothing for the same name, and says under the field why one was refused', async () => {
      const page = await render();
      await rename(page, 'The Lost Mine', 'The Lost Mine ');
      expect(page.renameCampaign).not.toHaveBeenCalled();
      expect(page.root.querySelector('tbody input')).toBeNull();

      page.renameCampaign.mockReturnValueOnce(throwError(() => new Error('down')));
      const input = await rename(page, 'The Lost Mine', 'Dark Woods');
      expect(input.isConnected).toBe(true);
      expect(input.closest('td')?.querySelector('[role="alert"]')?.textContent).toBe(
        'Could not rename The Lost Mine.',
      );
    });

    it('says that it is not certain when no answer came', async () => {
      const page = await render();
      page.renameCampaign.mockReturnValueOnce(throwError(() => lost));
      const input = await rename(page, 'The Lost Mine', 'Dark Woods');
      expect(input.closest('td')?.querySelector('[role="alert"]')?.textContent).toContain(
        'not certain whether The Lost Mine was renamed',
      );
    });
  });

  it('links back to the board from a campaign, and home for an admin in none', async () => {
    const { root, fixture } = await render();
    const back = () => root.querySelector('app-page-header a');
    expect(back()?.getAttribute('aria-label')).toBe('Back to board');
    expect(back()?.getAttribute('href')).toBe('/board');

    (TestBed.inject(BoardStore).me as WritableSignal<SessionInfo | null>).set(null);
    fixture.detectChanges();
    expect(back()?.getAttribute('aria-label')).toBe('Back to the home page');
    expect(back()?.getAttribute('href')).toBe('/');
  });

  it('shows the row buttons as icons only while the table would not fit with their words', async () => {
    const { root, fixture } = await render();
    const wrap = root.querySelector('.table-wrap') as HTMLElement;
    const table = wrap.querySelector('table') as HTMLTableElement;
    let natural = 900;
    table.getBoundingClientRect = () => ({ width: natural }) as DOMRect;
    Object.defineProperty(wrap, 'clientWidth', { value: 1000, configurable: true });
    const resize = () => {
      window.dispatchEvent(new Event('resize'));
      fixture.detectChanges();
      return table.classList.contains('compact');
    };

    expect(resize()).toBe(false);
    natural = 1100;
    expect(resize()).toBe(true);
    // The words stay in the buttons' names, and their tooltips say what they do.
    expect(root.querySelector('[aria-label="Delete The Lost Mine"]')?.getAttribute('title')).toBe(
      'Delete the campaign',
    );
    natural = 950;
    expect(resize()).toBe(false);
  });

  it('says in words what each campaign button does', async () => {
    const { root } = await render();
    const text = (label: string) =>
      root.querySelector(`[aria-label="${label} The Lost Mine"]`)?.textContent?.trim();
    expect([text('Switch to'), text('Export'), text('Delete')]).toEqual([
      'Switch',
      'Download',
      'Delete',
    ]);
  });

  it('offers switching and downloading only for campaigns the viewer may open', async () => {
    const { root } = await render([{ ...campaign, canOpen: false, canDownload: false }]);

    expect(root.querySelector('[aria-label="Switch to The Lost Mine"]')).toBeNull();
    expect(root.querySelector('[aria-label="Export The Lost Mine"]')).toBeNull();
    expect(root.querySelector('[aria-label="Delete The Lost Mine"]')).not.toBeNull();
  });

  it('switches to a campaign as its game master through the server, without joining with their key', async () => {
    const { fixture, root, adminEnter, enter, navigate, remember } = await render();

    (root.querySelector('[aria-label="Switch to The Lost Mine"]') as HTMLButtonElement).click();
    await fixture.whenStable();

    expect(adminEnter).toHaveBeenCalledWith('session-2');
    expect(enter).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 'session-2' }));
    expect(navigate).toHaveBeenCalledWith(['/board']);
    // No key is kept for joining later: it would only work for the account it belongs to.
    expect(remember).not.toHaveBeenCalled();
  });

  it('offers every campaign as a download', async () => {
    const { root } = await render();

    const link = root.querySelector('a[aria-label="Export The Lost Mine"]') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/export/session-2');
    expect(link.hasAttribute('download')).toBe(true);
  });

  it('imports a campaign, remembers the game master and can open it', async () => {
    const { fixture, root, importSession, joinSession, enter, remember, navigate } = await render();

    chooseFile(root, 'lost-mine.rrpg.zip');
    await fixture.whenStable();
    fixture.detectChanges();

    expect(importSession).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'lost-mine.rrpg.zip' }),
    );
    expect(remember).toHaveBeenCalledWith('NEWCODE2', {
      rejoinKey: 'new-key',
      displayName: 'Admin',
      role: 'GM',
      sessionId: 'session-3', // so that leaving the campaign forgets the key
    });
    const notice = root.querySelector('[role="status"]') as HTMLElement;
    expect(notice.textContent).toContain('NEWCODE2');

    (notice.querySelector('button') as HTMLButtonElement).click();
    await fixture.whenStable();

    expect(joinSession).toHaveBeenCalledWith('NEWCODE2', 'Admin', 'new-key');
    expect(enter).toHaveBeenCalledWith(importedInfo);
    expect(navigate).toHaveBeenCalledWith(['/board']);
  });

  it('takes the notice of an imported campaign away when that campaign is deleted', async () => {
    const sasserine = { ...campaign, id: 'session-3', name: 'Sasserine' };
    const { fixture, root, forgetSession } = await render([campaign, sasserine]);
    const notice = () => root.querySelector('p.banner[role="status"]');
    const deleteRow = async (name: string) => {
      (root.querySelector(`button[aria-label="Delete ${name}"]`) as HTMLButtonElement).click();
      await fixture.whenStable();
      fixture.detectChanges();
      (
        [...root.querySelectorAll('button')].find(
          (button) => button.textContent?.trim() === 'Delete campaign',
        ) as HTMLButtonElement
      ).click();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    chooseFile(root, 'sasserine.rrpg.zip');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(notice()?.textContent).toContain('NEWCODE2');

    await deleteRow('The Lost Mine');
    expect(notice()).not.toBeNull();
    expect(forgetSession).not.toHaveBeenCalled();

    await deleteRow('Sasserine');
    expect(notice()).toBeNull();
    expect(forgetSession).not.toHaveBeenCalled(); // it may be restored
  });

  it('says an import worked when only reloading the list failed, so it is not imported twice', async () => {
    const { fixture, root, importSession, adminSessions } = await render();
    adminSessions.mockReturnValue(throwError(() => new Error('offline')));

    chooseFile(root, 'lost-mine.rrpg.zip');
    await fixture.whenStable();
    fixture.detectChanges();

    expect(importSession).toHaveBeenCalledTimes(1);
    expect(root.querySelector('[role="status"]')?.textContent).toContain('NEWCODE2');
    expect(root.textContent).toContain(
      'The campaign was imported, but the list could not be reloaded',
    );
    expect(root.textContent).not.toContain('Could not import the campaign');
  });

  it('links the pictures of each campaign to their own page', async () => {
    const { root } = await render();

    const link = root.querySelector(
      'tbody a[href="/admin/pictures/session-2"]',
    ) as HTMLAnchorElement;
    expect(link.textContent?.trim()).toBe('7 pictures');
    expect(link.title).toBe('See, rename and delete the pictures of The Lost Mine');
  });

  it('says one picture as one', async () => {
    const { root } = await render([{ ...campaign, imageCount: 1 }]);

    expect(
      root.querySelector('tbody a[href="/admin/pictures/session-2"]')?.textContent?.trim(),
    ).toBe('1 picture');
  });

  it('marks the current campaign and warns that deleting it leads back to the home page', async () => {
    const { fixture, root } = await render([currentCampaign, campaign]);
    const currentRow = [...root.querySelectorAll('tbody tr')].find((row) =>
      row.textContent?.includes('Current campaign'),
    ) as HTMLTableRowElement;

    expect(currentRow.classList.contains('current')).toBe(true);
    expect(currentRow.querySelector('.current-label')?.textContent?.trim()).toBe('Current');
    (
      currentRow.querySelector('button[aria-label="Delete Current campaign"]') as HTMLButtonElement
    ).click();
    await fixture.whenStable();
    fixture.detectChanges();

    const dialog = root.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.querySelector('.current')?.textContent).toContain('back to the home page');
  });

  it('requires confirmation before deleting and removes the deleted row', async () => {
    const { fixture, root, deleteAdminSession } = await render();

    (root.querySelector('button[aria-label="Delete The Lost Mine"]') as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(root.querySelector('[role="dialog"]')?.textContent).toContain('The Lost Mine');

    (
      [...root.querySelectorAll('button')].find(
        (button) => button.textContent?.trim() === 'Delete campaign',
      ) as HTMLButtonElement
    ).click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(deleteAdminSession).toHaveBeenCalledWith('session-2');
    expect(root.textContent).not.toContain('The Lost Mine');
    expect(
      TestBed.inject(NoticeService)
        .notices()
        .map((n) => n.text),
    ).toEqual(['Moved The Lost Mine to the trash.']);
  });

  it('restores the campaign just deleted with Undo', async () => {
    const { fixture, root, restoreSession, adminSessions } = await render();
    (root.querySelector('button[aria-label="Delete The Lost Mine"]') as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(root.querySelector('[role="dialog"] .as-admin')).not.toBeNull();
    (
      [...root.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === 'Delete campaign',
      ) as HTMLButtonElement
    ).click();
    await fixture.whenStable();

    const notices = TestBed.inject(NoticeService);
    notices.act(notices.notices()[0].id);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();

    expect(restoreSession).toHaveBeenCalledWith('session-2');
    expect(adminSessions).toHaveBeenCalledTimes(2);
    expect(root.querySelector('tbody')?.textContent).toContain('The Lost Mine');
  });

  it('goes home without ending anything when the campaign this tab is in is deleted', async () => {
    const { fixture, root, goHome, navigate } = await render([currentCampaign]);
    (
      root.querySelector('button[aria-label="Delete Current campaign"]') as HTMLButtonElement
    ).click();
    await fixture.whenStable();
    fixture.detectChanges();
    (
      [...root.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === 'Delete campaign',
      ) as HTMLButtonElement
    ).click();
    await fixture.whenStable();

    expect(goHome).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledWith(['/']);
  });

  it('shows the trash in place of the campaigns, and those again', async () => {
    const { fixture, root, adminSessions, restoreSession } = await render();
    const toggle = () => root.querySelector<HTMLButtonElement>('button.trash-view')!;
    expect(toggle().textContent?.trim()).toBe('Trash');

    toggle().click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(root.querySelector('app-admin-trash tbody')?.textContent).toContain('Gone');
    expect(root.querySelector('button[aria-label^="Switch"]')).toBeNull();
    (root.querySelector('[aria-label="Restore Gone"]') as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(restoreSession).toHaveBeenCalledWith('gone-1');
    expect(adminSessions).toHaveBeenCalledTimes(2);

    expect(toggle().textContent?.trim()).toBe('Back to all campaigns');
    toggle().click();
    fixture.detectChanges();
    expect(root.querySelector('app-admin-trash')).toBeNull();
    expect(root.querySelector('tbody')?.textContent).toContain('The Lost Mine');
  });

  it('says in the dialog why what goes with a campaign could not be told', async () => {
    const { fixture, root, sessionDeletion } = await render();
    sessionDeletion.mockReturnValue(throwError(() => new Error('offline')));

    (root.querySelector('button[aria-label="Delete The Lost Mine"]') as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(root.querySelector('[role="dialog"] .problem')?.textContent).toContain(
      'Could not ask the server.',
    );
  });

  it('says that it is not certain when no answer came to a deletion, or to its Undo', async () => {
    const { fixture, root, deleteAdminSession, restoreSession } = await render();
    deleteAdminSession.mockReturnValueOnce(throwError(() => lost));
    restoreSession.mockReturnValueOnce(throwError(() => lost));
    const press = async (label: string) => {
      [...root.querySelectorAll('button')]
        .find((b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === label)!
        .click();
      await fixture.whenStable();
      fixture.detectChanges();
    };

    await press('Delete The Lost Mine');
    await press('Delete campaign');
    expect(root.querySelector('[role="dialog"] .problem')?.textContent).toContain(
      'not certain whether The Lost Mine was moved to the trash',
    );

    await press('Delete campaign');
    const notices = TestBed.inject(NoticeService);
    notices.act(notices.notices()[0].id);
    await fixture.whenStable();
    expect(notices.notices().at(-1)?.text).toContain(
      'not certain whether The Lost Mine was restored',
    );
  });

  it("gives the server's reason when a campaign cannot be deleted", async () => {
    const { fixture, root, deleteAdminSession } = await render();
    deleteAdminSession.mockReturnValueOnce(
      throwError(
        () => new HttpErrorResponse({ status: 409, error: { message: 'A backup is running.' } }),
      ),
    );

    (root.querySelector('button[aria-label="Delete The Lost Mine"]') as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();
    (
      [...root.querySelectorAll('button')].find(
        (button) => button.textContent?.trim() === 'Delete campaign',
      ) as HTMLButtonElement
    ).click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(root.querySelector('.problem')?.textContent).toContain('A backup is running.');
    expect(root.textContent).toContain('The Lost Mine');
  });
});
