import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardStore } from '../core/board.store';
import { SessionSettings } from '../core/models';
import { unsavedChangesGuard } from '../ui/unsaved-drafts';
import { CampaignPage } from './campaign-page';

const rules: SessionSettings = {
  playersMoveAnyPc: false,
  playersAddTokens: true,
  playersDraw: true,
  doorThickness: 16,
};

describe('CampaignPage', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  function create() {
    const navigate = vi.fn(async () => true);
    TestBed.configureTestingModule({
      providers: [
        {
          provide: BoardStore,
          useValue: {
            isGm: signal(true),
            board: signal({ settings: rules, sessionName: 'Dragons' }),
            me: signal(null),
          },
        },
        { provide: Router, useValue: { navigate } },
      ],
    });
    const fixture = TestBed.createComponent(CampaignPage);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const folds = () => [...root.querySelectorAll<HTMLDetailsElement>('details.fold')];
    return { fixture, root, folds, navigate };
  }

  const headings = (root: HTMLElement) =>
    [...root.querySelectorAll('summary h2')].map((h) => h.textContent?.trim());

  it("keeps the campaign's files together: the rules file and the whole campaign", () => {
    const { root } = create();
    const rows = [...root.querySelectorAll('.files .file-row')];
    expect(rows.map((r) => r.querySelector('h3')?.textContent?.trim())).toEqual([
      'Rules',
      'Whole campaign',
    ]);
    const labels = (row: Element) =>
      [...row.querySelectorAll('button, a')].map((b) => b.textContent?.trim());
    expect(labels(rows[0])).toEqual(['Download rules', 'Upload rules']);
    expect(rows[1].querySelector('app-campaign-archive')).not.toBeNull();
  });

  it('has the name and the rules every sheet follows, apart from the personal settings', () => {
    const { root, folds } = create();
    expect(root.querySelector('h1')?.textContent?.trim()).toBe('Campaign');
    expect(
      (root.querySelector('input[aria-label="Campaign name"]') as HTMLInputElement).value,
    ).toBe('Dragons');
    expect(headings(root)).toEqual([
      'PC/NPC states',
      'Hit points',
      'Stats',
      'Derived values',
      'Skills',
      'Gear',
    ]);
    expect(root.querySelector('app-campaign-settings-file')).not.toBeNull();
    expect(root.querySelector('app-campaign-states-editor')).not.toBeNull();
    expect(root.querySelector('app-hit-locations-editor')).not.toBeNull();
    expect(root.querySelector('app-campaign-gear-editor')).not.toBeNull();
    expect(folds()[3].querySelector('app-campaign-derived-values-editor')).not.toBeNull();
    expect(folds().map((d) => d.open)).toEqual([false, false, false, false, false, false]);
    (folds()[3].querySelector('summary') as HTMLElement).click();
    expect(folds().map((d) => d.open)).toEqual([false, false, false, true, false, false]);
  });

  it('opens again with the sections it was left with, in this browser tab', () => {
    const first = create();
    for (const i of [2, 3, 5]) {
      first.folds()[i].open = true;
      first.folds()[i].dispatchEvent(new Event('toggle'));
    }
    first.fixture.detectChanges();
    TestBed.resetTestingModule();

    expect(
      create()
        .folds()
        .map((d) => d.open),
    ).toEqual([false, false, true, true, false, true]);
    expect(localStorage.getItem('rrpg.campaignView')).toBeNull();
  });

  it('goes back to the board', () => {
    const { root, navigate } = create();
    (root.querySelector('[aria-label="Back to board"]') as HTMLButtonElement).click();
    expect(navigate).toHaveBeenCalledWith(['/board']);
  });

  describe('unsaved changes', () => {
    function withUnsavedName() {
      const made = create();
      const name = made.root.querySelector('input[aria-label="Campaign name"]') as HTMLInputElement;
      name.value = 'Dragons and more';
      name.dispatchEvent(new Event('input'));
      made.fixture.detectChanges();
      return made;
    }
    const guard = (page: CampaignPage) =>
      TestBed.runInInjectionContext(() =>
        unsavedChangesGuard(page, null as never, null as never, null as never),
      );

    it('lets the GM leave freely while everything is saved', () => {
      const confirm = vi.spyOn(window, 'confirm');
      const { fixture } = create();
      expect(fixture.componentInstance.hasUnsavedChanges()).toBe(false);
      expect(guard(fixture.componentInstance)).toBe(true);
      expect(confirm).not.toHaveBeenCalled();
      confirm.mockRestore();
    });

    it('asks before leaving with a section unsaved', () => {
      const { fixture } = withUnsavedName();
      expect(fixture.componentInstance.hasUnsavedChanges()).toBe(true);
      const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false);
      expect(guard(fixture.componentInstance)).toBe(false);
      confirm.mockReturnValueOnce(true);
      expect(guard(fixture.componentInstance)).toBe(true);
      expect(confirm).toHaveBeenCalledWith('Leave without saving the changes?');
      confirm.mockRestore();
    });
  });
});
