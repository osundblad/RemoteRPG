import { InitiativeRules } from './models';

/**
 * The rules a campaign starts from when it turns initiative on, as the server fills in what is left out: a d20 for
 * everyone, once per fight, highest first, the GM placing ties; NPCs called the same but for their number share a
 * value; the players roll their own, and the NPCs' values are the GM's. One turn a round each, no waiting; drawn
 * values (when chosen) come from the ten cards 1 to 10, one each, shuffled every round.
 */
export const DEFAULT_INITIATIVE: InitiativeRules = {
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
  deck: 'ONE_TO_TEN',
  shuffle: 'EVERY_ROUND',
  cardsDrawn: '1',
  turns: '1',
  swap: false,
  keepCard: false,
};

/** How a game decides who acts when; {@code note} says what to check in the campaign, when there is something. */
export interface InitiativePreset {
  id: string;
  name: string;
  rules: InitiativeRules;
  note?: string;
}

/** D&D 5e's ability modifier of DEX. */
const DEX_MODIFIER = 'floor(($DEX - 10) / 2)';

/** RuneQuest's strike ranks of DEX (the bundled sheets' AGI) and SIZ, from the tables of the rules. */
const STRIKE_RANKS =
  '($AGI <= 5 ? 5 : $AGI <= 8 ? 4 : $AGI <= 12 ? 3 : $AGI <= 15 ? 2 : $AGI <= 18 ? 1 : 0)' +
  ' + ($SIZ <= 6 ? 3 : $SIZ <= 14 ? 2 : $SIZ <= 21 ? 1 : 0)';

/** The games' initiative, each filling in every setting; the GM can change any of them afterwards. */
export const INITIATIVE_PRESETS: readonly InitiativePreset[] = [
  {
    id: 'dnd5e',
    name: 'D&D 5e',
    rules: {
      ...DEFAULT_INITIATIVE,
      formula: `d20 + ${DEX_MODIFIER}`,
      ties: ['$DEX'],
      surprise: 'SKIP_FIRST_TURN',
    },
    note: 'Reads DEX; ties go to the higher DEX, and those still tied the GM places.',
  },
  {
    id: 'dnd2024',
    name: 'D&D 2024',
    rules: {
      ...DEFAULT_INITIATIVE,
      formula: `d20 + ${DEX_MODIFIER}`,
      ties: ['$DEX'],
      surprise: 'OTHER_FORMULA',
      surprisedFormula: `ndl(1, 2, 20) + ${DEX_MODIFIER}`,
    },
    note: 'Reads DEX; the surprised roll with disadvantage.',
  },
  {
    id: 'pf2e',
    name: 'Pathfinder 2e',
    rules: { ...DEFAULT_INITIATIVE, lastTie: 'NPCS_FIRST' },
    note:
      'Perception is a skill, which formulas do not read: make it a derived value or an attribute (perception, ' +
      'say) and write d20 + $perception.',
  },
  {
    id: 'dod1987',
    name: 'Drakar och Demoner 1987–94',
    rules: {
      ...DEFAULT_INITIATIVE,
      formula: '1T10 + $SMI',
      withoutSheet: '1T10',
      when: 'EVERY_ROUND',
      lastTie: 'ROLL_AGAIN',
    },
    note: 'Reads SMI; rolled again every round, and the tied roll again.',
  },
  {
    id: 'runequest',
    name: 'RuneQuest (strike ranks)',
    rules: {
      ...DEFAULT_INITIATIVE,
      formula: STRIKE_RANKS,
      withoutSheet: '',
      when: 'EVERY_ROUND',
      order: 'LOWEST_FIRST',
      ties: ['$AGI'],
    },
    note:
      'The strike ranks of AGI and SIZ; write DEX for AGI when the sheets have DEX. Add the weapon and readying ' +
      'by hand while the values are gathered.',
  },
  {
    id: 'brp',
    name: 'Call of Cthulhu / BRP',
    rules: { ...DEFAULT_INITIATIVE, formula: '$DEX', withoutSheet: '' },
    note: 'Reads DEX; add 50 by hand for a readied firearm.',
  },
  {
    id: 'mythras',
    name: 'Mythras',
    rules: { ...DEFAULT_INITIATIVE, formula: 'd10 + ceil(($DEX + $INT) / 2)', withoutSheet: 'd10' },
    note: 'Reads DEX and INT; take off the armour penalty by hand, or in a derived value.',
  },
  {
    id: 'wfrp4e',
    name: 'WFRP 4e',
    rules: { ...DEFAULT_INITIATIVE, formula: '$I', withoutSheet: '', ties: ['$Ag'] },
    note: 'Reads I, ties by Ag.',
  },
  {
    id: 'dragonbane',
    name: 'Dragonbane (Drakar och Demoner 2023)',
    rules: {
      ...DEFAULT_INITIATIVE,
      value: 'CARDS',
      deck: 'ONE_TO_TEN',
      when: 'EVERY_ROUND',
      shuffle: 'EVERY_ROUND',
      order: 'LOWEST_FIRST',
      playersRoll: false,
      npcValuesGmOnly: false,
      swap: true,
      keepCard: true,
    },
    note:
      'Cards 1 to 10, dealt every round, lowest first; a PC/NPC may wait (swap) or keep its card (Veteran). The ten ' +
      'cards deal ten at most, so NPCs share a card in groups. The GM can choose the card of an ambusher. Lightning ' +
      'Fast is Cards drawn and Ferocity Turns per round, as formulas reading what the sheets have (say ' +
      '$lightning_fast + 1 or $ferocity).',
  },
  {
    id: 'yze',
    name: 'Year Zero Engine',
    rules: {
      ...DEFAULT_INITIATIVE,
      value: 'CARDS',
      deck: 'ONE_TO_TEN',
      when: 'ONCE',
      shuffle: 'WHEN_OUT',
      order: 'LOWEST_FIRST',
      playersRoll: false,
      npcValuesGmOnly: false,
      swap: true,
    },
    note:
      'Cards 1 to 10, dealt once a fight, lowest first; a PC/NPC may swap on its turn. Speed is Turns per round, a ' +
      'formula reading what the sheets have (say $speed).',
  },
  {
    id: 'savage-worlds',
    name: 'Savage Worlds',
    rules: {
      ...DEFAULT_INITIATIVE,
      value: 'CARDS',
      deck: 'PLAYING_CARDS',
      when: 'EVERY_ROUND',
      shuffle: 'AFTER_JOKER',
      order: 'HIGHEST_FIRST',
      playersRoll: false,
      npcValuesGmOnly: false,
    },
    note:
      'The action deck of 54 cards, dealt every round, highest first, shuffled after a Joker. A Joker goes first ' +
      'and may hold to act whenever it likes. Extras of one name share a card. Level Headed is Cards drawn, a ' +
      'formula reading what the sheets have (say $level_headed + 1).',
  },
];

/** The preset the rules are, or null when they are none of them (custom). */
export function presetOf(rules: InitiativeRules): InitiativePreset | null {
  return INITIATIVE_PRESETS.find((p) => sameRules(p.rules, rules)) ?? null;
}

function sameRules(a: InitiativeRules, b: InitiativeRules): boolean {
  return (
    a.value === b.value &&
    a.formula.trim() === b.formula.trim() &&
    a.withoutSheet.trim() === b.withoutSheet.trim() &&
    a.when === b.when &&
    a.order === b.order &&
    a.ties
      .map((t) => t.trim())
      .filter(Boolean)
      .join('\n') ===
      b.ties
        .map((t) => t.trim())
        .filter(Boolean)
        .join('\n') &&
    a.lastTie === b.lastTie &&
    a.npcsAlike === b.npcsAlike &&
    a.playersRoll === b.playersRoll &&
    a.npcValuesGmOnly === b.npcValuesGmOnly &&
    a.surprise === b.surprise &&
    (a.surprisedFormula?.trim() || null) === (b.surprisedFormula?.trim() || null) &&
    a.roundStartsItself === b.roundStartsItself &&
    a.deck === b.deck &&
    a.shuffle === b.shuffle &&
    countFormula(a.cardsDrawn) === countFormula(b.cardsDrawn) &&
    countFormula(a.turns) === countFormula(b.turns) &&
    a.swap === b.swap &&
    a.keepCard === b.keepCard
  );
}

/** A formula of how many (cards drawn, turns), trimmed; empty is the server's default, 1. */
export function countFormula(formula: string | null | undefined): string {
  return formula?.trim() || '1';
}
