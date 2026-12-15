import bodyFyrbentaKraldjur from '../../../../src/test/resources/data/Drakar & Demoner/tables/forms/Fyrbenta kräldjur.yaml' with {
  loader: 'text',
};
import bodyFyrbentaDjur from '../../../../src/test/resources/data/Drakar & Demoner/tables/forms/Fyrbenta djur.yaml' with {
  loader: 'text',
};
import bodyFyrbentaDjurMedLangSvans from '../../../../src/test/resources/data/Drakar & Demoner/tables/forms/Fyrbenta djur med lång svans.yaml' with {
  loader: 'text',
};
import bodyBevingadeVarelser from '../../../../src/test/resources/data/Drakar & Demoner/tables/forms/Bevingade varelser.yaml' with {
  loader: 'text',
};
import bodyOrmarOchMaskar from '../../../../src/test/resources/data/Drakar & Demoner/tables/forms/Ormar och maskar.yaml' with {
  loader: 'text',
};
import bodySpindlar from '../../../../src/test/resources/data/Drakar & Demoner/tables/forms/Spindlar.yaml' with {
  loader: 'text',
};
import bodyInsekter from '../../../../src/test/resources/data/Drakar & Demoner/tables/forms/Insekter.yaml' with {
  loader: 'text',
};
import bodyKentaurer from '../../../../src/test/resources/data/Drakar & Demoner/tables/forms/Kentaurer.yaml' with {
  loader: 'text',
};
import bodySerpenter from '../../../../src/test/resources/data/Drakar & Demoner/tables/forms/Serpenter.yaml' with {
  loader: 'text',
};
import bodyFiskarOchValar from '../../../../src/test/resources/data/Drakar & Demoner/tables/forms/Fiskar och valar.yaml' with {
  loader: 'text',
};
import bodyBlackfiskar from '../../../../src/test/resources/data/Drakar & Demoner/tables/forms/Bläckfiskar.yaml' with {
  loader: 'text',
};
import kentaurForm from '../../../../src/test/resources/data/Drakar & Demoner/tables/forms/kentaur.yaml' with {
  loader: 'text',
};
import vargForm from '../../../../src/test/resources/data/Drakar & Demoner/tables/forms/djur/varg.yaml' with {
  loader: 'text',
};
import storKattForm from '../../../../src/test/resources/data/Drakar & Demoner/tables/forms/djur/stor katt.yaml' with {
  loader: 'text',
};
import storRovfagelForm from '../../../../src/test/resources/data/Drakar & Demoner/tables/forms/djur/stor rovfågel.yaml' with {
  loader: 'text',
};
import storOrmForm from '../../../../src/test/resources/data/Drakar & Demoner/tables/forms/djur/stor orm.yaml' with {
  loader: 'text',
};
import skorpionForm from '../../../../src/test/resources/data/Drakar & Demoner/tables/forms/djur/skorpion.yaml' with {
  loader: 'text',
};
import storHajForm from '../../../../src/test/resources/data/Drakar & Demoner/tables/forms/djur/stor haj.yaml' with {
  loader: 'text',
};
import storSalForm from '../../../../src/test/resources/data/Drakar & Demoner/tables/forms/djur/stor säl.yaml' with {
  loader: 'text',
};
import jatteblackfiskForm from '../../../../src/test/resources/data/Drakar & Demoner/tables/forms/djur/jättebläckfisk.yaml' with {
  loader: 'text',
};
import serpentForm from '../../../../src/test/resources/data/Drakar & Demoner/tables/forms/serpent.yaml' with {
  loader: 'text',
};
import krokodilForm from '../../../../src/test/resources/data/Drakar & Demoner/tables/forms/krokodil.yaml' with {
  loader: 'text',
};
import krokodilMonster from '../../../../src/test/resources/data/Drakar & Demoner/monsters/krokodil.yaml' with {
  loader: 'text',
};
import settingsYaml from '../../../../src/test/resources/data/Drakar & Demoner/campaign settings.yaml' with {
  loader: 'text',
};
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { formTableName } from './creature-form';
import { isHitLocationsForm } from './generator';
import { hitLocationTableFromYaml } from './hit-location-yaml';
import { tableProblem, uncoveredRolls } from './hit-table-checks';
import { HitLocationTable } from './models';

/**
 * The hit location tables bundled with Drakar & Demoner: the system file's Humanoid, and the creature bodies as forms
 * of the sample tables, which the creatures that name them bring into a campaign.
 */
const BODIES: [string, string][] = [
  ['Fyrbenta kräldjur.yaml', bodyFyrbentaKraldjur],
  ['Fyrbenta djur.yaml', bodyFyrbentaDjur],
  ['Fyrbenta djur med lång svans.yaml', bodyFyrbentaDjurMedLangSvans],
  ['Bevingade varelser.yaml', bodyBevingadeVarelser],
  ['Ormar och maskar.yaml', bodyOrmarOchMaskar],
  ['Spindlar.yaml', bodySpindlar],
  ['Insekter.yaml', bodyInsekter],
  ['Kentaurer.yaml', bodyKentaurer],
  ['Serpenter.yaml', bodySerpenter],
  ['Fiskar och valar.yaml', bodyFiskarOchValar],
  ['Bläckfiskar.yaml', bodyBlackfiskar],
];

/**
 * The bundled creatures that name a hit location table, by their file: one animal of Monster bok I for each table
 * the animals hit on but the humanoid one (GeneratorTests checks them all).
 */
const CREATURES: [string, string][] = [
  ['tables/forms/kentaur.yaml', kentaurForm],
  ['tables/forms/serpent.yaml', serpentForm],
  ['tables/forms/krokodil.yaml', krokodilForm],
  ['monsters/krokodil.yaml', krokodilMonster],
  ['tables/forms/djur/varg.yaml', vargForm],
  ['tables/forms/djur/stor katt.yaml', storKattForm],
  ['tables/forms/djur/stor rovfågel.yaml', storRovfagelForm],
  ['tables/forms/djur/stor orm.yaml', storOrmForm],
  ['tables/forms/djur/skorpion.yaml', skorpionForm],
  ['tables/forms/djur/stor haj.yaml', storHajForm],
  ['tables/forms/djur/stor säl.yaml', storSalForm],
  ['tables/forms/djur/jättebläckfisk.yaml', jatteblackfiskForm],
];

function read(text: string): HitLocationTable {
  const read = hitLocationTableFromYaml(text);
  if (!read.ok) {
    throw new Error(read.problems.join(' '));
  }
  expect(read.ignored).toEqual([]);
  return read.table;
}

const bodies = new Map(BODIES.map(([file, text]) => [file, read(text)]));
const settings = parse(settingsYaml) as { 'hit points': { tables: Record<string, unknown> } };

describe('the hit location tables bundled with Drakar & Demoner', () => {
  it('are Humanoid in the system file and the creature bodies as forms, each file named after its table', () => {
    expect(Object.keys(settings['hit points'].tables)).toEqual(['Humanoid']);
    for (const [file, text] of BODIES) {
      expect(isHitLocationsForm(file, text), file).toBe(true);
      const name = bodies.get(file)!.name;
      // The file system may not tell Serpent.yaml from the creature's serpent.yaml.
      expect(file, name).toBe(name === 'Serpent' ? 'Serpenter.yaml' : `${name}.yaml`);
    }
  });

  it('hit one location on every roll of their dice, with Total HP placed', () => {
    for (const [file, table] of bodies) {
      expect(tableProblem(table, true), file).toBeNull();
      table.rolls.forEach((roll, i) =>
        expect(uncoveredRolls(table.locations, i, roll.die), `${file} ${roll.name}`).toEqual([]),
      );
      expect(table.totalBox, file).not.toBeNull();
    }
  });

  it('are the tables the bundled creatures name, with the locations the creatures give HP', () => {
    const byName = new Map([...bodies.values()].map((t) => [t.name, t]));
    for (const [file, form] of CREATURES) {
      const name = formTableName(form);
      const table = byName.get(name);
      expect(table, `${file} names ${name}`).toBeDefined();
      const given = (parse(form) as { hp: { locations: Record<string, { name: string }> } }).hp
        .locations;
      expect(
        Object.entries(given).map(([number, l]) => `${number} ${l.name}`),
        file,
      ).toEqual(table!.locations.map((l) => `${l.number} ${l.name}`));
    }
  });
});
