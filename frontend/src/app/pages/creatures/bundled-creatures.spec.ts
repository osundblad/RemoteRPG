import dragonbaneSettings from '../../../../../src/test/resources/data/Drakar & Demoner/campaign settings.yaml' with {
  loader: 'text',
};
import dndSettings from '../../../../../src/test/resources/data/Dungeons & Dragons 5E/campaign settings.yaml' with {
  loader: 'text',
};
import krokodil from '../../../../../src/test/resources/data/Drakar & Demoner/monsters/krokodil.yaml' with {
  loader: 'text',
};
import sraka from '../../../../../src/test/resources/data/Drakar & Demoner/monsters/sraka.yaml' with {
  loader: 'text',
};
import fyrbentaKraldjur from '../../../../../src/test/resources/data/Drakar & Demoner/tables/forms/Fyrbenta kräldjur.yaml' with {
  loader: 'text',
};
import { describe, expect, it } from 'vitest';
import { campaignSettingsFromYaml } from '../../core/campaign-settings-yaml';
import { CampaignStat } from '../../core/models';
import { sheetFromYaml } from '../../core/sheet-yaml';
import { STATE_ICONS } from '../../ui/icons';
import { bundledBodies, DRAGONBANE_CREATURES, playsSystem } from './bundled-creatures';

/** The stats of a campaign made from a bundled system's settings file. */
function statsOf(text: string): CampaignStat[] {
  const read = campaignSettingsFromYaml(text, STATE_ICONS);
  if (!read.ok) {
    throw new Error(read.problems.join(' '));
  }
  return read.stats;
}

describe('the bundled creatures', () => {
  it('are the monsters of Drakar & Demoner, each a sheet file of an NPC (the specs read their copies)', () => {
    expect(DRAGONBANE_CREATURES.files.map((f) => f.name)).toEqual([
      'krokodil.yaml',
      'kultist.yaml',
      'orch.yaml',
      'reptilman elitvakt.yaml',
      'reptilman vakt.yaml',
      'sraka.yaml',
    ]);
    expect(DRAGONBANE_CREATURES.files[0].text).toBe(krokodil);
    expect(DRAGONBANE_CREATURES.files[5].text).toBe(sraka);
    for (const file of DRAGONBANE_CREATURES.files) {
      expect(sheetFromYaml(file.text)).toMatchObject({ ok: true, type: 'NPC', ignored: [] });
    }
  });

  it('come with the hit location tables they name that the settings leave out, as forms of the system', () => {
    expect(DRAGONBANE_CREATURES.bodies.map((b) => b.name)).toEqual(['Fyrbenta kräldjur.yaml']);
    expect(DRAGONBANE_CREATURES.bodies[0].text).toBe(fyrbentaKraldjur);
    const bodies = bundledBodies(DRAGONBANE_CREATURES);
    expect(bodies.map((b) => [b.project, b.form, b.table.name, b.table.locations.length])).toEqual([
      ['Drakar & Demoner', 'Fyrbenta kräldjur.yaml', 'Fyrbenta kräldjur', 8],
    ]);
    expect(bundledBodies(DRAGONBANE_CREATURES)).toBe(bodies); // read once
    // Each creature naming a table names one of the settings' or of these.
    const settingsTables = new Set(
      (() => {
        const read = campaignSettingsFromYaml(dragonbaneSettings, STATE_ICONS);
        return read.ok ? read.hitPoints.tables.map((t) => t.name) : [];
      })(),
    );
    for (const file of DRAGONBANE_CREATURES.files) {
      const read = sheetFromYaml(file.text);
      const table = read.ok ? read.sheet.hp.table : undefined;
      if (table) {
        expect(
          settingsTables.has(table) || bodies.some((b) => b.table.name === table),
          `${file.name} names ${table}`,
        ).toBe(true);
      }
    }
  });

  it('are offered to a campaign with every stat of the system, ignoring case', () => {
    expect(playsSystem(DRAGONBANE_CREATURES, statsOf(dragonbaneSettings))).toBe(true);
    expect(playsSystem(DRAGONBANE_CREATURES, statsOf(dndSettings))).toBe(false);
    const lower = statsOf(dragonbaneSettings).map((s) => ({
      ...s,
      abbreviation: s.abbreviation.toLowerCase(),
    }));
    expect(playsSystem(DRAGONBANE_CREATURES, lower)).toBe(true);
    expect(playsSystem(DRAGONBANE_CREATURES, lower.slice(1))).toBe(false);
  });
});
