import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClockCommands } from '../core/commands/clock-commands';
import { Clock } from '../core/models';
import { BoardUndo } from '../pages/board/board-undo';
import { ClockChanges } from './clock-changes';
import { ClockList } from './clock-list';

const clock = (id: string, more: Partial<Clock> = {}): Clock => ({
  id,
  name: id,
  segments: 6,
  filled: 2,
  kind: 'DANGER',
  shown: true,
  pinned: false,
  playersFill: false,
  ...more,
});

function render(clocks: Clock[], isGm = true) {
  const commands = { add: vi.fn(), update: vi.fn(), remove: vi.fn() };
  const changes = { set: vi.fn(), add: vi.fn() };
  const undo = { deletedOffMap: vi.fn() };
  TestBed.configureTestingModule({
    providers: [
      { provide: ClockCommands, useValue: commands },
      { provide: ClockChanges, useValue: changes },
      { provide: BoardUndo, useValue: undo },
    ],
  });
  const fixture = TestBed.createComponent(ClockList);
  fixture.componentRef.setInput('clocks', clocks);
  fixture.componentRef.setInput('isGm', isGm);
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const button = (label: string) =>
    [...root.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label,
    );
  const click = (label: string) => {
    const b = button(label);
    expect(b, label).toBeTruthy();
    b!.click();
    fixture.detectChanges();
  };
  const type = (selector: string, value: string) => {
    const input = root.querySelector<HTMLInputElement>(selector)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  return { fixture, root, commands, changes, undo, button, click, type };
}

describe('ClockList', () => {
  afterEach(() => localStorage.clear());

  it('tells the GM what a clock is when there is none, with + Clock', () => {
    const { root, button } = render([]);

    expect(root.querySelector('.empty')?.textContent).toContain(
      'A clock is a circle you fill one segment at a time',
    );
    expect(button('Clock')).toBeTruthy();
  });

  it('makes a clock from the form, remembering whether it was shown to the players for the next one', () => {
    const { click, type, commands, root } = render([]);

    click('Clock');
    type('input[type=text]', 'Guards alerted');
    click('8');
    root.querySelectorAll<HTMLInputElement>('input[type=radio]')[1].click();
    root.querySelector<HTMLInputElement>('input[type=checkbox]')!.click();
    click('Add');

    expect(commands.add).toHaveBeenCalledWith({
      id: expect.any(String),
      name: 'Guards alerted',
      segments: 8,
      kind: 'PROGRESS',
      shown: true,
    });
    expect(root.querySelector('.clock-form')).toBeNull();

    click('Clock');
    expect(root.querySelector<HTMLInputElement>('input[type=checkbox]')!.checked).toBe(true);
  });

  it('takes any number of segments from 2 to 12 under Other, and no other', () => {
    const { click, type, button, commands } = render([]);

    click('Clock');
    click('Other');
    type('input[type=number]', '13');
    expect(button('Add')!.disabled).toBe(true);
    type('input[type=number]', '10');
    click('Add');

    expect(commands.add).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Clock', segments: 10 }),
    );
  });

  it('lets the GM show, pin, change and delete a clock, deletion with Undo', () => {
    const { click, type, commands, undo, root } = render([clock('Guards', { shown: false })]);

    click('Show Guards');
    expect(commands.update).toHaveBeenLastCalledWith({ clockId: 'Guards', shown: true });
    click('Put on the board: Guards');
    expect(commands.update).toHaveBeenLastCalledWith({ clockId: 'Guards', pinned: true });

    click('Change Guards');
    type('input[type=text]', 'Guards hunting');
    root.querySelector<HTMLInputElement>('input[type=checkbox]')!.click();
    click('Save');
    expect(commands.update).toHaveBeenLastCalledWith({
      clockId: 'Guards',
      name: 'Guards hunting',
      segments: 6,
      kind: 'DANGER',
      playersFill: true,
    });

    click('Delete Guards');
    const undoId = commands.remove.mock.calls[0][1];
    expect(commands.remove).toHaveBeenCalledWith('Guards', expect.any(String));
    expect(undo.deletedOffMap).toHaveBeenCalledWith(
      undoId,
      'Clock Guards deleted',
      expect.any(Function),
    );
    // Redone from the notice, the same clock is deleted again under the new undo id.
    undo.deletedOffMap.mock.calls[0][2]('u2');
    expect(commands.remove).toHaveBeenLastCalledWith('Guards', 'u2');
  });

  it('fills a clock from − and + and from its pie, and says its kind and how full it is', () => {
    const guards = clock('Guards');
    const { click, changes, root } = render([guards]);

    click('Fill a segment of Guards');
    expect(changes.add).toHaveBeenLastCalledWith(guards, 1);
    click('Empty a segment of Guards');
    expect(changes.add).toHaveBeenLastCalledWith(guards, -1);
    root.querySelectorAll('app-clock-pie path')[4].dispatchEvent(new MouseEvent('click'));
    expect(changes.set).toHaveBeenLastCalledWith(guards, 5);
    click('Empty Guards');
    expect(changes.set).toHaveBeenLastCalledWith(guards, 0);
    expect(root.querySelector<HTMLElement>('app-clock-pie')!.title).toBe('Danger · Guards 2/6');
  });

  it('gives a player no GM buttons, and − and + only on the clocks the GM lets them fill', () => {
    const { root, button } = render(
      [clock('Guards'), clock('Project', { playersFill: true })],
      false,
    );

    expect(button('Clock')).toBeUndefined();
    expect(button('Delete Guards')).toBeUndefined();
    expect(button('Fill a segment of Guards')).toBeUndefined();
    expect(button('Fill a segment of Project')).toBeTruthy();
    expect(root.querySelectorAll('app-clock-pie path.pickable')).toHaveLength(6);
  });
});
