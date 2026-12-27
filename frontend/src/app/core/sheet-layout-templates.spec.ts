import dragonbaneRules from '../../../../systems/Drakar & Demoner/campaign settings.yaml' with {
  loader: 'text',
};
import dndRules from '../../../../systems/Dungeons & Dragons 5E/campaign settings.yaml' with {
  loader: 'text',
};
import runequestRules from '../../../../systems/RuneQuest/campaign settings.yaml' with {
  loader: 'text',
};
import { describe, expect, it } from 'vitest';
import { campaignSettingsFromYaml, RULES_FILE_VERSION } from './campaign-settings-yaml';
import { SheetLayout } from './models';
import { effectiveLayout, placedParts, SheetCatalog } from './sheet-layout';
import {
  layoutFileProblem,
  layoutsFromText,
  SHEET_LAYOUT_TEMPLATES,
  SYSTEM_TEMPLATE_FILES,
} from './sheet-layout-templates';
import { LayoutFileNames } from './sheet-layout-yaml';

const RULES: Record<string, string> = {
  'Drakar & Demoner': dragonbaneRules,
  'Dungeons & Dragons 5E': dndRules,
  RuneQuest: runequestRules,
};

/** The campaign a system's rules file makes, as far as the layouts refer to it. */
function campaignOf(system: string): { names: LayoutFileNames; catalog: SheetCatalog } {
  const read = campaignSettingsFromYaml(RULES[system], [
    'stunned',
    'prone',
    'blind',
    'paralyzed',
    'disarmed',
    'off-balance',
    'dead',
  ]);
  if (!read.ok) {
    throw new Error(`${system}: ${read.problems.join(' ')}`);
  }
  const stats = read.stats.map((s, i) => ({ ...s, id: `s${i}` }));
  return {
    names: {
      groups: read.skills.filter((s) => s.group).map((s) => s.name),
      stats: stats.map((s) => s.abbreviation),
    },
    catalog: {
      stats,
      skills: read.skills,
      derivedValues: read.derivedValues,
      hitPoints: read.hitPoints,
      fields: read.fields,
      resources: read.resources,
    },
  };
}

describe('sheet layout templates', () => {
  it("has a layout file for every system, each written for the system's own rules file", () => {
    expect(Object.keys(SYSTEM_TEMPLATE_FILES).sort()).toEqual(Object.keys(RULES).sort());
    for (const system of Object.keys(SYSTEM_TEMPLATE_FILES)) {
      const { names, catalog } = campaignOf(system);
      const ignored: string[] = [];
      const template = SHEET_LAYOUT_TEMPLATES.find((t) => t.system === system)!;
      const layouts = template.read(names, ignored);

      expect(ignored, system).toEqual([]);
      for (const layout of [layouts.layout, layouts.panelLayout]) {
        expect(layout, system).toBeTruthy();
        // Nothing in it is left out when drawn for the system's campaign.
        const drawn = effectiveLayout(layout as SheetLayout, catalog, { complete: false });
        expect(placedParts(drawn), system).toEqual(placedParts(layout as SheetLayout));
      }
    }
  });

  it('has templates for any campaign, giving the full sheet, the panel or both', () => {
    const generic = SHEET_LAYOUT_TEMPLATES.filter((t) => !t.system);
    expect(generic.map((t) => t.key)).toEqual(['classic', 'two-columns', 'compact-panel']);
    const names = { groups: [], stats: [] };
    expect(Object.keys(generic[0].read(names, []))).toEqual(['layout']);
    expect(placedParts(generic[1].read(names, []).layout!)).toEqual([
      'description',
      'stats',
      'skills',
      'hp',
      'weapons',
      'gear',
    ]);
    expect(Object.keys(generic[2].read(names, []))).toEqual(['panelLayout']);
  });

  it('reads the layouts of a layout file or a rules file, and only what each gives', () => {
    const names = { groups: [], stats: ['STR'] };
    expect(layoutsFromText('sheet panel layout:\n  - stats\n', names, [])).toMatchObject({
      panelLayout: { kind: 'box', children: [{ part: 'stats' }] },
    });
    expect(
      Object.keys(layoutsFromText('stats:\n  STR: Strength\nsheet layout:\n  - hp\n', names, [])!),
    ).toEqual(['layout']);
    expect(layoutsFromText('stats:\n  STR: Strength\n', names, [])).toBeNull();
    const ignored: string[] = [];
    layoutsFromText(
      `sheet layout:\n  - ? "stats${' '.repeat(200)}"\n    : {x: 1}\n  - hp\n`,
      names,
      ignored,
    );
    expect(ignored[0]).toBe('stats (a name has at most 100 characters)');
    expect(layoutsFromText('- a list', names, [])).toBeNull();
    expect(layoutsFromText(': not yaml: [', names, [])).toBeNull();
  });

  it('says why a file has no layouts to take', () => {
    expect(layoutFileProblem(': not yaml: [')).toBe('unreadable');
    expect(layoutFileProblem('- a list')).toBe('unreadable');
    expect(layoutFileProblem('version: one\nsheet layout:\n  - hp\n')).toBe('unreadable');
    expect(layoutFileProblem(`version: ${RULES_FILE_VERSION + 1}\nsheet layout:\n  - hp\n`)).toBe(
      'newer',
    );
    expect(layoutFileProblem('stats:\n  STR: Strength\n')).toBe('none');
    expect(layoutFileProblem(`version: ${RULES_FILE_VERSION}\nsheet layout:\n  - hp\n`)).toBeNull();
  });
});
