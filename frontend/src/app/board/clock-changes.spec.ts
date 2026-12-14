import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { ClockCommands } from '../core/commands/clock-commands';
import { Clock, ClockFilled } from '../core/models';
import { NoticeService } from '../ui/notices';
import { ClockChanges } from './clock-changes';

const guards: Clock = {
  id: 'g',
  name: 'Guards alerted',
  segments: 6,
  filled: 2,
  kind: 'DANGER',
  shown: true,
  pinned: true,
  playersFill: false,
};

function setup(answer: (change: object) => ClockFilled) {
  const fill = vi.fn(async (_id: string, change: object) => answer(change));
  TestBed.configureTestingModule({ providers: [{ provide: ClockCommands, useValue: { fill } }] });
  return { changes: TestBed.inject(ClockChanges), fill, notices: TestBed.inject(NoticeService) };
}

describe('ClockChanges', () => {
  it('fills a clock and tells it with Undo, which puts back what was filled and strikes its line through', async () => {
    const { changes, fill, notices } = setup((change) =>
      'undo' in change
        ? { clock: guards, line: null, from: null }
        : { clock: { ...guards, filled: 3 }, line: 'l1', from: 2 },
    );

    await changes.add(guards, 1);

    expect(fill).toHaveBeenCalledWith('g', { add: 1 });
    const [notice] = notices.notices();
    expect(notice.text).toBe('Guards alerted 2/6 → 3/6');
    notices.act(notice.id);
    await Promise.resolve();
    expect(fill).toHaveBeenLastCalledWith('g', { value: 2, undo: 'l1' });
  });

  it('takes several quick changes back together, in one notice', async () => {
    let filled = 2;
    const { changes, notices } = setup((change) => {
      filled =
        'add' in change ? filled + (change.add as number) : (change as { value: number }).value;
      return { clock: { ...guards, filled }, line: null, from: null };
    });

    await changes.add(guards, 1);
    await changes.add({ ...guards, filled: 3 }, 1);

    expect(notices.notices().map((n) => n.text)).toEqual(['Guards alerted 2/6 → 4/6']);
  });

  it('tells nothing when nothing changed', async () => {
    const { changes, notices } = setup(() => ({ clock: guards, line: null, from: null }));

    await changes.set(guards, 2);

    expect(notices.notices()).toEqual([]);
  });

  it('tells a refusal', async () => {
    const { changes, notices } = setup(() => {
      throw new HttpErrorResponse({
        status: 403,
        error: { message: 'Only the GM fills this clock' },
      });
    });

    await changes.add(guards, 1);

    expect(notices.notices()[0].text).toContain('Only the GM fills this clock');
  });
});
