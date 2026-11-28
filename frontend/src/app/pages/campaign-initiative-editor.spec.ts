import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { DEFAULT_INITIATIVE } from '../core/initiative-presets';
import { InitiativeRules } from '../core/models';
import { CampaignInitiativeEditor } from './campaign-initiative-editor';

const dod: InitiativeRules = {
  ...DEFAULT_INITIATIVE,
  formula: '1T10 + $SMI',
  withoutSheet: '1T10',
  when: 'EVERY_ROUND',
  lastTie: 'ROLL_AGAIN',
};

describe('CampaignInitiativeEditor', () => {
  let saveInitiative: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    saveInitiative = vi.fn(async () => undefined);
  });

  function create(initiative: InitiativeRules | null = null) {
    /** The board's saved settings, which a save in another tab changes. */
    const board = signal({ settings: { initiative } });
    TestBed.configureTestingModule({
      providers: [...provideBoardStore({ board, saveInitiative })],
    });
    const fixture = TestBed.createComponent(CampaignInitiativeEditor);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const checkbox = (text: string) =>
      [...root.querySelectorAll('label')]
        .find((l) => l.textContent?.trim() === text)
        ?.querySelector('input') as HTMLInputElement;
    const toggle = (text: string) => {
      checkbox(text).click();
      fixture.detectChanges();
    };
    const byId = <T extends HTMLElement>(id: string) =>
      root.querySelector(`#initiative-${id}`) as T | null;
    const choose = (id: string, value: string) => {
      const select = byId<HTMLSelectElement>(id)!;
      select.value = value;
      select.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    };
    const type = (input: HTMLInputElement, value: string) => {
      input.value = value;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    const button = (label: string) =>
      [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!;
    const problem = () => root.querySelector('app-save-bar .problem')?.textContent?.trim() ?? null;
    return { board, root, checkbox, toggle, byId, choose, type, button, problem, settle };
  }

  it('is off until the GM turns it on, which offers the defaults to save', async () => {
    const { root, checkbox, toggle, byId, button, settle } = create();
    expect(checkbox('Use initiative').checked).toBe(false);
    expect(byId('formula')).toBeNull();
    expect(button('Save').disabled).toBe(true);

    toggle('Use initiative');
    expect(byId<HTMLInputElement>('formula')!.value).toBe('d20');
    expect(byId<HTMLInputElement>('without-sheet')!.value).toBe('d20');
    expect(byId<HTMLSelectElement>('preset')!.value).toBe('');
    expect(root.querySelectorAll('input[aria-label^="Tie-breaker"]')).toHaveLength(3);

    button('Save').click();
    await settle();
    expect(saveInitiative).toHaveBeenCalledWith(DEFAULT_INITIATIVE);
  });

  it('fills in every setting from a preset, and saves the formulas trimmed and the ties given', async () => {
    const { byId, choose, type, toggle, root, button, settle } = create();
    toggle('Use initiative');
    choose('preset', 'runequest');

    expect(byId<HTMLSelectElement>('order')!.value).toBe('LOWEST_FIRST');
    expect(byId<HTMLSelectElement>('when')!.value).toBe('EVERY_ROUND');
    expect(byId<HTMLInputElement>('without-sheet')!.value).toBe('');
    expect(root.textContent).toContain('strike ranks of AGI and SIZ');
    const ties = [...root.querySelectorAll<HTMLInputElement>('input[aria-label^="Tie-breaker"]')];
    expect(ties.map((t) => t.value)).toEqual(['$AGI', '', '']);

    type(ties[2], '  $POW ');
    // no longer the preset as it was
    expect(byId<HTMLSelectElement>('preset')!.value).toBe('');
    button('Save').click();
    await settle();
    expect(saveInitiative).toHaveBeenCalledWith(
      expect.objectContaining({ order: 'LOWEST_FIRST', ties: ['$AGI', '$POW'] }),
    );
  });

  it('shows the saved rules and their preset, and turning it off saves null', async () => {
    const { checkbox, byId, toggle, button, settle } = create(dod);
    expect(checkbox('Use initiative').checked).toBe(true);
    expect(byId<HTMLSelectElement>('preset')!.value).toBe('dod1987');
    expect(byId<HTMLSelectElement>('last-tie')!.value).toBe('ROLL_AGAIN');
    expect(checkbox('Players roll their own PCs').checked).toBe(true);
    expect(button('Save').disabled).toBe(true);

    toggle('Use initiative');
    expect(byId('formula')).toBeNull();
    button('Save').click();
    await settle();
    expect(saveInitiative).toHaveBeenCalledWith(null);
  });

  it('asks for the formulas it needs, and leaves the formula out when the values are typed', async () => {
    const { byId, choose, type, toggle, problem, button, settle } = create();
    toggle('Use initiative');
    type(byId<HTMLInputElement>('formula')!, ' ');
    expect(problem()).toBe('Give the formula the values are rolled with.');

    choose('value', 'TYPED');
    expect(byId('formula')).toBeNull();
    expect(problem()).toBeNull();

    choose('surprise', 'OTHER_FORMULA');
    expect(problem()).toBe('Give the formula of the surprised, or choose what else surprise does.');
    type(byId<HTMLInputElement>('surprised-formula')!, 'ndl(1, 2, 20)');
    expect(problem()).toBeNull();
    toggle('NPC values for the GM only');
    toggle('The next round starts by itself');
    button('Save').click();
    await settle();
    expect(saveInitiative).toHaveBeenCalledWith(
      expect.objectContaining({
        value: 'TYPED',
        surprise: 'OTHER_FORMULA',
        surprisedFormula: 'ndl(1, 2, 20)',
        npcValuesGmOnly: false,
        roundStartsItself: true,
      }),
    );
  });

  it('draws the values from a deck: its settings in place of the formulas, without a surprised formula', async () => {
    const { byId, choose, type, toggle, checkbox, root, button, settle } = create();
    toggle('Use initiative');
    choose('surprise', 'OTHER_FORMULA');
    expect(byId('deck')).toBeNull();
    expect(checkbox('A PC/NPC may keep its card for the next round')).toBeUndefined();

    choose('value', 'CARDS');
    expect(byId('formula')).toBeNull();
    expect(byId('without-sheet')).toBeNull();
    expect(byId<HTMLSelectElement>('deck')!.value).toBe('ONE_TO_TEN');
    expect(byId<HTMLSelectElement>('shuffle')!.value).toBe('EVERY_ROUND');
    expect(byId<HTMLInputElement>('cards-drawn')!.value).toBe('1');
    // surprise has no formula to take with cards
    expect(byId<HTMLSelectElement>('surprise')!.value).toBe('NOTHING');
    expect([...byId<HTMLSelectElement>('surprise')!.options].map((o) => o.value)).not.toContain(
      'OTHER_FORMULA',
    );
    expect(checkbox('Players draw for their own PCs').checked).toBe(true);
    // keeping a card means something only when the cards are dealt every round
    expect(checkbox('A PC/NPC may keep its card for the next round')).toBeUndefined();
    choose('when', 'EVERY_ROUND');
    toggle('A PC/NPC may keep its card for the next round');

    choose('deck', 'PLAYING_CARDS');
    choose('shuffle', 'AFTER_JOKER');
    type(byId<HTMLInputElement>('cards-drawn')!, ' $level_headed + 1 ');
    type(byId<HTMLInputElement>('turns')!, ' ');
    toggle('Wait: on its turn an entry may swap its value with one still to act');
    expect(root.textContent).toContain('The server draws the cards');
    button('Save').click();
    await settle();
    expect(saveInitiative).toHaveBeenCalledWith({
      ...DEFAULT_INITIATIVE,
      value: 'CARDS',
      deck: 'PLAYING_CARDS',
      shuffle: 'AFTER_JOKER',
      when: 'EVERY_ROUND',
      cardsDrawn: '$level_headed + 1',
      turns: '1',
      swap: true,
      keepCard: true,
    });
  });

  it('gives every way of deciding the values turns per round, and fills in the card games', () => {
    const { byId, choose, type, toggle, checkbox } = create();
    toggle('Use initiative');
    type(byId<HTMLInputElement>('turns')!, '$ferocity');
    expect(byId<HTMLSelectElement>('preset')!.value).toBe('');
    choose('value', 'TYPED');
    expect(byId<HTMLInputElement>('turns')!.value).toBe('$ferocity');

    choose('preset', 'dragonbane');
    expect(byId<HTMLSelectElement>('value')!.value).toBe('CARDS');
    expect(byId<HTMLSelectElement>('order')!.value).toBe('LOWEST_FIRST');
    expect(byId<HTMLInputElement>('turns')!.value).toBe('1');
    expect(checkbox('A PC/NPC may keep its card for the next round').checked).toBe(true);
    expect(
      checkbox('Wait: on its turn an entry may swap its value with one still to act').checked,
    ).toBe(true);
    choose('preset', 'savage-worlds');
    expect(byId<HTMLSelectElement>('deck')!.value).toBe('PLAYING_CARDS');
    expect(byId<HTMLSelectElement>('shuffle')!.value).toBe('AFTER_JOKER');
    expect(byId<HTMLSelectElement>('preset')!.value).toBe('savage-worlds');
  });

  it('says why the server refused the rules', async () => {
    saveInitiative.mockRejectedValue(
      new HttpErrorResponse({
        status: 400,
        error: { message: 'The formula: there is no stat, attribute or derived value DEX' },
      }),
    );
    const { root, choose, toggle, button, settle } = create();
    toggle('Use initiative');
    choose('preset', 'dnd5e');
    button('Save').click();
    await settle();
    expect(root.querySelector('app-save-bar [role=alert]')?.textContent).toContain(
      'there is no stat, attribute or derived value DEX',
    );
  });

  it('starts again from what is saved, when a save elsewhere changes it', () => {
    const { board, byId, toggle, root } = create();
    toggle('Use initiative');
    board.set({ settings: { initiative: dod } });
    TestBed.tick();
    expect(byId<HTMLInputElement>('formula')!.value).toBe('1T10 + $SMI');
    expect(root.querySelector('app-save-bar button.primary')!.hasAttribute('disabled')).toBe(true);
  });
});
