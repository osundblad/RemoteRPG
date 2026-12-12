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
import { describe, expect, it } from 'vitest';
import { campaignSettingsFromYaml } from '../../core/campaign-settings-yaml';
import { CampaignStat } from '../../core/models';
import { sheetFromYaml } from '../../core/sheet-yaml';
import { STATE_ICONS } from '../../ui/icons';
import { DRAGONBANE_CREATURES, playsSystem } from './bundled-creatures';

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
