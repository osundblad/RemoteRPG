import {
  BARREL_GROUPS,
  BarrelGroup,
  barrelLayout,
  barrelsSize,
  drawBarrels,
  HOOPS,
  MAX_BARRELS,
} from './barrels';
import { MATERIALS, paintChance, PAINTS } from './chairs';
import {
  Chest,
  CHEST_STATES,
  chestSize,
  ChestState,
  CONTENTS,
  contentsOf,
  drawChest,
  FITTINGS,
} from './chests';
import {
  drawLogs,
  FIREWOODS,
  LOG_LENGTH,
  LOGS,
  pileLogs,
  STACK_MARGIN,
  stackLogs,
} from './firewood';
import { random } from './noise';
import {
  baseSpec,
  Field,
  flag,
  numberSetting,
  ObjectGenerator,
  ObjectSpec,
  PX_PER_SQUARE,
  Settings,
  text,
} from './object-generator';
import {
  drawSacks,
  drawStandingSacks,
  MAX_SACKS,
  SACK_COLORS,
  SACK_STATES,
  sackLayout,
  sacksSize,
  SackState,
  standingLayout,
  standingSize,
} from './sacks';
import { Wood } from './wood-pieces';

/**
 * What lies about in store rooms, cellars and camps, seen from above, on the Misc tab by its kind: barrels (barrels.ts),
 * chests (chests.ts), firewood (firewood.ts) and sacks, stacked or standing (sacks.ts).
 */

/** The kinds, in the order they are offered. */
export const MISC_KINDS: Record<string, { label: string }> = {
  barrel: { label: 'Barrels' },
  chest: { label: 'Chests' },
  firewood: { label: 'Firewood' },
  sack: { label: 'Sacks' },
};

/** The woods a barrel or chest may be of: the furniture's, but gilding and stone. */
const WOODS = Object.entries(MATERIALS).filter(([key]) => key !== 'gilt' && key !== 'stone');

/** The setting, where it is one of the choices; else the first of them. */
function choice(s: Settings, key: string, choices: object): string {
  const value = text(s, key);
  return Object.hasOwn(choices, value) ? value : Object.keys(choices)[0];
}

const kindOf = (s: Settings) => choice(s, 'kind', MISC_KINDS);
const isBarrel = (s: Settings) => kindOf(s) === 'barrel';
const isChest = (s: Settings) => kindOf(s) === 'chest';
const isFirewood = (s: Settings) => kindOf(s) === 'firewood';
const isSack = (s: Settings) => kindOf(s) === 'sack';
const isPile = (s: Settings) => isFirewood(s) && text(s, 'form') === 'pile';
const isStack = (s: Settings) => isFirewood(s) && !isPile(s);
const barrelGroup = (s: Settings) => choice(s, 'barrelState', BARREL_GROUPS) as BarrelGroup;
const sackState = (s: Settings) => choice(s, 'sackState', SACK_STATES) as SackState;
const chestState = (s: Settings) => choice(s, 'chestState', CHEST_STATES) as ChestState;

const options = (from: Record<string, { label: string }>) =>
  Object.entries(from).map(([value, { label }]) => ({ value, label }));

const FIELDS: readonly Field[] = [
  {
    key: 'kind',
    label: 'Kind',
    fixed: true,
    leading: true,
    type: 'select',
    options: options(MISC_KINDS),
  },
  {
    key: 'barrelState',
    label: 'State',
    title: 'Mixed: most standing, some on their sides, one broken now and then',
    fixed: true,
    leading: true,
    type: 'select',
    options: options(BARREL_GROUPS),
    showIf: isBarrel,
  },
  {
    key: 'chestState',
    label: 'State',
    fixed: true,
    leading: true,
    type: 'select',
    options: options(CHEST_STATES),
    showIf: isChest,
  },
  {
    key: 'sackState',
    label: 'State',
    title: 'Open: standing with grain in them. Mixed: standing, some of them open',
    fixed: true,
    leading: true,
    type: 'select',
    options: options(SACK_STATES),
    showIf: isSack,
  },
  {
    key: 'form',
    label: 'Form',
    title: 'A neat stack, or a round pile',
    fixed: true,
    leading: true,
    type: 'select',
    options: [
      { value: 'stack', label: 'Stack' },
      { value: 'pile', label: 'Pile' },
    ],
    showIf: isFirewood,
  },
  {
    key: 'barrels',
    label: 'Barrels',
    title: 'How many stand or lie together',
    fixed: true,
    type: 'number',
    min: 1,
    max: MAX_BARRELS,
    step: 1,
    showIf: isBarrel,
  },
  {
    key: 'barrelSize',
    label: 'Barrel size (squares)',
    title: 'How wide a barrel is',
    fixed: true,
    type: 'number',
    min: 0.4,
    max: 1.5,
    step: 0.05,
    showIf: isBarrel,
  },
  {
    key: 'chestWidth',
    label: 'Width (squares)',
    title: "The chest's own, without a lid or boards beside it",
    fixed: true,
    type: 'number',
    min: 0.4,
    max: 3,
    step: 0.1,
    showIf: isChest,
  },
  {
    key: 'chestDepth',
    label: 'Depth (squares)',
    fixed: true,
    type: 'number',
    min: 0.3,
    max: 2,
    step: 0.1,
    showIf: isChest,
  },
  {
    key: 'stackLength',
    label: 'Length (squares)',
    fixed: true,
    type: 'number',
    min: 0.5,
    max: 8,
    step: 0.1,
    showIf: isStack,
  },
  {
    key: 'rows',
    label: 'Rows',
    title: 'Each as deep as a log is long',
    fixed: true,
    type: 'number',
    min: 1,
    max: 3,
    step: 1,
    showIf: isStack,
  },
  {
    key: 'pileSize',
    label: 'Size (squares across)',
    fixed: true,
    type: 'number',
    min: 0.8,
    max: 4,
    step: 0.1,
    showIf: isPile,
  },
  {
    key: 'sacks',
    label: 'Sacks',
    title: 'How many lie or stand together',
    fixed: true,
    type: 'number',
    min: 1,
    max: MAX_SACKS,
    step: 1,
    showIf: isSack,
  },
  {
    key: 'wood',
    label: 'Wood',
    type: 'select',
    options: options(Object.fromEntries(WOODS)),
    showIf: (s) => isBarrel(s) || isChest(s),
  },
  {
    key: 'hoops',
    label: 'Hoops',
    type: 'select',
    options: options(HOOPS),
    showIf: isBarrel,
  },
  {
    key: 'paint',
    label: 'Paint',
    title: 'Left to chance, half the neat chests are painted, fewer the more worn',
    type: 'select',
    options: [
      { value: 'chance', label: 'By chance' },
      { value: 'none', label: 'None' },
      ...options(PAINTS),
    ],
    showIf: isChest,
  },
  {
    key: 'lid',
    label: 'Lid',
    type: 'select',
    options: [
      { value: 'flat', label: 'Flat' },
      { value: 'domed', label: 'Domed' },
    ],
    showIf: isChest,
  },
  {
    key: 'fittings',
    label: 'Fittings',
    title: 'The metal of its bands and corners',
    type: 'select',
    options: options(FITTINGS),
    showIf: isChest,
  },
  {
    key: 'contents',
    label: 'Contents',
    title: 'What is in it; left to chance, it comes with the design',
    type: 'select',
    options: [{ value: 'chance', label: 'By chance' }, ...options(CONTENTS)],
    showIf: (s) => isChest(s) && chestState(s) !== 'closed',
  },
  { key: 'lock', label: 'Lock', type: 'checkbox', showIf: isChest },
  {
    key: 'firewood',
    label: 'Wood',
    type: 'select',
    options: [...options(FIREWOODS), { value: 'mixed', label: 'Mixed' }],
    showIf: isFirewood,
  },
  {
    key: 'logs',
    label: 'Logs',
    type: 'select',
    options: options(LOGS),
    showIf: isFirewood,
  },
  {
    key: 'sackColor',
    label: 'Color',
    type: 'select',
    options: options(SACK_COLORS),
    showIf: isSack,
  },
  {
    key: 'messiness',
    label: 'Messiness',
    title: 'From a neat stack or rows to one thrown together',
    type: 'slider',
    min: 0,
    max: 1,
    bottom: 'Neat',
    top: 'Messy',
    showIf: (s) => isStack(s) || isSack(s),
  },
  {
    key: 'wear',
    label: 'Wear',
    title:
      'From neat to worn: scuffs and chipped paint, a chest darker and grimier; firewood greyed by the weather',
    type: 'slider',
    min: 0,
    max: 1,
    bottom: 'Neat',
    top: 'Worn',
    showIf: (s) => !isSack(s),
  },
];

const n = (key: string, settings: Settings) => numberSetting(MISC, key, settings);
const whole = (key: string, settings: Settings) => Math.round(n(key, settings));

export const MISC: ObjectGenerator = {
  id: 'misc',
  label: 'Misc',
  randomizable: true,
  previewSquares: 5,
  fields: FIELDS,
  defaults: {
    kind: 'barrel',
    barrelState: 'standing',
    barrels: 1,
    barrelSize: 0.7,
    chestState: 'closed',
    chestWidth: 1,
    chestDepth: 0.6,
    form: 'stack',
    stackLength: 2,
    rows: 1,
    pileSize: 1.8,
    sackState: 'stacked',
    sacks: 5,
    wood: 'oak',
    hoops: 'iron',
    paint: 'none',
    lid: 'domed',
    fittings: 'iron',
    contents: 'chance',
    lock: true,
    firewood: 'birch',
    logs: 'both',
    sackColor: 'sacking',
    messiness: 0.25,
    wear: 0.2,
  },

  spec(settings: Settings): ObjectSpec {
    switch (kindOf(settings)) {
      case 'chest': {
        const state = chestState(settings);
        const size = chestSize(state, n('chestWidth', settings), n('chestDepth', settings));
        return baseSpec({
          name: CHEST_STATES[state].name,
          width: size.w,
          height: size.h,
          color: woodOf(settings, 0).color,
        });
      }
      case 'firewood': {
        const pile = isPile(settings);
        const size = n('pileSize', settings);
        return baseSpec({
          name: pile ? 'Pile of firewood' : 'Stack of firewood',
          width: pile ? size : n('stackLength', settings),
          height: pile ? size : whole('rows', settings) * LOG_LENGTH * 1.02 + 2 * STACK_MARGIN,
          round: pile,
          color: FIREWOODS[choice(settings, 'firewood', FIREWOODS)].bark,
        });
      }
      case 'sack': {
        const count = whole('sacks', settings);
        const state = sackState(settings);
        const size = state === 'stacked' ? sacksSize(count) : standingSize(count);
        return baseSpec({
          name: (state === 'open' ? 'Open sack' : 'Sack') + (count > 1 ? 's' : ''),
          width: size.w,
          height: size.h,
          color: SACK_COLORS[choice(settings, 'sackColor', SACK_COLORS)].color,
        });
      }
      default: {
        const count = whole('barrels', settings);
        const group = barrelGroup(settings);
        const size = barrelsSize(group, count);
        const d = n('barrelSize', settings);
        return baseSpec({
          name: (group === 'broken' ? 'Broken barrel' : 'Barrel') + (count > 1 ? 's' : ''),
          width: size.w * d,
          height: size.h * d,
          round: group === 'standing' && count === 1,
          color: woodOf(settings, 0).color,
        });
      }
    }
  },

  draw(ctx: CanvasRenderingContext2D, settings: Settings, seed: number): void {
    switch (kindOf(settings)) {
      case 'chest':
        drawChest(ctx, chestOf(settings, seed));
        break;
      case 'firewood': {
        const look = {
          wood:
            text(settings, 'firewood') === 'mixed'
              ? 'mixed'
              : choice(settings, 'firewood', FIREWOODS),
          split: LOGS[choice(settings, 'logs', LOGS)].split,
        };
        const { width, height } = MISC.spec(settings);
        drawLogs(
          ctx,
          isPile(settings)
            ? pileLogs(width * PX_PER_SQUARE, look, PX_PER_SQUARE, seed)
            : stackLogs(
                width * PX_PER_SQUARE,
                height * PX_PER_SQUARE,
                whole('rows', settings),
                look,
                n('messiness', settings),
                PX_PER_SQUARE,
                seed,
              ),
          n('wear', settings),
        );
        break;
      }
      case 'sack': {
        const state = sackState(settings);
        const count = whole('sacks', settings);
        const messiness = n('messiness', settings);
        const { color } = SACK_COLORS[choice(settings, 'sackColor', SACK_COLORS)];
        if (state === 'stacked') {
          drawSacks(ctx, sackLayout(count, messiness, PX_PER_SQUARE, seed), color, PX_PER_SQUARE);
        } else {
          drawStandingSacks(
            ctx,
            standingLayout(state, count, messiness, PX_PER_SQUARE, seed),
            color,
            PX_PER_SQUARE,
            seed,
          );
        }
        break;
      }
      default: {
        const d = n('barrelSize', settings) * PX_PER_SQUARE;
        drawBarrels(
          ctx,
          barrelLayout(barrelGroup(settings), whole('barrels', settings), d, seed),
          d,
          woodOf(settings, seed),
          HOOPS[choice(settings, 'hoops', HOOPS)].color,
        );
      }
    }
  },
};

/** The wood of a barrel or chest, bare. */
function woodOf(settings: Settings, seed: number): Wood {
  return {
    color: MATERIALS[choice(settings, 'wood', Object.fromEntries(WOODS))].color,
    paint: null,
    wear: n('wear', settings),
    seed,
  };
}

/** A chest's paint: chosen, none, or, left to chance, coming with the design (see {@link paintChance}). */
function chestPaint(settings: Settings, seed: number): string | null {
  const key = text(settings, 'paint', 'none');
  const paints = Object.values(PAINTS).map((p) => p.color);
  const pick = random(seed ^ 0x45d9f3b);
  const byChance =
    pick() < paintChance(n('wear', settings)) ? paints[Math.floor(pick() * paints.length)] : null;
  return key === 'chance' ? byChance : Object.hasOwn(PAINTS, key) ? PAINTS[key].color : null;
}

/** The chest the settings describe, with its seed. */
export function chestOf(settings: Settings, seed: number): Chest {
  return {
    state: chestState(settings),
    width: n('chestWidth', settings) * PX_PER_SQUARE,
    depth: n('chestDepth', settings) * PX_PER_SQUARE,
    domed: text(settings, 'lid') === 'domed',
    wood: { ...woodOf(settings, seed), paint: chestPaint(settings, seed) },
    fittings: FITTINGS[choice(settings, 'fittings', FITTINGS)].color,
    lock: flag(settings, 'lock'),
    contents: contentsOf(text(settings, 'contents', 'chance'), seed),
    seed,
  };
}
