import dragonbaneSettings from '../../../../src/test/resources/data/Drakar & Demoner/campaign settings.yaml' with {
  loader: 'text',
};
import dndSettings from '../../../../src/test/resources/data/Dungeons & Dragons 5E/campaign settings.yaml' with {
  loader: 'text',
};
import runequestSettings from '../../../../src/test/resources/data/RuneQuest/campaign settings.yaml' with {
  loader: 'text',
};
import jons from '../../../../src/test/resources/data/Drakar & Demoner/characters/Jöns.yaml' with {
  loader: 'text',
};
import lina from '../../../../src/test/resources/data/Drakar & Demoner/characters/Lina.yaml' with {
  loader: 'text',
};
import krokodil from '../../../../src/test/resources/data/Drakar & Demoner/monsters/krokodil.yaml' with {
  loader: 'text',
};
import kultist from '../../../../src/test/resources/data/Drakar & Demoner/monsters/kultist.yaml' with {
  loader: 'text',
};
import orch from '../../../../src/test/resources/data/Drakar & Demoner/monsters/orch.yaml' with {
  loader: 'text',
};
import eliteGuard from '../../../../src/test/resources/data/Drakar & Demoner/monsters/reptilman elitvakt.yaml' with {
  loader: 'text',
};
import guard from '../../../../src/test/resources/data/Drakar & Demoner/monsters/reptilman vakt.yaml' with {
  loader: 'text',
};
import sraka from '../../../../src/test/resources/data/Drakar & Demoner/monsters/sraka.yaml' with {
  loader: 'text',
};
import fyrbentaKraldjur from '../../../../src/test/resources/data/Drakar & Demoner/tables/forms/Fyrbenta kräldjur.yaml' with {
  loader: 'text',
};
import { STATE_ICONS } from '../ui/icons';
import { campaignSettingsFromYaml } from './campaign-settings-yaml';
import { presetOf } from './initiative-presets';
import { bodiesFor, campaignCopy, libraryBodies } from './library-bodies';
import { HitPoints, SheetInput } from './models';
import { testPresetOf } from './test-presets';
import { sheetFromYaml, sheetTable, withoutUnknownNames } from './sheet-yaml';

/** The bundled systems' settings files, read as the Campaign page reads one. */
function settings(text: string) {
  const read = campaignSettingsFromYaml(text, STATE_ICONS);
  if (!read.ok) {
    throw new Error(read.problems.join(' '));
  }
  return read;
}

describe.each([
  // Drakar & Demoner tests as Expert (1985) did, and takes its turns as the later rules.
  {
    system: 'Drakar & Demoner',
    text: dragonbaneSettings,
    preset: 'dod1987',
    tests: 'dod1985',
    distances: {
      square: { size: 1.5, unit: 'm' },
      diagonals: 'EACH_COUNTS_ONE',
      cones: 'DEGREES_53',
    },
  },
  {
    system: 'Dungeons & Dragons 5E',
    text: dndSettings,
    preset: 'dnd5e',
    tests: 'dnd5e',
    distances: {
      square: { size: 5, unit: 'ft' },
      diagonals: 'EACH_COUNTS_ONE',
      cones: 'DEGREES_53',
    },
  },
  {
    system: 'RuneQuest',
    text: runequestSettings,
    preset: 'runequest',
    tests: 'runequest',
    distances: { square: { size: 1, unit: 'm' }, diagonals: 'TRUE_DISTANCE', cones: 'DEGREES_53' },
  },
])('the bundled campaign settings of $system', ({ text, preset, tests, distances }) => {
  it('read without anything left out', () => {
    expect(settings(text).ignored).toEqual([]);
  });

  it("use the initiative of the game's preset", () => {
    const initiative = settings(text).initiative;
    expect(initiative && presetOf(initiative)?.id).toBe(preset);
  });

  it("use the tests of the game's preset", () => {
    expect(testPresetOf(settings(text).tests)?.id).toBe(tests);
  });

  it("measure in the game's squares", () => {
    expect(settings(text).distances).toEqual(distances);
  });
});

/**
 * The hit location tables of creature bodies, which the system's settings leave out: forms of its table project
 * (tables/forms), which a creature naming one brings along to a campaign that lacks it.
 */
const BODIES = libraryBodies([
  {
    id: 'dod',
    name: 'Drakar & Demoner',
    tables: [],
    forms: [{ name: 'Fyrbenta kräldjur.yaml', content: fyrbentaKraldjur }],
  },
]);

/** The campaign's hit point settings with the table the sheet names, when it lacks it and a body of it comes along. */
function withBrought(hitPoints: HitPoints, sheet: SheetInput): HitPoints {
  const brought = bodiesFor([sheet.hp.table ?? ''], hitPoints, BODIES).bring;
  return {
    ...hitPoints,
    tables: [...hitPoints.tables, ...brought.map((b) => campaignCopy(b.table, hitPoints))],
  };
}

/**
 * The sheet files of Drakar & Demoner's characters and monsters (the copies in src/test/resources/data), with the stats
 * they leave empty (a crocodile has no KAR) and the hit location table they bring along (a crocodile's body).
 */
const SHEETS: {
  file: string;
  text: string;
  type: string;
  name: string;
  empty?: string[];
  brings?: string;
}[] = [
  { file: 'characters/Jöns.yaml', text: jons, type: 'PC', name: 'Jöns' },
  { file: 'characters/Lina.yaml', text: lina, type: 'PC', name: 'Lina' },
  {
    file: 'monsters/krokodil.yaml',
    text: krokodil,
    type: 'NPC',
    name: 'Krokodil',
    empty: ['KAR'],
    brings: 'Fyrbenta kräldjur',
  },
  { file: 'monsters/kultist.yaml', text: kultist, type: 'NPC', name: 'Kultist' },
  { file: 'monsters/orch.yaml', text: orch, type: 'NPC', name: 'Orch' },
  {
    file: 'monsters/reptilman elitvakt.yaml',
    text: eliteGuard,
    type: 'NPC',
    name: 'Reptil-Elitvakt',
  },
  { file: 'monsters/reptilman vakt.yaml', text: guard, type: 'NPC', name: 'Reptil-Vakt' },
  { file: 'monsters/sraka.yaml', text: sraka, type: 'NPC', name: 'Sra’ka' },
];

describe.each(SHEETS)('the bundled Drakar & Demoner sheet $file', (sheet) => {
  /**
   * As the character sheet panel reads an uploaded file: the file, its hit location table among the campaign's (with
   * the one it brings along from the system's table project), then the stats, hit locations and attributes the campaign
   * has.
   */
  it("reads against the system's campaign settings without anything left out", () => {
    const campaign = settings(dragonbaneSettings);
    const read = sheetFromYaml(sheet.text);
    if (!read.ok) {
      throw new Error(read.problems.join(' '));
    }
    const hitPoints = withBrought(campaign.hitPoints, read.sheet);
    expect(hitPoints.tables.slice(campaign.hitPoints.tables.length).map((t) => t.name)).toEqual(
      sheet.brings ? [sheet.brings] : [],
    );
    const table = sheetTable(read.sheet, hitPoints);
    const known = withoutUnknownNames(
      table.sheet,
      campaign.stats,
      table.table?.locations ?? [],
      campaign.fields,
    );

    expect(read.ignored).toEqual([]);
    expect(table.ignored).toEqual([]);
    expect(known.ignored).toEqual([]);
    expect(read.type).toBe(sheet.type);
    expect(read.name).toBe(sheet.name);
    // Every stat but those left empty, and every hit location of its table, has its value.
    expect(Object.keys(read.sheet.stats).sort()).toEqual(
      campaign.stats
        .map((s) => s.abbreviation)
        .filter((s) => !sheet.empty?.includes(s))
        .sort(),
    );
    expect(Object.keys(read.sheet.hp.locations)).toEqual(
      table.table!.locations.map((l) => String(l.number)),
    );
  });
});
