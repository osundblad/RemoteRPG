import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TimeCommands, TimeMoved } from '../../core/commands/time-commands';
import { HOUR, MINUTE } from '../../core/game-time';
import { NoticeService } from '../../ui/notices';
import { movedText, TimeChanges } from './time-changes';

describe('movedText', () => {
  it('tells the new time and by how much it moved, on or back', () => {
    expect(movedText(14 * HOUR + 20 * MINUTE, 15 * HOUR + 20 * MINUTE)).toBe(
      'Day 1 · 15:20 (+1 hour)',
    );
    expect(movedText(14 * HOUR + 20 * MINUTE, 14 * HOUR + 5 * MINUTE)).toBe(
      'Day 1 · 14:05 (-15 minutes)',
    );
  });
});

describe('TimeChanges', () => {
  let now: number;
  let moves: number;
  let commands: { moveTime: ReturnType<typeof vi.fn>; undoTimeMove: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    now = 10 * HOUR;
    moves = 0;
    commands = {
      moveTime: vi.fn(async (move: { seconds: number } | { to: number }): Promise<TimeMoved> => {
        const from = now;
        now = 'seconds' in move ? now + move.seconds : move.to;
        return { undoId: `u${++moves}`, from, to: now };
      }),
      undoTimeMove: vi.fn(async () => undefined),
    };
    TestBed.configureTestingModule({ providers: [{ provide: TimeCommands, useValue: commands }] });
  });

  const notices = () => TestBed.inject(NoticeService);

  it('moves the time and tells the GM the new time, with Undo', async () => {
    await TestBed.inject(TimeChanges).by(HOUR);

    expect(commands.moveTime).toHaveBeenCalledWith({ seconds: HOUR });
    const [notice] = notices().notices();
    expect(notice.text).toBe('Day 1 · 11:00 (+1 hour)');
    notice.action!.run();
    await Promise.resolve();
    expect(commands.undoTimeMove).toHaveBeenCalledWith('u1');
  });

  it('makes one run of moves while their notice shows, and Undo takes all of them back, the last first', async () => {
    const changes = TestBed.inject(TimeChanges);
    await changes.by(10 * MINUTE);
    await changes.by(10 * MINUTE);
    await changes.to(12 * HOUR);

    expect(
      notices()
        .notices()
        .map((n) => n.text),
    ).toEqual(['Day 1 · 12:00 (+2 hours)']);
    notices().notices()[0].action!.run();
    await vi.waitFor(() => expect(commands.undoTimeMove).toHaveBeenCalledTimes(3));
    expect(commands.undoTimeMove.mock.calls.map((c) => c[0])).toEqual(['u3', 'u2', 'u1']);

    // after Undo, the next move starts a run of its own
    await changes.by(MINUTE);
    expect(notices().notices().at(-1)?.text).toBe('Day 1 · 12:01 (+1 minute)');
  });

  it('starts a new run once the notice is gone', async () => {
    const changes = TestBed.inject(TimeChanges);
    await changes.by(HOUR);
    notices().dismiss(notices().notices()[0].id);

    await changes.by(HOUR);

    expect(
      notices()
        .notices()
        .map((n) => n.text),
    ).toEqual(['Day 1 · 12:00 (+1 hour)']);
  });

  it('tells a refusal, and a failed Undo', async () => {
    commands.moveTime.mockRejectedValueOnce(
      new HttpErrorResponse({
        status: 409,
        error: { message: 'The campaign does not keep in-game time' },
      }),
    );
    const changes = TestBed.inject(TimeChanges);
    await changes.by(HOUR);
    expect(
      notices()
        .notices()
        .map((n) => n.text),
    ).toEqual(['The campaign does not keep in-game time']);

    commands.undoTimeMove.mockRejectedValueOnce(new Error('gone'));
    await changes.by(HOUR);
    notices().notices().at(-1)!.action!.run();
    await vi.waitFor(() =>
      expect(notices().notices().at(-1)?.text).toBe('Could not take the move of the time back.'),
    );
  });
});
