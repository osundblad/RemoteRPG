import { describe, expect, it } from 'vitest';
import { token } from '../../testing/pixi-board';
import {
  baseName,
  cardName,
  controls,
  currentEntry,
  deckCards,
  deckSize,
  entryName,
  fightChoices,
  fightEntries,
  nextEntry,
  roundText,
  shownEntries,
  tokensOf,
  turnNumbers,
} from './combat';
import { DEFAULT_INITIATIVE } from './initiative-presets';
import { Combat, CombatEntry, InitiativeRules } from './models';

const RULES: InitiativeRules = { ...DEFAULT_INITIATIVE };

function entry(id: string, tokenIds: string[], fields: Partial<CombatEntry> = {}): CombatEntry {
  return {
    id,
    tokenIds,
    label: null,
    value: 10,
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

function fight(current: string | null, ...entries: CombatEntry[]): Combat {
  return { stage: current ? 'RUNNING' : 'GATHERING', current, entries, cardsLeft: null };
}

describe('combat', () => {
  const hero = token({ id: 'hero', label: 'Hero', type: 'PC', ownerParticipantId: 'cara' });
  const bard = token({ id: 'bard', label: 'Bard', type: 'PC', ownerParticipantId: 'dan' });
  const orc1 = token({ id: 'orc1', label: 'Orc 1' });
  const orc2 = token({ id: 'orc2', label: 'Orc 2' });

  it('tells whose turn it is and whose comes next, passing over who acted or holds', () => {
    const combat = fight(
      'b',
      entry('a', ['hero'], { acted: true }),
      entry('b', ['orc1']),
      entry('c', ['orc2'], { held: true }),
      entry('d', ['bard'], { passed: true }),
      entry('e', [], { label: 'Lair actions' }),
    );

    expect(currentEntry(combat)?.id).toBe('b');
    expect(nextEntry(combat)?.id).toBe('e');
    expect(tokensOf(currentEntry(combat))).toEqual(['orc1']);
    expect(nextEntry({ ...combat, current: 'e' })).toBeNull();
    expect(currentEntry(fight(null, entry('a', ['hero'])))).toBeNull();
    expect(nextEntry(fight(null, entry('a', ['hero'])))).toBeNull();
    expect(tokensOf(null)).toEqual([]);
  });

  it('shows the entries whose tokens the viewer has, and free entries', () => {
    const combat = fight(
      null,
      entry('a', ['hero']),
      entry('b', ['ghost']),
      entry('c', ['orc1', 'ghost']),
      entry('d', [], { label: 'Trap' }),
    );

    expect(shownEntries(combat, [hero, orc1]).map((e) => [e.id, e.tokenIds])).toEqual([
      ['a', ['hero']],
      ['c', ['orc1']],
      ['d', []],
    ]);
  });

  it('gives a player the entries of only their own PCs', () => {
    expect(controls(entry('a', ['hero']), [hero, bard], 'cara')).toBe(true);
    expect(controls(entry('a', ['hero', 'bard']), [hero, bard], 'cara')).toBe(false);
    expect(controls(entry('a', ['orc1']), [orc1], 'cara')).toBe(false);
    expect(controls(entry('a', [], { label: 'Trap' }), [], 'cara')).toBe(false);
    expect(controls(entry('a', ['hero']), [hero], null)).toBe(false);
  });

  it('names an entry by its label or its tokens', () => {
    expect(entryName(entry('a', ['orc1', 'orc2']), [orc1, orc2])).toBe('Orc 1, Orc 2');
    expect(entryName(entry('a', [], { label: 'Lair actions' }), [])).toBe('Lair actions');
    expect(entryName(entry('a', ['gone']), [])).toBe('?');
  });

  it('knows NPCs called the same but for their number', () => {
    expect(baseName('Orc 2')).toBe('orc');
    expect(baseName('Orc #12')).toBe('orc');
    expect(baseName('orc-3')).toBe('orc');
    expect(baseName('Orc')).toBeNull();
    expect(baseName('7')).toBeNull();
  });

  it('offers the PCs first, ticks who the players know of, and groups the alike NPCs', () => {
    const hidden1 = token({ id: 'h1', label: 'Shade 1', revealed: false });
    const hidden2 = token({ id: 'h2', label: 'Shade 2', revealed: false });
    const choices = fightChoices([orc2, hidden1, hero, orc1, hidden2], RULES);

    expect(choices.map((c) => [c.token.id, c.ticked])).toEqual([
      ['hero', true],
      ['orc1', true],
      ['orc2', true],
      ['h1', false],
      ['h2', false],
    ]);
    expect(choices[1].group).toBe(choices[2].group);
    expect(choices[3].group).toBe(choices[4].group);
    expect(choices[0].group).not.toBe(choices[1].group);
    expect(choices[1].group).not.toBe(choices[3].group);

    const each = fightChoices([orc1, orc2], { ...RULES, npcsAlike: 'EACH' });
    expect(each[0].group).not.toBe(each[1].group);
  });

  it('starts a fight with the ticked, a group together, surprised when any of it is', () => {
    const choices = fightChoices([hero, orc1, orc2, token({ id: 'rat', label: 'Rat' })], RULES).map(
      (c) =>
        c.token.id === 'rat'
          ? { ...c, ticked: false }
          : c.token.id === 'orc2'
            ? { ...c, surprised: true }
            : c,
    );

    expect(fightEntries(choices)).toEqual([
      { tokenIds: ['hero'], surprised: false },
      { tokenIds: ['orc1', 'orc2'], surprised: true },
    ]);
  });

  it('heads the round by what the fight is doing', () => {
    expect(roundText({ stage: 'GATHERING', cardsLeft: null, current: null, entries: [] }, 1)).toBe(
      'Round 1: initiative',
    );
    expect(roundText({ stage: 'RUNNING', cardsLeft: null, current: null, entries: [] }, 2)).toBe(
      'Round 2',
    );
    expect(roundText({ stage: 'ROUND_OVER', cardsLeft: null, current: null, entries: [] }, 3)).toBe(
      'Round 3 is over',
    );
  });

  it('names the cards as the server numbers them', () => {
    expect(cardName('ONE_TO_TEN', 7)).toBe('7');
    expect(deckCards('ONE_TO_TEN')).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(deckSize('PLAYING_CARDS')).toBe(54);
    expect([1, 4, 5, 33, 36, 37, 48, 52, 53, 54].map((c) => cardName('PLAYING_CARDS', c))).toEqual([
      '2♣',
      '2♠',
      '3♣',
      '10♣',
      '10♠',
      'J♣',
      'K♠',
      'A♠',
      'Joker',
      'Joker',
    ]);
  });

  it('numbers the turns of a PC/NPC with more than one, in the order', () => {
    const turns = turnNumbers([
      entry('x2', ['troll'], { extraOf: 'x' }),
      entry('o', ['orc1']),
      entry('x', ['troll']),
      entry('x3', ['troll'], { extraOf: 'x' }),
    ]);
    expect([...turns]).toEqual([
      ['x2', 1],
      ['x', 2],
      ['x3', 3],
    ]);
  });
});
