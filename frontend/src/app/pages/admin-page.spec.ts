import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { ApiService } from '../core/api.service';
import { BoardStore } from '../core/board.store';
import { AdminSession, SessionInfo } from '../core/models';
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
};

const currentCampaign: AdminSession = {
  ...campaign,
  id: 'session-1',
  name: 'Current campaign',
  joinCode: 'CURRENT1',
  gameMaster: 'Admin',
};

async function render(campaigns: AdminSession[] = [campaign]) {
  const deleteAdminSession = vi.fn(() => of(void 0));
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
      {
        provide: ApiService,
        useValue: { adminSessions: () => of(campaigns), deleteAdminSession },
      },
      { provide: BoardStore, useValue: { me, leave: vi.fn(async () => undefined) } },
      { provide: Router, useValue: { navigate } },
    ],
  });
  const fixture = TestBed.createComponent(AdminPage);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return { fixture, root: fixture.nativeElement as HTMLElement, deleteAdminSession };
}

describe('AdminPage', () => {
  it('lists session details', async () => {
    const { root } = await render();

    expect(root.textContent).toContain('The Lost Mine');
    expect(root.textContent).toContain('Morgan');
    expect(root.textContent).toContain('ABCD2345');
    expect(root.textContent).toContain('session-2');
    expect(root.querySelector('tbody')?.textContent).toContain('4');
    expect(root.querySelector('tbody')?.textContent).toContain('3');
    expect(root.querySelector('tbody')?.textContent).toContain('7');
  });

  it('marks the current campaign and warns that deleting it removes the GM from the game', async () => {
    const { fixture, root } = await render([currentCampaign, campaign]);
    const currentRow = [...root.querySelectorAll('tbody tr')].find((row) =>
      row.textContent?.includes('Current campaign'),
    ) as HTMLTableRowElement;

    expect(currentRow.classList.contains('current')).toBe(true);
    expect(currentRow.querySelector('.current-label')?.textContent?.trim()).toBe('Current');
    (currentRow.querySelector('button') as HTMLButtonElement).click();
    fixture.detectChanges();

    const dialog = root.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.textContent).toContain('This is your current campaign.');
    expect(dialog.textContent).toContain('remove you from the game and return you to the home page');
  });

  it('requires confirmation before deleting and removes the deleted row', async () => {
    const { fixture, root, deleteAdminSession } = await render();

    ([...root.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Delete') as HTMLButtonElement)
      .click();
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
});
