import { HttpErrorResponse } from '@angular/common/http';
import { provideBoardStore } from '../../testing/board-store';
import { signal, WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { Observable, of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmService } from '../ui/confirm';
import { provideApi } from '../../testing/api';

import { BoardStore } from '../core/board.store';
import {
  AdminSession,
  AuthStatus,
  ImageImportResult,
  ImageInfo,
  SessionInfo,
} from '../core/models';
import { RejoinKeysService } from '../core/rejoin-keys.service';
import { chooseFile } from '../../testing/dom-helpers';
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

const images: ImageInfo[] = [
  {
    id: 'img-1',
    name: 'Goblin',
    type: 'TOKEN',
    contentType: 'image/png',
    createdAt: '',
    folder: '',
  },
  {
    id: 'img-2',
    name: 'Cave',
    type: 'BACKGROUND',
    contentType: 'image/png',
    createdAt: '',
    folder: '',
  },
];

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
  authStatus: AuthStatus | Error = { loginRequired: false, canHost: true, email: null },
) {
  const importSession = vi.fn(() => of(importedInfo));
  const joinSession = vi.fn(() => of(importedInfo));
  const enter = vi.fn();
  const remember = vi.fn();
  const forgetSession = vi.fn();
  const deleteAdminSession = vi.fn(() => of(void 0));
  const setCampaignOwner = vi.fn((): Observable<void> => of(void 0));
  const adminSessionImages = vi.fn((_sessionId: string) => of(images));
  const adminSessions = vi.fn(() => of(campaigns));
  const adminEnter = vi.fn((sessionId: string) => of({ ...importedInfo, sessionId }));
  const renameImage = vi.fn((_sessionId: string, imageId: string, name: string) =>
    of({ ...images.find((i) => i.id === imageId)!, name }),
  );
  const importImages = vi.fn(() =>
    of({
      images: [
        { ...images[0], id: 'img-3', name: 'Orc' },
        { ...images[0], id: 'img-4', name: 'Troll' },
      ],
      skipped: 0,
      existing: 0,
    }),
  );
  const deleteImage = vi.fn(() => of(undefined));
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
        setCampaignOwner,
        adminSessionImages,
        renameImage,
        importImages,
        deleteImage,
        adminImageUrl: (sessionId: string, imageId: string) => `/img/${sessionId}/${imageId}`,
        exportSessionUrl: (sessionId: string) => `/export/${sessionId}`,
        importSession,
        joinSession,
      }),
      ...provideBoardStore({ me, enter, leave: vi.fn(async () => undefined) }),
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
    setCampaignOwner,
    adminSessionImages,
    adminSessions,
    adminEnter,
    renameImage,
    importImages,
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

  it('shows every campaign and import to an admin, and to every GM without the sign-in gate', async () => {
    const open = await render();
    expect(importButton(open.root)).toBeDefined();
    expect(open.root.textContent).toContain('All campaigns stored on this RemoteRPG server.');
    TestBed.resetTestingModule();

    const admin = await render([campaign], {
      loginRequired: true,
      canHost: true,
      email: 'a@b.c',
      role: 'ADMIN',
    });
    expect(importButton(admin.root)).toBeDefined();
    expect(admin.root.textContent).toContain('All campaigns stored on this RemoteRPG server.');
  });

  it("sends a GM who is no admin to the Campaign page for their campaign's files", async () => {
    const { root } = await render([currentCampaign], {
      loginRequired: true,
      canHost: true,
      email: 'a@b.c',
      role: 'USER',
    });

    expect(importButton(root)).toBeUndefined();
    expect(root.querySelector('a.export')).toBeNull();
    expect(root.textContent).toContain(
      'Your campaign: switch to it, manage its pictures or delete it. Its files, to download or import, are on the Campaign page.',
    );
  });

  it('lets an admin import and download every campaign', async () => {
    const { root } = await render([campaign], {
      loginRequired: true,
      canHost: true,
      email: 'a@b.c',
      role: 'ADMIN',
    });

    expect(importButton(root)).toBeDefined();
    expect(root.querySelector('a.export')).not.toBeNull();
  });

  it('offers everything while the server cannot say who the caller is: it refuses what they may not', async () => {
    const { root } = await render([campaign], new Error('offline'));

    expect(importButton(root)).toBeDefined();
    expect(root.querySelector('a.export')).not.toBeNull();
    expect(root.textContent).toContain('All campaigns stored on this RemoteRPG server.');
  });

  it('offers no import to a GM who is not an approved user', async () => {
    const { root } = await render([currentCampaign], {
      loginRequired: true,
      canHost: false,
      email: null,
    });

    expect(importButton(root)).toBeUndefined();
    expect(root.textContent).toContain('Your campaign: switch to it');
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

  it('shows no owners without the sign-in gate', async () => {
    const { root } = await render();

    expect(root.querySelector('thead')?.textContent).not.toContain('Owner');
  });

  it('shows a game master who is no admin no owner column: the campaign is theirs', async () => {
    const { root } = await render([{ ...campaign, ownerEmail: 'ulla@example.com' }], {
      loginRequired: true,
      canHost: true,
      email: 'ulla@example.com',
      role: 'USER',
    });

    expect(root.querySelector('thead')?.textContent).not.toContain('Owner');
    expect(root.querySelector('tbody')?.textContent).not.toContain('ulla@example.com');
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
      fixture.detectChanges();
      (
        [...root.querySelectorAll('button')].find(
          (button) => button.textContent?.trim() === 'Delete session',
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
    expect(forgetSession).toHaveBeenCalledWith('session-3');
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

  it('shows the images of the campaign opened last, when an earlier one answers later', async () => {
    const other: AdminSession = { ...campaign, id: 'session-3', name: 'The Sunken Keep' };
    const { fixture, root, adminSessionImages } = await render([campaign, other]);
    const slow = new Subject<ImageInfo[]>();
    adminSessionImages.mockImplementation((sessionId: string) =>
      sessionId === 'session-2' ? slow : of(images),
    );
    const manage = () =>
      [...root.querySelectorAll('button')].filter((b) => b.textContent?.includes('(manage)'));

    manage()[0].click();
    fixture.detectChanges();
    manage()[0].click(); // now the only one: The Sunken Keep's
    fixture.detectChanges();
    await fixture.whenStable();
    slow.next([{ ...images[0], id: 'from-first' }]);
    slow.complete();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(root.querySelectorAll('tr.images-row')).toHaveLength(1);
    expect(root.querySelectorAll('tr.images-row img.thumb')).toHaveLength(images.length);
    expect(root.querySelector('tr.images-row')?.textContent).not.toContain('Loading images...');
    expect(
      [...root.querySelectorAll('tr.images-row img.thumb')].map((i) => i.getAttribute('src')),
    ).toEqual(['/img/session-3/img-2', '/img/session-3/img-1']);
  });

  it('counts the token images imported into a campaign in its row', async () => {
    const { fixture, root } = await render();
    (
      [...root.querySelectorAll('button')].find((b) =>
        b.textContent?.includes('(manage)'),
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    chooseFile(root.querySelector('tr.images-row')!, 'monsters.zip');
    await fixture.whenStable();
    fixture.detectChanges();

    expect(
      root.querySelector('tbody tr button.link')?.textContent?.replace(/\s+/g, ' ').trim(),
    ).toBe('9 (hide)');
  });

  it('counts a picture deleted from a campaign in its row', async () => {
    const { fixture, root } = await render();
    (
      [...root.querySelectorAll('button')].find((b) =>
        b.textContent?.includes('(manage)'),
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    (root.querySelector('tr.images-row button.trash') as HTMLButtonElement).click();
    await fixture.whenStable();
    TestBed.inject(ConfirmService).answer(true);
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(
      root.querySelector('tbody tr button.link')?.textContent?.replace(/\s+/g, ' ').trim(),
    ).toBe('6 (hide)');
  });

  it('counts the token images imported into a campaign also when its images were hidden meanwhile', async () => {
    const { fixture, root, importImages } = await render();
    const slow = new Subject<ImageImportResult>();
    importImages.mockReturnValue(slow);
    const countButton = () => root.querySelector('tbody tr button.link') as HTMLButtonElement;
    countButton().click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    chooseFile(root.querySelector('tr.images-row')!, 'monsters.zip');
    fixture.detectChanges();
    countButton().click(); // hides the images, ending the component that imports
    fixture.detectChanges();
    expect(root.querySelector('tr.images-row')).toBeNull();
    slow.next({ images: [{ ...images[0], id: 'img-3', name: 'Orc' }], skipped: 0, existing: 0 });
    slow.complete();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(countButton().textContent?.replace(/\s+/g, ' ').trim()).toBe('8 (manage)');
  });

  it('marks the current campaign and warns that deleting it removes the GM from the game', async () => {
    const { fixture, root } = await render([currentCampaign, campaign]);
    const currentRow = [...root.querySelectorAll('tbody tr')].find((row) =>
      row.textContent?.includes('Current campaign'),
    ) as HTMLTableRowElement;

    expect(currentRow.classList.contains('current')).toBe(true);
    expect(currentRow.querySelector('.current-label')?.textContent?.trim()).toBe('Current');
    (
      currentRow.querySelector('button[aria-label="Delete Current campaign"]') as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    const dialog = root.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.textContent).toContain('This is your current campaign.');
    expect(dialog.textContent).toContain(
      'remove you from the game and return you to the home page',
    );
  });

  it('requires confirmation before deleting and removes the deleted row', async () => {
    const { fixture, root, deleteAdminSession } = await render();

    (root.querySelector('button[aria-label="Delete The Lost Mine"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(root.querySelector('[role="dialog"]')?.textContent).toContain('The Lost Mine');

    (
      [...root.querySelectorAll('button')].find(
        (button) => button.textContent?.trim() === 'Delete session',
      ) as HTMLButtonElement
    ).click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(deleteAdminSession).toHaveBeenCalledWith('session-2');
    expect(root.textContent).not.toContain('The Lost Mine');
  });

  it("gives the server's reason when a campaign cannot be deleted", async () => {
    const { fixture, root, deleteAdminSession } = await render();
    deleteAdminSession.mockReturnValueOnce(
      throwError(
        () => new HttpErrorResponse({ status: 409, error: { message: 'A backup is running.' } }),
      ),
    );

    (root.querySelector('button[aria-label="Delete The Lost Mine"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    (
      [...root.querySelectorAll('button')].find(
        (button) => button.textContent?.trim() === 'Delete session',
      ) as HTMLButtonElement
    ).click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(root.querySelector('.problem')?.textContent).toContain('A backup is running.');
    expect(root.textContent).toContain('The Lost Mine');
  });

  async function openImages(
    root: HTMLElement,
    fixture: { detectChanges: () => void; whenStable: () => Promise<unknown> },
  ) {
    (
      [...root.querySelectorAll('button')].find((button) =>
        button.textContent?.includes('(manage)'),
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  /** The input and its Save button for the image whose current value matches the given name. */
  function imageRow(root: HTMLElement, name: string) {
    const input = [...root.querySelectorAll('tr.images-row li input')].find(
      (el) => (el as HTMLInputElement).value === name,
    ) as HTMLInputElement;
    const save = input.parentElement?.querySelector('button') as HTMLButtonElement;
    return { input, save };
  }

  it('groups images by type in independently foldable sections with previews', async () => {
    const { fixture, root, adminSessionImages } = await render();
    await openImages(root, fixture);

    expect(adminSessionImages).toHaveBeenCalledWith('session-2');
    const groups = [...root.querySelectorAll('tr.images-row details.group')];
    expect(groups.map((g) => g.querySelector('summary')?.textContent?.trim())).toEqual([
      'Backgrounds (1)',
      'Tokens (1)',
      'Objects (0)',
      'Floors (0)',
      'Handouts (0)',
    ]);
    // Each group can be folded on its own.
    expect(groups.every((g) => (g as HTMLDetailsElement).open)).toBe(true);

    // Every row has a thumbnail whose src points at the admin image bytes.
    const thumbs = [...root.querySelectorAll('tr.images-row img.thumb')] as HTMLImageElement[];
    expect(thumbs).toHaveLength(2);
    expect(thumbs.some((img) => img.getAttribute('src') === '/img/session-2/img-2')).toBe(true);
  });

  it('shows a larger preview while a thumbnail is hovered', async () => {
    const { fixture, root } = await render();
    await openImages(root, fixture);

    const thumb = root.querySelector('tr.images-row img.thumb') as HTMLImageElement;
    thumb.dispatchEvent(new Event('mouseenter'));
    fixture.detectChanges();

    const overlay = root.querySelector('.preview-overlay') as HTMLElement;
    expect(overlay).not.toBeNull();
    expect(overlay.querySelector('img')?.getAttribute('src')).toBe(thumb.getAttribute('src'));

    thumb.dispatchEvent(new Event('mouseleave'));
    fixture.detectChanges();
    expect(root.querySelector('.preview-overlay')).toBeNull();
  });

  it('renames an image and keeps the new name', async () => {
    const { fixture, root, renameImage } = await render();
    await openImages(root, fixture);

    const { input, save } = imageRow(root, 'Goblin');
    expect(save.disabled).toBe(true); // nothing changed yet

    input.value = 'Hobgoblin';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(save.disabled).toBe(false);

    save.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(renameImage).toHaveBeenCalledWith('session-2', 'img-1', 'Hobgoblin');
    expect(imageRow(root, 'Hobgoblin').input.value).toBe('Hobgoblin');
    expect(imageRow(root, 'Hobgoblin').save.disabled).toBe(true); // matches the saved name
  });

  it('names each image field after its image', async () => {
    const { fixture, root } = await render();
    await openImages(root, fixture);
    expect(imageRow(root, 'Goblin').input.getAttribute('aria-label')).toBe('Name of Goblin');
  });

  it('says beside the image that a rename failed, keeping the list and the typed name', async () => {
    const { fixture, root, renameImage } = await render();
    renameImage.mockReturnValueOnce(throwError(() => new Error('offline')));
    await openImages(root, fixture);

    const { input, save } = imageRow(root, 'Goblin');
    input.value = 'Hobgoblin';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    save.click();
    await fixture.whenStable();
    fixture.detectChanges();

    const row = imageRow(root, 'Hobgoblin').input.closest('li')!;
    expect(row.querySelector('[role=alert]')?.textContent?.trim()).toBe(
      'Could not rename the image.',
    );
    expect(root.querySelectorAll('tr.images-row img.thumb')).toHaveLength(2);
    expect(imageRow(root, 'Cave').input.closest('li')!.querySelector('[role=alert]')).toBeNull();

    // Trying again clears it once the rename goes through.
    imageRow(root, 'Hobgoblin').save.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(root.querySelector('tr.images-row [role=alert]')).toBeNull();
    expect(renameImage).toHaveBeenCalledTimes(2);
  });
});
