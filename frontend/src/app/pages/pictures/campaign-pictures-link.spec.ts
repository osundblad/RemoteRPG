import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Observable, of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { provideApi } from '../../../testing/api';
import { provideBoardStore } from '../../../testing/board-store';
import { PicturesSummary } from '../../core/models';
import { CampaignPicturesLink } from './campaign-pictures-link';

async function render(summary: () => Observable<PicturesSummary>, sessionId: string | null = 'c1') {
  const picturesSummary = vi.fn(summary);
  const board = signal({ settings: { campaignImageId: null as string | null } });
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      ...provideApi({ picturesSummary }),
      ...provideBoardStore({
        me: signal(sessionId ? { sessionId, participantId: 'gm' } : null),
        board,
      }),
    ],
  });
  const fixture = TestBed.createComponent(CampaignPicturesLink);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const hint = () => root.querySelector('p')?.textContent?.replace(/\s+/g, ' ').trim();
  return { fixture, root, hint, picturesSummary, board };
}

describe('CampaignPicturesLink', () => {
  it('says how many pictures the campaign has, how many are unused and their bytes, and leads to its page', async () => {
    const { root, hint, picturesSummary } = await render(() =>
      of({ count: 37, unused: 12, bytes: 84 * 1024 * 1024 }),
    );

    expect(picturesSummary).toHaveBeenCalledWith('c1');
    expect(hint()).toBe(
      'What the maps, tokens, objects, floors and handouts show: 37 pictures, 12 unused, 84 MB. See where each is used, and delete those nothing shows.',
    );
    const link = root.querySelector('a.button') as HTMLAnchorElement;
    expect(link.textContent?.trim()).toBe('Manage pictures');
    expect(link.getAttribute('href')).toBe('/admin/pictures/c1?from=campaign');
  });

  it('leads there without the numbers while they load, or when they cannot be had', async () => {
    const loading = await render(() => new Subject<PicturesSummary>());
    expect(loading.hint()).toBe(
      'What the maps, tokens, objects, floors and handouts show. See where each is used, and delete those nothing shows.',
    );
    TestBed.resetTestingModule();

    const failed = await render(() => throwError(() => new Error('offline')));
    expect(failed.hint()).toContain('handouts show. See where');
    expect(failed.root.querySelector('a.button')).not.toBeNull();
  });

  it('counts again when the campaign gets another picture, uploaded on the same page', async () => {
    let count = 5;
    const { fixture, hint, board, picturesSummary } = await render(() =>
      of({ count, unused: 5, bytes: 1024 }),
    );
    expect(hint()).toContain(': 5 pictures, 5 unused');

    count = 6;
    board.set({ settings: { campaignImageId: 'crest' } });
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(picturesSummary).toHaveBeenCalledTimes(2);
    expect(hint()).toContain(': 6 pictures, 5 unused');
  });

  it('says one picture as one', async () => {
    const { hint } = await render(() => of({ count: 1, unused: 0, bytes: 2048 }));

    expect(hint()).toContain(': 1 picture, 0 unused, 2 KB.');
  });

  it('offers no link outside a campaign', async () => {
    const { root, picturesSummary } = await render(
      () => of({ count: 1, unused: 0, bytes: 1 }),
      null,
    );

    expect(root.querySelector('a.button')).toBeNull();
    expect(picturesSummary).not.toHaveBeenCalled();
  });
});
