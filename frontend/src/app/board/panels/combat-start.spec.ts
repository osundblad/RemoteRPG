import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { token } from '../../../testing/pixi-board';
import { CombatCommands } from '../../core/commands/combat-commands';
import { InitiativeRules } from '../../core/models';
import { CombatStart } from './combat-start';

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
  surprise: 'SKIP_FIRST_TURN',
  surprisedFormula: null,
  roundStartsItself: false,
};

const hero = token({ id: 'hero', label: 'Hero', type: 'PC', ownerParticipantId: 'cara' });
const orc1 = token({ id: 'orc1', label: 'Orc 1' });
const orc2 = token({ id: 'orc2', label: 'Orc 2' });
const ghost = token({ id: 'ghost', label: 'Ghost', revealed: false });

describe('CombatStart', () => {
  let commands: { start: ReturnType<typeof vi.fn>; add: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    commands = { start: vi.fn(), add: vi.fn() };
    TestBed.overrideProvider(CombatCommands, { useValue: commands });
  });

  function setup(inputs: Record<string, unknown> = {}) {
    const fixture = TestBed.createComponent(CombatStart);
    fixture.componentRef.setInput('tokens', [ghost, orc2, hero, orc1]);
    fixture.componentRef.setInput('rules', RULES);
    for (const [name, value] of Object.entries(inputs)) {
      fixture.componentRef.setInput(name, value);
    }
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const closed = vi.fn();
    fixture.componentInstance.closed.subscribe(closed);
    const button = (text: string) =>
      [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;
    const tick = (name: string) =>
      [...root.querySelectorAll('.choice')]
        .find((c) => c.textContent?.includes(name))!
        .querySelector('.tick input') as HTMLInputElement;
    const surprised = (name: string) =>
      [...root.querySelectorAll('.choice')]
        .find((c) => c.textContent?.includes(name))!
        .querySelector('.surprised input') as HTMLInputElement;
    const change = (input: HTMLInputElement, checked: boolean) => {
      input.checked = checked;
      input.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    };
    return { fixture, root, closed, button, tick, surprised, change };
  }

  it('starts with every PC and the NPCs the players know of, the alike NPCs sharing a value', () => {
    const { button, tick, closed, root } = setup();

    expect(tick('Hero').checked).toBe(true);
    expect(tick('Orc 1').checked).toBe(true);
    expect(tick('Ghost').checked).toBe(false);
    expect(root.querySelectorAll('.group.shared')).toHaveLength(1);
    button('Start fight').click();

    expect(commands.start).toHaveBeenCalledWith([
      { tokenIds: ['hero'], surprised: false },
      { tokenIds: ['orc1', 'orc2'], surprised: false },
    ]);
    expect(closed).toHaveBeenCalled();
  });

  it('takes in hidden NPCs ticked, separates a group and marks the surprised', () => {
    const { button, tick, surprised, change } = setup();

    change(tick('Ghost'), true);
    change(surprised('Ghost'), true);
    button('Separate').click();
    button('Start fight').click();

    expect(commands.start).toHaveBeenCalledWith([
      { tokenIds: ['hero'], surprised: false },
      { tokenIds: ['ghost'], surprised: true },
      { tokenIds: ['orc1'], surprised: false },
      { tokenIds: ['orc2'], surprised: false },
    ]);
  });

  it('adds free entries, with a value or none, hidden or not', () => {
    const { button, root, fixture, tick, change } = setup();
    for (const t of ['Hero', 'Orc 1', 'Orc 2']) {
      change(tick(t), false);
    }
    expect(button('Start fight').disabled).toBe(true);

    button('+ Free entry').click();
    fixture.detectChanges();
    const type = (selector: string, value: string) => {
      const field = root.querySelector(selector) as HTMLInputElement;
      field.value = value;
      field.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    type('.free .label', ' Lair actions ');
    type('.free .value', '20');
    change(root.querySelector('.free label input') as HTMLInputElement, true);
    button('Start fight').click();

    expect(commands.start).toHaveBeenCalledWith([
      { tokenIds: [], label: 'Lair actions', value: 20, hidden: true },
    ]);
  });

  it('adds to a fight those not in it yet, without surprise', () => {
    const { button, root } = setup({ inFight: ['hero', 'orc1'] });

    expect(root.querySelector('h3')?.textContent).toBe('Add to the fight');
    expect([...root.querySelectorAll('.choice')].map((c) => c.textContent?.trim())).toEqual([
      'Ghost',
      'Orc 2',
    ]);
    expect(root.querySelector('.surprised')).toBeNull();
    button('Add').click();

    expect(commands.add).toHaveBeenCalledWith([{ tokenIds: ['orc2'], surprised: false }]);
    expect(commands.start).not.toHaveBeenCalled();
  });

  it('closes on Cancel, sending nothing', () => {
    const { button, closed } = setup();
    button('Cancel').click();
    expect(closed).toHaveBeenCalled();
    expect(commands.start).not.toHaveBeenCalled();
  });
});
