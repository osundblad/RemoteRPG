import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { Clock } from '../core/models';
import { NoticeService } from '../ui/notices';
import { ClockChanges } from './clock-changes';
import { ClockStrip } from './clock-strip';

const clock = (id: string, more: Partial<Clock> = {}): Clock => ({
  id,
  name: id,
  segments: 4,
  filled: 0,
  kind: 'DANGER',
  shown: true,
  pinned: true,
  playersFill: false,
  ...more,
});

function render(clocks: Clock[], isGm = false) {
  const changes = { add: vi.fn() };
  TestBed.configureTestingModule({ providers: [{ provide: ClockChanges, useValue: changes }] });
  const fixture = TestBed.createComponent(ClockStrip);
  fixture.componentRef.setInput('clocks', clocks);
  fixture.componentRef.setInput('isGm', isGm);
  fixture.detectChanges();
  const opened: (string | null)[] = [];
  fixture.componentInstance.opened.subscribe((id) => opened.push(id));
  const root = fixture.nativeElement as HTMLElement;
  return {
    fixture,
    root,
    changes,
    opened,
    notices: TestBed.inject(NoticeService),
    names: () => [...root.querySelectorAll('.name')].map((e) => e.textContent?.trim()),
    set: (next: Clock[]) => {
      fixture.componentRef.setInput('clocks', next);
      fixture.detectChanges();
    },
  };
}

describe('ClockStrip', () => {
  it('stacks the clocks on the board: a player those shown, the GM hidden ones too, marked', () => {
    const clocks = [
      clock('Guards'),
      clock('Ritual', { shown: false }),
      clock('Trust', { pinned: false }),
    ];

    expect(render(clocks).names()).toEqual(['Guards']);
    TestBed.resetTestingModule();
    const gm = render(clocks, true);
    expect(gm.names()).toEqual(['Guards', 'Ritual']);
    expect(gm.root.querySelectorAll('.hidden-mark')).toHaveLength(1);
  });

  it('shows nothing without a clock on the board', () => {
    expect(render([clock('Trust', { pinned: false })]).root.querySelector('ul')).toBeNull();
  });

  it('stacks at most five, the rest behind "+N more", which opens the Clocks section', () => {
    const { names, root, opened } = render(
      ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => clock(id)),
    );

    expect(names()).toEqual(['a', 'b', 'c', 'd', 'e']);
    const more = root.querySelector<HTMLButtonElement>('.more')!;
    expect(more.textContent?.trim()).toBe('+2 more');
    more.click();
    expect(opened).toEqual([null]);
  });

  it('opens a clock clicked in the Clocks section, and says its kind and how full it is', () => {
    const { root, opened } = render([clock('Guards', { filled: 3, kind: 'DANGER' })]);
    const button = root.querySelector<HTMLButtonElement>('.clock')!;

    expect(button.title).toBe('Danger · Guards 3/4');
    button.click();
    expect(opened).toEqual(['Guards']);
  });

  it('has − and + for whoever may fill the clock', () => {
    const player = render([clock('Guards'), clock('Project', { playersFill: true })]);
    expect(player.root.querySelectorAll('.steps')).toHaveLength(1);

    const plus = player.root.querySelectorAll<HTMLButtonElement>('.steps button')[1];
    plus.click();
    expect(player.changes.add).toHaveBeenCalledWith(expect.objectContaining({ id: 'Project' }), 1);
  });

  it('tells when a clock fills up, and pulses it, but not of one full from the first look', () => {
    const { set, notices, root } = render([
      clock('Guards', { filled: 3 }),
      clock('Done', { filled: 4 }),
    ]);
    expect(notices.notices()).toEqual([]);

    set([clock('Guards', { filled: 4 }), clock('Done', { filled: 4 })]);

    expect(notices.notices().map((n) => n.text)).toEqual(['Clock full: Guards']);
    expect(root.querySelector('li.pulse .name')?.textContent?.trim()).toBe('Guards');
  });
});
