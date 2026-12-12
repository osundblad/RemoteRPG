import krokodil from '../../../../../systems/Drakar & Demoner/monsters/krokodil.yaml' with {
  loader: 'text',
};
import kultist from '../../../../../systems/Drakar & Demoner/monsters/kultist.yaml' with {
  loader: 'text',
};
import orch from '../../../../../systems/Drakar & Demoner/monsters/orch.yaml' with {
  loader: 'text',
};
import elitvakt from '../../../../../systems/Drakar & Demoner/monsters/reptilman elitvakt.yaml' with {
  loader: 'text',
};
import vakt from '../../../../../systems/Drakar & Demoner/monsters/reptilman vakt.yaml' with {
  loader: 'text',
};
import sraka from '../../../../../systems/Drakar & Demoner/monsters/sraka.yaml' with {
  loader: 'text',
};
import { CampaignStat } from '../../core/models';

/** A game system's creatures that come with RemoteRPG: the system's name, the stats it has, and its sheet files. */
export interface BundledCreatures {
  system: string;
  /** The stats' abbreviations a campaign has when it plays the system. */
  stats: readonly string[];
  files: readonly { name: string; text: string }[];
}

/** The monsters of {@code systems/Drakar & Demoner/monsters}, as sheet files. */
export const DRAGONBANE_CREATURES: BundledCreatures = {
  system: 'Drakar & Demoner',
  stats: ['STY', 'SMI', 'FYS', 'STO', 'INT', 'PSY', 'KAR'],
  files: [
    { name: 'krokodil.yaml', text: krokodil },
    { name: 'kultist.yaml', text: kultist },
    { name: 'orch.yaml', text: orch },
    { name: 'reptilman elitvakt.yaml', text: elitvakt },
    { name: 'reptilman vakt.yaml', text: vakt },
    { name: 'sraka.yaml', text: sraka },
  ],
};

/** Whether a campaign plays the system: it has every one of the system's stats (ignoring case). */
export function playsSystem(bundled: BundledCreatures, stats: readonly CampaignStat[]): boolean {
  const have = new Set(stats.map((s) => s.abbreviation.trim().toLowerCase()));
  return bundled.stats.every((s) => have.has(s.toLowerCase()));
}
