import { HttpErrorResponse } from '@angular/common/http';
import { provideBoardStore } from '../../testing/board-store';
import { signal, WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { Observable, of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { provideApi } from '../../testing/api';

import { BoardStore } from '../core/board.store';
import { AdminSession, AuthStatus, CampaignDeletionPreview, SessionInfo } from '../core/models';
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
  canOpen: true,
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
        adminImageUrl: (sessionId: string, imageId: string) => `/img/${sessionId}/${imageId}`,
        exportSessionUrl: (sessionId: string) => `/export/${sessionId}`,
        importSession,
        joinSession,
      }),
      ...provideBoardStore({ me, enter, goHome }),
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

/** The owner of The Lost Mine, as shown in its row: double-click it (or press F2) to change it. */
const ownerOf = (root: HTMLElement) =>
  root.querySelector('[aria-label^="Owner of The Lost Mine:"]') as HTMLElement;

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

  it('shows the owners, and lets a signed-in admin give a campaign to another', async () => {
    const { root, fixture, setCampaignOwner } = await render(
      [{ ...campaign, ownerEmail: 'olle@example.com' }],
      { loginRequired: true, canHost: true, email: 'olle@example.com', role: 'SUPERADMIN' },
    );
    expect(root.querySelector('thead')?.textContent).toContain('Owner');
    expect(root.querySelector('tbody')?.textContent).toContain('olle@example.com');
    expect(
      [...root.querySelectorAll('button')].some((b) => b.textContent?.trim() === 'Users'),
    ).toBe(true);

    const owner = ownerOf(root);
    expect(owner.title).toBe('Double-click to change');
    expect(root.querySelector('tbody')?.textContent).not.toContain('Change');
    owner.dispatchEvent(new MouseEvent('dblclick'));
    fixture.detectChanges();
    const input = root.querySelector(
      'input[aria-label="New owner of The Lost Mine"]',
    ) as HTMLInputElement;
    input.value = ' Alice@Example.com ';
    (input.closest('form') as HTMLFormElement).requestSubmit();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(setCampaignOwner).toHaveBeenCalledWith('session-2', 'alice@example.com');
    expect(root.querySelector('tbody')?.textContent).toContain('alice@example.com');
  });

  it('sends a letter outside A to Z in the new owner as it was typed, as the server keeps it', async () => {
    const { root, fixture, setCampaignOwner } = await render([campaign], {
      loginRequired: true,
      canHost: true,
      email: 'olle@example.com',
      role: 'SUPERADMIN',
    });
    ownerOf(root).dispatchEvent(new MouseEvent('dblclick'));
    fixture.detectChanges();
    const input = root.querySelector(
      'input[aria-label="New owner of The Lost Mine"]',
    ) as HTMLInputElement;
    input.value = '\u00c5sa@Example.com';
    (input.closest('form') as HTMLFormElement).requestSubmit();
    await fixture.whenStable();

    expect(setCampaignOwner).toHaveBeenCalledWith('session-2', '\u00c5sa@example.com');
  });

  it('puts the cursor in the email when changing the owner, and Escape leaves it as it was', async () => {
    const { root, fixture, setCampaignOwner } = await render(
      [{ ...campaign, ownerEmail: 'olle@example.com' }],
      { loginRequired: true, canHost: true, email: 'olle@example.com', role: 'SUPERADMIN' },
    );
    document.body.appendChild(root);
    try {
      ownerOf(root).dispatchEvent(new MouseEvent('dblclick'));
      fixture.detectChanges();
      await fixture.whenStable();
      const input = root.querySelector(
        'input[aria-label="New owner of The Lost Mine"]',
      ) as HTMLInputElement;
      expect(document.activeElement).toBe(input);

      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      fixture.detectChanges();
      await fixture.whenStable();

      expect(root.querySelector('input[aria-label="New owner of The Lost Mine"]')).toBeNull();
      expect(setCampaignOwner).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(ownerOf(root));
    } finally {
      root.remove();
    }
  });

  it('says under the email why the owner was not changed, and puts the focus back on the owner once it is', async () => {
    const { root, fixture, setCampaignOwner } = await render(
      [{ ...campaign, ownerEmail: 'olle@example.com' }],
      { loginRequired: true, canHost: true, email: 'olle@example.com', role: 'SUPERADMIN' },
    );
    setCampaignOwner.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 404 })));
    document.body.appendChild(root);
    try {
      ownerOf(root).dispatchEvent(new KeyboardEvent('keydown', { key: 'F2' }));
      fixture.detectChanges();
      await fixture.whenStable();
      const input = () =>
        root.querySelector<HTMLInputElement>('input[aria-label="New owner of The Lost Mine"]');
      input()!.value = 'nobody@example.com';
      input()!.form!.requestSubmit();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(input()!.closest('td')?.querySelector('[role="alert"]')?.textContent).toBe(
        'nobody@example.com is not an approved user.',
      );
      expect(root.querySelector('main > .problem')).toBeNull();

      input()!.value = 'alice@example.com';
      input()!.form!.requestSubmit();
      await fixture.whenStable();
      fixture.detectChanges();
      await fixture.whenStable();

      expect(input()).toBeNull();
      expect(root.querySelector('[role="alert"]')).toBeNull();
      expect(ownerOf(root).textContent).toBe('alice@example.com');
      expect(document.activeElement).toBe(ownerOf(root));
    } finally {
      root.remove();
    }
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

  it('opens the owner for changing with F2 too, for the keyboard', async () => {
    const { root, fixture } = await render([{ ...campaign, ownerEmail: 'olle@example.com' }], {
      loginRequired: true,
      canHost: true,
      email: 'olle@example.com',
      role: 'SUPERADMIN',
    });
    ownerOf(root).dispatchEvent(new KeyboardEvent('keydown', { key: 'F2' }));
    fixture.detectChanges();
    expect(root.querySelector('input[aria-label="New owner of The Lost Mine"]')).not.toBeNull();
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
    const { root } = await render([{ ...campaign, canOpen: false }]);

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
