import { HttpErrorResponse } from '@angular/common/http';
import {
  createEnvironmentInjector,
  EnvironmentInjector,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../../testing/board-store';
import { DAY, HOUR, MINUTE, NO_TIME } from '../../core/game-time';
import { GameTime, LightOut } from '../../core/models';
import { NoticeService } from '../../ui/notices';
import { TimeNotices } from './time-notices';

const kept = (now: number | null): GameTime => ({ ...NO_TIME, kept: true, now });
const out = (tokenId: string, label: string, owner: string | null): LightOut => ({
  tokenId,
  mapId: 'm1',
  label,
  ownerParticipantId: owner,
});

describe('TimeNotices', () => {
  function setup(isGm = false, refuse = false) {
    const lightsOut = new Subject<LightOut[]>();
    const campaign = signal<{ settings: { time?: GameTime } } | null>(null);
    const relight = vi.fn(async (tokenId: string) => {
      if (refuse) {
        throw new HttpErrorResponse({ status: 403, error: { message: `Not ${tokenId}` } });
      }
    });
    const store = {
      me: signal({ participantId: 'p-bo' }),
      isGm: signal(isGm),
      campaign,
      lightsOut,
      relight,
    };
    TestBed.configureTestingModule({ providers: provideBoardStore(store) });
    const injector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    runInInjectionContext(injector, () => new TimeNotices());
    const notices = TestBed.inject(NoticeService);
    const told = () => notices.notices().map((n) => `${n.kind}: ${n.text}`);
    /** Sets the time the campaign has now, and lets the effect see it. */
    const at = (time: GameTime | undefined) => {
      campaign.set({ settings: { time } });
      TestBed.tick();
    };
    return { lightsOut, relight, notices, told, at, injector };
  }

  describe('a jump of the time', () => {
    it('is told to a player when it is an hour or more', () => {
      const { at, told } = setup();
      at(kept(DAY - 2 * HOUR));
      at(kept(DAY + 6 * HOUR));
      expect(told()).toEqual(['info: 8 hours pass. It is now Day 2 · 06:00.']);
      at(kept(DAY + 7 * HOUR));
      expect(told()).toEqual([
        'info: 8 hours pass. It is now Day 2 · 06:00.',
        'info: 1 hour passes. It is now Day 2 · 07:00.',
      ]);
    });

    it('is not told for less than an hour, nor backwards', () => {
      const { at, told } = setup();
      at(kept(HOUR));
      at(kept(HOUR + 59 * MINUTE));
      at(kept(0));
      expect(told()).toEqual([]);
    });

    it('is not told for the first time seen, nor while the time is not kept or hidden', () => {
      const { at, told } = setup();
      at(kept(8 * HOUR));
      expect(told()).toEqual([]);
      at(undefined);
      at(kept(DAY));
      expect(told()).toEqual([]);
      at(kept(null));
      at(kept(2 * DAY));
      expect(told()).toEqual([]);
      at({ ...kept(5 * DAY), kept: false });
      at(kept(3 * DAY));
      expect(told()).toEqual([]);
    });

    it('is not told to the GM, who has a notice of their own', () => {
      const { at, told } = setup(true);
      at(kept(0));
      at(kept(DAY));
      expect(told()).toEqual([]);
    });
  });

  describe('lights that burnt out', () => {
    it('are all told to the GM, each name once, with Light a new one for each', async () => {
      const { lightsOut, notices, told, relight } = setup(true);
      lightsOut.next([
        out('t1', 'Vasana', 'p-al'),
        out('t2', 'Brom', null),
        out('t3', 'Vasana', 'p-al'),
      ]);
      expect(told()).toEqual(['info: Lights went out: Vasana, Brom']);
      const [notice] = notices.notices();
      expect(notice.action?.label).toBe('Light a new one');

      notices.act(notice.id);
      await vi.waitFor(() => expect(relight).toHaveBeenCalledTimes(3));
      expect(relight.mock.calls.map(([id]) => id)).toEqual(['t1', 't2', 't3']);
    });

    it('are told to a player only of their own PCs', async () => {
      const { lightsOut, notices, told, relight } = setup();
      lightsOut.next([out('t1', 'Vasana', 'p-al'), out('t2', 'Hero', 'p-bo')]);
      expect(told()).toEqual(['info: Lights went out: Hero']);

      notices.act(notices.notices()[0].id);
      await vi.waitFor(() => expect(relight).toHaveBeenCalledWith('t2'));
      expect(relight).toHaveBeenCalledTimes(1);
    });

    it('are not told to a player when none of them are theirs', () => {
      const { lightsOut, told } = setup();
      lightsOut.next([out('t1', 'Vasana', 'p-al'), out('t2', 'Orc', null)]);
      lightsOut.next([]);
      expect(told()).toEqual([]);
    });

    it('tell when a new one could not be lit', async () => {
      const { lightsOut, notices, told } = setup(true, true);
      lightsOut.next([out('t1', 'Vasana', 'p-al')]);
      notices.act(notices.notices()[0].id);
      await vi.waitFor(() => expect(told()).toEqual(['error: Not t1']));
    });

    it('are no longer told once the board is gone', () => {
      const { lightsOut, told, injector } = setup(true);
      injector.destroy();
      lightsOut.next([out('t1', 'Vasana', 'p-al')]);
      expect(told()).toEqual([]);
    });
  });
});
