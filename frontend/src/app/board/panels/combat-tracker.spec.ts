import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { provideBoardActions, providedBoardActions } from '../../../testing/board-actions';
import { token } from '../../../testing/pixi-board';
import { CombatCommands } from '../../core/commands/combat-commands';
import { Combat, CombatEntry, InitiativeRules } from '../../core/models';
import { ConfirmService } from '../../ui/confirm';
import { CombatTracker } from './combat-tracker';

const RULES: InitiativeRules = {
  value: 'ROLL',
  formula: 'd20',
  withoutSheet: 'd20',
  when: 'ONCE',
  order: 'HIGHEST_FIRST',
  ties: [],
  lastTie: 'AS_PLACED',
  npcsAlike: 'BY_NAME',
  playersRoll: true,
  npcValuesGmOnly: true,
  surprise: 'NOTHING',
  surprisedFormula: null,
  roundStartsItself: false,
};

function entry(id: string, tokenIds: string[], fields: Partial<CombatEntry> = {}): CombatEntry {
  return {
    id,
    tokenIds,
    label: null,
    value: null,
    valueHidden: false,
    acted: false,
    passed: false,
    held: false,
    surprised: false,
    hidden: false,
    problem: null,
    ...fields,
  };
}

const hero = token({ id: 'hero', label: 'Hero', type: 'PC', ownerParticipantId: 'cara' });
const orc1 = token({ id: 'orc1', label: 'Orc 1' });
const orc2 = token({ id: 'orc2', label: 'Orc 2' });

type Commands = { [K in keyof CombatCommands]: ReturnType<typeof vi.fn> };

describe('CombatTracker', () => {
  let commands: Commands;
  let confirmed: boolean;

  beforeEach(() => {
    provideBoardActions();
    commands = Object.fromEntries(
      Object.getOwnPropertyNames(CombatCommands.prototype)
        .filter((name) => name !== 'constructor')
        .map((name) => [name, vi.fn()]),
    ) as unknown as Commands;
    confirmed = true;
    TestBed.overrideProvider(CombatCommands, { useValue: commands });
    TestBed.overrideProvider(ConfirmService, {
      useValue: { ask: vi.fn(async () => confirmed) },
    });
  });

  function setup(combat: Combat, inputs: Record<string, unknown> = {}) {
    const fixture = TestBed.createComponent(CombatTracker);
    fixture.componentRef.setInput('combat', combat);
    fixture.componentRef.setInput('tokens', [hero, orc1, orc2]);
    fixture.componentRef.setInput('rules', RULES);
    fixture.componentRef.setInput('round', 2);
    for (const [name, value] of Object.entries(inputs)) {
      fixture.componentRef.setInput(name, value);
    }
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const button = (text: string) =>
      [...root.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === text || b.getAttribute('aria-label') === text,
      ) as HTMLButtonElement | undefined;
    const rows = () =>
      [...root.querySelectorAll('.entries > .entry')].map((li) => ({
        value: li.querySelector('.value')?.textContent?.trim(),
        name: li.querySelector('.pick')?.textContent?.trim(),
        current: li.classList.contains('current'),
        next: li.classList.contains('next'),
        acted: li.classList.contains('acted'),
        passed: li.classList.contains('passed'),
      }));
    return { fixture, root, button, rows };
  }

  const running: Combat = {
    stage: 'RUNNING',
    current: 'b',
    entries: [
      entry('a', ['hero'], { value: 18, acted: true }),
      entry('b', ['orc1', 'orc2'], { value: 12 }),
      entry('c', [], { label: 'Lair actions', value: 10, hidden: true }),
    ],
  };

  it('shows the round, the order, whose turn it is and whose comes next', () => {
    const { root, rows } = setup(running, { isGm: true });

    expect(root.querySelector('.round')?.textContent?.trim()).toBe('Round 2');
    expect(rows()).toEqual([
      { value: '18', name: 'Hero', current: false, next: false, acted: true, passed: false },
      {
        value: '12',
        name: 'Orc 1, Orc 2',
        current: true,
        next: false,
        acted: false,
        passed: false,
      },
      {
        value: '10',
        name: 'Lair actions',
        current: false,
        next: true,
        acted: false,
        passed: false,
      },
    ]);
  });

  it('lets the GM pass the turn on, go back, start the next round and end the fight', async () => {
    const { button, fixture } = setup(running, { isGm: true });

    button('Next')!.click();
    expect(commands.next).toHaveBeenCalledWith('b');
    button('Previous turn')!.click();
    expect(commands.previous).toHaveBeenCalled();
    expect(button('New round')).toBeUndefined();

    fixture.componentRef.setInput('combat', { ...running, stage: 'ROUND_OVER', current: null });
    fixture.detectChanges();
    button('New round')!.click();
    expect(commands.newRound).toHaveBeenCalled();

    button('End fight')!.click();
    await fixture.whenStable();
    expect(commands.end).toHaveBeenCalled();
  });

  it('ends the fight only once the GM confirms', async () => {
    confirmed = false;
    const { button, fixture } = setup(running, { isGm: true });
    button('End fight')!.click();
    await fixture.whenStable();
    expect(commands.end).not.toHaveBeenCalled();
  });

  it('gives a player End turn and Hold on their own turn only', () => {
    const mine: Combat = {
      ...running,
      current: 'a',
      entries: running.entries.map((e) => ({ ...e, acted: false })),
    };
    const { button, fixture } = setup(mine, { selfId: 'cara' });

    button('End turn')!.click();
    expect(commands.next).toHaveBeenCalledWith('a');
    button('Hold')!.click();
    expect(commands.hold).toHaveBeenCalledWith('a');
    expect(button('Next')).toBeUndefined();
    expect(button('End fight')).toBeUndefined();

    fixture.componentRef.setInput('combat', running);
    fixture.detectChanges();
    expect(button('End turn')).toBeUndefined();
    expect(button('Hold')).toBeUndefined();
  });

  it("tells a player it is the GM's turn when whose turn it is is hidden from them", () => {
    const hidden: Combat = {
      stage: 'RUNNING',
      current: null,
      entries: [entry('a', ['hero'], { value: 5 })],
    };
    const { root } = setup(hidden, { selfId: 'cara' });
    expect(root.querySelector('.hint')?.textContent).toContain("The GM's turn.");
  });

  it('shows a value the GM keeps as a question mark, and none as a dash', () => {
    const gathering: Combat = {
      stage: 'GATHERING',
      current: null,
      entries: [entry('a', ['orc1'], { valueHidden: true }), entry('b', ['orc2'])],
    };
    const { rows } = setup(gathering, { selfId: 'cara' });
    expect(rows().map((r) => r.value)).toEqual(['?', '–']);
  });

  it('lets a player roll, or type, their own value while the values are gathered', () => {
    const gathering: Combat = {
      stage: 'GATHERING',
      current: null,
      entries: [entry('a', ['orc1'], { value: 12 }), entry('b', ['hero'])],
    };
    const { button, fixture, root } = setup(gathering, { selfId: 'cara' });

    button('Roll initiative for Hero')!.click();
    expect(commands.roll).toHaveBeenCalledWith(['b']);
    expect(button('Roll initiative for Orc 1')).toBeUndefined();

    button('Value of Hero: –')!.click();
    fixture.detectChanges();
    const field = root.querySelector('.value-field') as HTMLInputElement;
    field.value = '7';
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(commands.setValue).toHaveBeenCalledWith('b', 7);
  });

  it('tells the GM whom the round waits for, rolls for the rest or starts it', () => {
    const gathering: Combat = {
      stage: 'GATHERING',
      current: null,
      entries: [entry('a', ['orc1'], { value: 12 }), entry('b', ['hero']), entry('c', ['orc2'])],
    };
    const { button, root } = setup(gathering, { isGm: true });

    expect(root.querySelector('.waiting')?.textContent?.trim()).toBe(
      'Waiting for: Hero, Orc 2 (GM)',
    );
    button('Roll the rest')!.click();
    expect(commands.rollTheRest).toHaveBeenCalled();
    button('Start round')!.click();
    expect(commands.begin).toHaveBeenCalled();
  });

  it('lets the GM type any value, and take one away', () => {
    const { button, fixture, root } = setup(running, { isGm: true });
    button('Value of Hero: 18')!.click();
    fixture.detectChanges();
    const field = root.querySelector('.value-field') as HTMLInputElement;
    field.value = '';
    field.dispatchEvent(new Event('blur'));
    expect(commands.setValue).toHaveBeenCalledWith('a', null);
  });

  it('lets the GM move an entry, act out of turn, split a group and take one out, from its menu', () => {
    const { button, fixture } = setup(running, { isGm: true });
    const open = (name: string) => {
      button('More for ' + name)!.click();
      fixture.detectChanges();
    };

    open('Lair actions');
    button('Up')!.click();
    expect(commands.move).toHaveBeenCalledWith('c', 'b');
    open('Hero');
    button('Down')!.click();
    expect(commands.move).toHaveBeenCalledWith('a', 'c');
    // the menu stays open, for moving on
    button('Act now')!.click();
    expect(commands.actNow).toHaveBeenCalledWith('a', false);
    open('Orc 1, Orc 2');
    button('Split')!.click();
    expect(commands.split).toHaveBeenCalledWith('b', ['orc2']);
    open('Lair actions');
    expect(button('Group with next')).toBeUndefined();
    button('Take out')!.click();
    expect(commands.remove).toHaveBeenCalledWith('c');
  });

  it('lets the GM group an entry of PCs/NPCs with the next one of them', () => {
    const three: Combat = {
      ...running,
      entries: [
        running.entries[0],
        running.entries[1],
        entry('d', ['orc3'], { value: 9 }),
        running.entries[2],
      ],
    };
    const { button, fixture } = setup(three, { isGm: true });
    fixture.componentRef.setInput('tokens', [
      hero,
      orc1,
      orc2,
      token({ id: 'orc3', label: 'Orc 3' }),
    ]);
    fixture.detectChanges();

    button('More for Orc 1, Orc 2')!.click();
    fixture.detectChanges();
    button('Group with next')!.click();
    expect(commands.group).toHaveBeenCalledWith(['b', 'd']);
    button('More for Orc 3')!.click();
    fixture.detectChanges();
    expect(button('Group with next')).toBeUndefined();
  });

  it('lets the GM drag an entry before another, or to the end', () => {
    const { root } = setup(running, { isGm: true });
    const rows = [...root.querySelectorAll('.entries > .entry')];
    const drag = (from: Element, to: Element) => {
      // The test's DOM has no DragEvent: a plain event of the type, without a dataTransfer.
      from.dispatchEvent(new Event('dragstart', { bubbles: true }));
      to.dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }));
    };

    drag(rows[2], rows[0]);
    expect(commands.move).toHaveBeenCalledWith('c', 'a');
    drag(rows[0], root.querySelector('.entries')!);
    expect(commands.move).toHaveBeenCalledWith('a', null);
  });

  it('keeps the held under the order, where their player has them act now or after the turn', () => {
    const held: Combat = {
      ...running,
      entries: [entry('a', ['hero'], { value: 18, held: true }), ...running.entries.slice(1)],
    };
    const { button, rows, root } = setup(held, { selfId: 'cara' });

    expect(rows().map((r) => r.name)).toEqual(['Orc 1, Orc 2', 'Lair actions']);
    expect(root.querySelector('.held')?.textContent).toContain('Hero');
    button('Now')!.click();
    expect(commands.actNow).toHaveBeenCalledWith('a', false);
    button('After this turn')!.click();
    expect(commands.actNow).toHaveBeenCalledWith('a', true);
  });

  it('selects the first token of an entry, and centres on it on a double click', () => {
    const { root } = setup(running, { isGm: true });
    const pick = root.querySelectorAll('.entries .pick')[1] as HTMLButtonElement;
    pick.click();
    pick.dispatchEvent(new MouseEvent('dblclick'));
    expect(providedBoardActions().pickToken).toHaveBeenCalledWith(orc1);
    expect(providedBoardActions().centerToken).toHaveBeenCalledWith(orc1);
  });

  it('asks the GM for + Add to fight', () => {
    const { button, fixture } = setup(running, { isGm: true });
    const added = vi.fn();
    fixture.componentInstance.addRequested.subscribe(added);
    button('+ Add to fight')!.click();
    expect(added).toHaveBeenCalled();
  });
});
