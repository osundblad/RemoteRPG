import { TestBed } from '@angular/core/testing';
import { provideRouter, withHashLocation } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { AccountDeletionPreview } from '../core/models';
import { DeleteAccountDialog } from './delete-account-dialog';

const EVERYTHING: AccountDeletionPreview = {
  displayName: 'Olle',
  ownedCampaigns: ['Keep on the Borderlands', 'Ravenloft'],
  sharedCampaigns: [],
  trashedCampaigns: ['Old one'],
  otherCampaigns: ['Tomb'],
  tableProjects: ['Names'],
};

function render(
  preview: AccountDeletionPreview | null,
  inputs: { own?: boolean; busy?: boolean; error?: string | null } = {},
) {
  TestBed.configureTestingModule({ providers: [provideRouter([], withHashLocation())] });
  const fixture = TestBed.createComponent(DeleteAccountDialog);
  fixture.componentRef.setInput('preview', preview);
  for (const [name, value] of Object.entries(inputs)) {
    fixture.componentRef.setInput(name, value);
  }
  const confirmed = vi.fn();
  const canceled = vi.fn();
  fixture.componentInstance.confirmed.subscribe(confirmed);
  fixture.componentInstance.canceled.subscribe(canceled);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const deleteButton = () =>
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Delete account');
  const type = (text: string) => {
    const field = el.querySelector<HTMLInputElement>('input[name="confirmName"]')!;
    field.value = text;
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  return { el, deleteButton, type, confirmed, canceled };
}

describe('DeleteAccountDialog', () => {
  it('says what goes with the account: the campaigns owned, the places in others, the projects', () => {
    const { el } = render(EVERYTHING);

    expect(el.querySelector('h2')?.textContent).toContain('Delete your account?');
    expect(el.querySelector('.owned')?.textContent).toContain('Keep on the Borderlands, Ravenloft');
    expect(el.querySelector('.shared')).toBeNull();
    expect(el.querySelector('.trashed')?.textContent).toContain('Old one');
    expect(el.querySelector('.others')?.textContent).toContain('Your place in Tomb');
    expect(el.querySelector('.projects')?.textContent).toContain('Names');
    expect(el.querySelector('a[href="#/terms"]')).not.toBeNull();
  });

  it('leaves out what the account has none of', () => {
    const { el } = render({
      displayName: 'Olle',
      ownedCampaigns: [],
      sharedCampaigns: [],
      trashedCampaigns: [],
      otherCampaigns: [],
      tableProjects: [],
    });

    expect(el.querySelector('.owned, .trashed, .others, .projects')).toBeNull();
    expect(el.querySelectorAll('li')).toHaveLength(1);
  });

  it("speaks of another user's account as theirs", () => {
    const { el } = render(EVERYTHING, { own: false });

    expect(el.querySelector('h2')?.textContent).toContain("Delete Olle's account?");
    expect(el.querySelector('.others')?.textContent).toContain('Their place in Tomb');
  });

  it('deletes only once the display name is typed as it is shown', () => {
    const { deleteButton, type, confirmed } = render(EVERYTHING);
    expect(deleteButton()?.disabled).toBe(true);

    type('olle');
    expect(deleteButton()?.disabled).toBe(true);
    type(' Olle ');
    expect(deleteButton()?.disabled).toBe(false);
    deleteButton()!.click();

    expect(confirmed).toHaveBeenCalledExactlyOnceWith(null);
  });

  it('waits while a deletion is under way, and says why one failed', () => {
    const { el, deleteButton, type } = render(EVERYTHING, {
      busy: true,
      error: 'Could not delete the account.',
    });
    type('Olle');

    expect(deleteButton()?.disabled).toBe(true);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Could not delete');
  });

  it('says it is looking while the preview loads, and offers only Close when that failed', () => {
    expect(render(null).el.querySelector('[role="status"]')?.textContent).toContain('Finding');
    TestBed.resetTestingModule();

    const { el, deleteButton, canceled } = render(null, { error: 'Could not ask the server.' });
    expect(deleteButton()).toBeUndefined();
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Close')!.click();
    expect(canceled).toHaveBeenCalledOnce();
  });

  describe('with campaigns others are in', () => {
    const SHARED: AccountDeletionPreview = {
      ...EVERYTHING,
      sharedCampaigns: [
        { name: 'The River', players: 4, gameMasters: ['Anna'], offeredTo: 'Anna' },
        { name: 'Old test', players: 1, gameMasters: [], offeredTo: null },
      ],
    };
    const choice = (el: HTMLElement, value: string) =>
      el.querySelector<HTMLInputElement>(`input[type="radio"][value="${value}"]`)!;

    it('says who is in them, and what an unanswered offer is', () => {
      const { el } = render(SHARED);
      const items = [...el.querySelectorAll('.shared li')].map((li) => li.textContent?.trim());

      expect(items).toEqual([
        'The River: 4 players, Game Master Anna. Anna has not answered your offer of it yet',
        'Old test: 1 player, no other Game Master',
      ]);
      expect(el.querySelector('.shared')?.textContent).toContain('nobody can run Old test');
    });

    it.each(['LEAVE', 'DELETE'] as const)(
      'chooses nothing beforehand, and waits for the answer: %s',
      (value) => {
        const { el, deleteButton, type, confirmed } = render(SHARED);
        type('Olle');

        expect(el.querySelector('input[type="radio"]:checked')).toBeNull();
        expect(deleteButton()?.disabled).toBe(true);
        const why = deleteButton()!.getAttribute('aria-describedby')!;
        expect(el.querySelector(`#${why}`)?.textContent).toContain('Choose first');

        choice(el, value).click();
        type('Olle');
        expect(el.querySelector('.unanswered')).toBeNull();
        expect(deleteButton()?.disabled).toBe(false);
        deleteButton()!.click();

        expect(confirmed).toHaveBeenCalledExactlyOnceWith(value);
      },
    );

    it('tells an admin where those left are found', () => {
      const { el } = render(SHARED, { own: false });

      expect(el.querySelector('.shared')?.textContent).toContain(
        'listed first under All campaigns',
      );
      expect(el.querySelector('.shared')?.textContent).not.toContain('your maps');
      expect(el.querySelector('.shared li')?.textContent).toContain('answered the offer');
    });
  });
});
