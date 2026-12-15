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
import fyrbentaKraldjur from '../../../../../systems/Drakar & Demoner/tables/forms/Fyrbenta kräldjur.yaml' with {
  loader: 'text',
};
import { LibraryBody, libraryBodies } from '../../core/library-bodies';
import { CampaignStat } from '../../core/models';

/**
 * A game system's creatures that come with RemoteRPG: the system's name, the stats it has, its sheet files, and the
 * hit location tables they name that the system's campaign settings leave out, as forms of its table project.
 */
export interface BundledCreatures {
  system: string;
  /** The stats' abbreviations a campaign has when it plays the system. */
  stats: readonly string[];
  files: readonly { name: string; text: string }[];
  /** Forms whose first line is {@code type: Hit locations}: the campaign gets those it lacks with the creatures. */
  bodies: readonly { name: string; text: string }[];
}

/**
 * The monsters of {@code systems/Drakar & Demoner/monsters}, as sheet files, and the hit location table of the
 * crocodile's body, from {@code systems/Drakar & Demoner/tables/forms}.
 */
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
  bodies: [{ name: 'Fyrbenta kräldjur.yaml', text: fyrbentaKraldjur }],
};

/** The bundled creatures' hit location tables read, by system, once each. */
const readBodies = new Map<BundledCreatures, LibraryBody[]>();

/**
 * The hit location tables that come with the system's creatures, as a table project of the system's name holds them
 * (with no id, as it is none): what creatures naming one bring along to a campaign that lacks it.
 */
export function bundledBodies(bundled: BundledCreatures): LibraryBody[] {
  let bodies = readBodies.get(bundled);
  if (!bodies) {
    bodies = libraryBodies([
      {
        id: '',
        name: bundled.system,
        tables: [],
        forms: bundled.bodies.map((b) => ({ name: b.name, content: b.text })),
      },
    ]);
    readBodies.set(bundled, bodies);
  }
  return bodies;
}

/** Whether a campaign plays the system: it has every one of the system's stats (ignoring case). */
export function playsSystem(bundled: BundledCreatures, stats: readonly CampaignStat[]): boolean {
  const have = new Set(stats.map((s) => s.abbreviation.trim().toLowerCase()));
  return bundled.stats.every((s) => have.has(s.toLowerCase()));
}
