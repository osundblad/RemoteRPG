import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clicksWhileHeld } from '../../../testing/held-enter';
import { provideBoardActions, providedBoardActions } from '../../../testing/board-actions';
import { token } from '../../../testing/pixi-board';
import { CombatCommands } from '../../core/commands/combat-commands';
import { DEFAULT_INITIATIVE } from '../../core/initiative-presets';
import { Combat, CombatEntry, InitiativeRules } from '../../core/models';
import { ConfirmService } from '../../ui/confirm';
import { CombatTracker } from './combat-tracker';

const RULES: InitiativeRules = { ...DEFAULT_INITIATIVE };

function entry(id: string, tokenIds: string[], fields: Partial<CombatEntry> = {}): CombatEntry {
  return {
    id,
    tokenIds,
    label: null,
    value: null,
    valueHidden: false,
    card: null,
    extraOf: null,
    waited: false,
    keepCard: false,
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
    cardsLeft: null,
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
      cardsLeft: null,
      current: null,
      entries: [entry('a', ['hero'], { value: 5 })],
    };
    const { root } = setup(hidden, { selfId: 'cara' });
    expect(root.querySelector('.hint')?.textContent).toContain("The GM's turn.");
  });

  it('shows a value the GM keeps as a question mark, and none as a dash', () => {
    const gathering: Combat = {
      stage: 'GATHERING',
      cardsLeft: null,
      current: null,
      entries: [entry('a', ['orc1'], { valueHidden: true }), entry('b', ['orc2'])],
    };
    const { rows } = setup(gathering, { selfId: 'cara' });
    expect(rows().map((r) => r.value)).toEqual(['?', '–']);
  });

  it('lets a player roll, or type, their own value while the values are gathered', () => {
    const gathering: Combat = {
      stage: 'GATHERING',
      cardsLeft: null,
      current: null,
      entries: [entry('a', ['orc1'], { value: 12 }), entry('b', ['hero'])],
    };
    const { button, fixture, root } = setup(gathering, { selfId: 'cara' });

    button('Roll initiative for Hero')!.click();
    expect(commands.roll).toHaveBeenCalledWith(['b']);
    expect(clicksWhileHeld(button('Roll initiative for Hero')!)).toBe(false);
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
      cardsLeft: null,
      current: null,
      entries: [entry('a', ['orc1'], { value: 12 }), entry('b', ['hero']), entry('c', ['orc2'])],
    };
    const { button, root } = setup(gathering, { isGm: true });

    expect(root.querySelector('.waiting')?.textContent?.trim()).toBe(
      'Waiting for: Hero, Orc 2 (GM)',
    );
    button('Roll the rest')!.click();
    expect(commands.rollTheRest).toHaveBeenCalled();
    expect(clicksWhileHeld(button('Roll the rest')!)).toBe(false);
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

  it('selects the first token of an entry, and centers on it on a double click', () => {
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
  describe('with cards', () => {
    const CARDS: InitiativeRules = {
      ...RULES,
      value: 'CARDS',
      deck: 'PLAYING_CARDS',
      when: 'EVERY_ROUND',
      swap: true,
      keepCard: true,
    };
    // Hero's turn: the king of spades; the orcs the Joker and the seven of hearts, still to act
    const dealt: Combat = {
      stage: 'RUNNING',
      cardsLeft: 51,
      current: 'a',
      entries: [
        entry('j', ['orc2'], { value: 53, card: 54, acted: true }),
        entry('a', ['hero'], { value: 48, card: 48 }),
        entry('b', ['orc1'], { value: 23, card: 23 }),
      ],
    };

    it('shows the cards by name, and the GM how many the deck has left', () => {
      const { root, rows } = setup(dealt, { isGm: true, rules: CARDS });
      expect(rows().map((r) => r.value)).toEqual(['Joker', 'K♠', '7♥']);
      expect(root.querySelector('.cards-left')?.textContent?.trim()).toBe(
        '51 cards left in the deck',
      );
    });

    it('lets whose turn it is wait: swap with one still to act, who then acts', () => {
      const { button, fixture, root } = setup(dealt, { selfId: 'cara', rules: CARDS });
      button('Wait')!.click();
      fixture.detectChanges();
      const swapWith = [...root.querySelectorAll('.swap button')].map((b) => b.textContent?.trim());
      // the orc with the Joker has acted
      expect(swapWith).toEqual(['Orc 1']);
      button('Orc 1')!.click();
      expect(commands.swap).toHaveBeenCalledWith('a', 'b');
    });

    it('offers no wait when the rules have none, nor with nobody to swap with', () => {
      const { button } = setup(dealt, { selfId: 'cara', rules: { ...CARDS, swap: false } });
      expect(button('Wait')).toBeUndefined();
      const last = setup(
        { ...dealt, entries: [dealt.entries[0], dealt.entries[2], dealt.entries[1]] },
        { selfId: 'cara', rules: CARDS },
      );
      expect(last.button('Wait')!.disabled).toBe(true);
    });

    it('lets a player keep their card for the next round', () => {
      const { root } = setup(dealt, { selfId: 'cara', rules: CARDS });
      const keeps = root.querySelectorAll<HTMLInputElement>('.keep input');
      expect(keeps.length).toBe(1);
      keeps[0].checked = true;
      keeps[0].dispatchEvent(new Event('change'));
      expect(commands.keepCard).toHaveBeenCalledWith('a', true);
      const once = setup(dealt, { selfId: 'cara', rules: { ...CARDS, when: 'ONCE' } });
      expect(once.root.querySelector('.keep')).toBeNull();
    });

    it('lets a player draw their own card, but not type it', () => {
      const gathering: Combat = {
        stage: 'GATHERING',
        cardsLeft: 52,
        current: null,
        entries: [entry('b', ['orc1'], { value: 23, card: 23 }), entry('a', ['hero'])],
      };
      const { button, root } = setup(gathering, { selfId: 'cara', rules: CARDS });
      button('Draw a card for Hero')!.click();
      expect(commands.roll).toHaveBeenCalledWith(['a']);
      expect(root.querySelector('button.value')).toBeNull();
      // the deck is the GM's to know
      expect(root.querySelector('.cards-left')).toBeNull();
    });

    it('lets the GM deal the rest, and choose an entry its card', () => {
      const { button, fixture, root } = setup(
        { ...dealt, stage: 'GATHERING', current: null },
        { isGm: true, rules: CARDS },
      );
      expect(button('Deal the rest')).toBeDefined();
      button('More for Orc 1')!.click();
      fixture.detectChanges();
      const choose = root.querySelector<HTMLSelectElement>('select.choose-card')!;
      expect(choose.options.length).toBe(55);
      expect(choose.options[54].textContent?.trim()).toBe('Joker');
      choose.value = '1';
      choose.dispatchEvent(new Event('change'));
      expect(commands.chooseCard).toHaveBeenCalledWith('b', 1);
    });
  });

  it('numbers the turns of a PC/NPC with more than one a round, which group and split with its own', () => {
    const twice: Combat = {
      ...running,
      entries: [
        entry('a', ['hero'], { value: 18 }),
        entry('t2', ['orc1'], { value: 15, extraOf: 't1' }),
        entry('t1', ['orc1'], { value: 11 }),
        entry('d', ['orc2'], { value: 9 }),
      ],
    };
    const { button, fixture, rows } = setup(twice, { isGm: true });
    expect(rows().map((r) => r.name)).toEqual([
      'Hero',
      'Orc 1 (turn 1)',
      'Orc 1 (turn 2)',
      'Orc 2',
    ]);
    button('More for Orc 1 (turn 1)')!.click();
    fixture.detectChanges();
    expect(button('Group with next')).toBeUndefined();
    button('More for Orc 1 (turn 2)')!.click();
    fixture.detectChanges();
    expect(button('Group with next')).toBeDefined();
  });

  it("shows the fight's log when asked, the round on its first line, and the GM can go back into the round before", () => {
    const gathering: Combat = { ...running, stage: 'GATHERING', current: null };
    const log = [
      { at: '2026-01-01T10:00:00Z', round: 1, text: 'Round 1' },
      { at: '2026-01-01T10:01:00Z', round: 1, text: "Hero's turn" },
      { at: '2026-01-01T10:02:00Z', round: 2, text: 'Round 2' },
      { at: '2026-01-01T10:03:00Z', round: 2, text: "Orc's turn" },
    ];
    const { button, fixture, root } = setup(gathering, { isGm: true, log });
    expect(root.querySelector('.log')).toBeNull();
    button('Log')!.click();
    fixture.detectChanges();
    const lines = [...root.querySelectorAll('.log li')];
    expect(lines.map((li) => li.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      'R1 Round 1',
      "Hero's turn",
      'R2 Round 2',
      "Orc's turn",
    ]);
    // A line between the rounds, none above the first
    expect(lines.map((li) => li.classList.contains('new-round'))).toEqual([
      false,
      false,
      true,
      false,
    ]);
    button('Previous turn')!.click();
    expect(commands.previous).toHaveBeenCalled();

    const first = setup(gathering, { isGm: true, round: 1 });
    expect(first.button('Previous turn')).toBeUndefined();
    expect(first.button('Log')).toBeUndefined();
  });

  describe('players away', () => {
    const ally = token({ id: 'ally', label: 'Ally', type: 'PC', ownerParticipantId: 'dan' });
    const moons = (root: HTMLElement) =>
      [...root.querySelectorAll('.entries > .entry')].map(
        (li) => !!li.querySelector('.pick .away'),
      );

    it('marks the turns of PCs whose players all said they are away, and no NPC', () => {
      const { fixture, root } = setup(running, { isGm: true });
      expect(moons(root)).toEqual([false, false, false]);

      providedBoardActions().away.set(new Set(['cara']));
      fixture.detectChanges();
      expect(moons(root)).toEqual([true, false, false]);
      const pick = root.querySelector<HTMLButtonElement>('.entry .pick')!;
      expect(pick.title).toBe('Hero, has acted, player away for a moment');
      expect(pick.textContent).toContain('(away)');
    });

    it('does not mark a turn shared with a player who is still here', () => {
      const shared: Combat = { ...running, entries: [entry('a', ['hero', 'ally'], { value: 18 })] };
      const { fixture, root } = setup(shared, { tokens: [hero, ally, orc1, orc2] });
      providedBoardActions().away.set(new Set(['cara']));
      fixture.detectChanges();
      expect(moons(root)).toEqual([false]);

      providedBoardActions().away.set(new Set(['cara', 'dan']));
      fixture.detectChanges();
      expect(moons(root)).toEqual([true]);
    });
  });
});
