import { Component, inject, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Observable, of, Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boardSession, campaignSnapshot } from '../../testing/board-session';
import { BoardStore } from '../core/board.store';
import { CampaignImages } from '../core/commands/campaign-images';
import { DiscordChannel } from '../core/discord-channel.service';
import { HandoutReads } from '../core/handout-reads';
import { BoardSnapshot, Handout, UpdateHandoutCommand } from '../core/models';
import { PictureSizes } from '../core/picture-sizes';
import { BoardHandouts } from './board-handouts';

/** The handout windows over the real store, as the board page has them. */
@Component({
  imports: [BoardHandouts],
  template: `<app-board-handouts
    [handouts]="store.board()?.handouts ?? []"
    [isGm]="store.seesAsGm()"
  />`,
})
class Page {
  protected readonly store = inject(BoardStore);
}

const campaign = (gmText: string | null): BoardSnapshot =>
  ({
    ...campaignSnapshot(),
    handouts: [
      {
        ...{ id: 'h1', title: 'Letter', playerText: 'Dear Sir', gmText, imageId: null },
        ...{ revealed: true, toAll: false, players: [], shownAt: null },
      } as unknown as Handout,
    ],
  }) as BoardSnapshot;

describe('The editors as the Player view is left', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('show once the board of the GM is here, with the text only for the GM, which a click keeps', async () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: DiscordChannel, useValue: { settings: signal(null) } },
        { provide: CampaignImages, useValue: { listHandoutImages: () => Promise.resolve([]) } },
        { provide: HandoutReads, useValue: { read: vi.fn() } },
        { provide: PictureSizes, useValue: { sizeOf: () => Promise.resolve(null) } },
      ],
    });
    let load: Observable<BoardSnapshot> = of(campaign('Forged'));
    const { store, sent } = await boardSession({ api: { board: () => load } });
    load = of(campaign(null)); // as the players get it
    store.setViewAsPlayers(true);
    await vi.advanceTimersByTimeAsync(0);
    const fixture = TestBed.createComponent(Page);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const loading = new Subject<BoardSnapshot>();
    load = loading;
    store.setViewAsPlayers(false);
    fixture.detectChanges();
    const windows = fixture.debugElement.children[0].componentInstance as BoardHandouts;
    windows.open('h1');
    fixture.detectChanges();
    expect(host.querySelector('app-handout-window')).toBeNull();

    loading.next(campaign('Forged'));
    loading.complete();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    sent.length = 0;
    const [, toAll] = host.querySelectorAll<HTMLInputElement>('.audience input');
    toAll.click();
    const updates = sent.filter((c) => c.destination === 'handout/update');
    expect(updates.map((c) => c.body as UpdateHandoutCommand)).toEqual([
      expect.objectContaining({ toAll: true, gmText: 'Forged' }),
    ]);
  });
});
