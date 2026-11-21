import dragonbaneRules from '../../../../systems/Drakar & Demoner/campaign settings.yaml' with {
  loader: 'text',
};
import dndRules from '../../../../systems/Dungeons & Dragons/campaign settings.yaml' with {
  loader: 'text',
};
import runequestRules from '../../../../systems/RuneQuest/campaign settings.yaml' with {
  loader: 'text',
};
import { describe, expect, it } from 'vitest';
import { campaignSettingsFromYaml } from './campaign-settings-yaml';
import { SheetLayout } from './models';
import { zip } from '../objects/zip-writer';
import { column, effectiveLayout, part, placedParts, SheetCatalog } from './sheet-layout';
import {
  layoutsFromFile,
  layoutsFromText,
  SHEET_LAYOUT_TEMPLATES,
  SYSTEM_TEMPLATE_FILES,
} from './sheet-layout-templates';
import { sheetLayoutToXml } from './sheet-layout-xml';
import { LayoutFileNames } from './sheet-layout-yaml';

const RULES: Record<string, string> = {
  'Drakar & Demoner': dragonbaneRules,
  'Dungeons & Dragons': dndRules,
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
    expect(layoutsFromText('- a list', names, [])).toBeNull();
    expect(layoutsFromText(': not yaml: [', names, [])).toBeNull();
  });

  it('read the layouts of an Android layout file, a ZIP of them, or a YAML file', async () => {
    const names = { groups: [], stats: ['STR'] };
    const bytes = (text: string) => new TextEncoder().encode(text);
    const full = column([part('stats', { id: 's' })], { id: 'sheet' });
    const panel = column([part('hp', { id: 'h' })], { id: 'p' });

    expect(await layoutsFromFile('a.xml', bytes(sheetLayoutToXml(panel, 'panel')), names)).toEqual({
      ok: true,
      layouts: { panelLayout: panel },
      ignored: [],
    });
    // Without app:sheetView, the file's name says which it is.
    const plain = sheetLayoutToXml(full, 'full').replace(' app:sheetView="full"', '');
    expect(await layoutsFromFile('sheet_panel.xml', bytes(plain), names)).toMatchObject({
      layouts: { panelLayout: full },
    });
    expect(await layoutsFromFile('mine.xml', bytes(plain), names)).toMatchObject({
      layouts: { layout: full },
    });

    const archive = zip([
      { path: 'res/layout/sheet_full.xml', data: bytes(sheetLayoutToXml(full, 'full')) },
      { path: 'res/layout/sheet_panel.xml', data: bytes(sheetLayoutToXml(panel, 'panel')) },
      { path: 'res/values/attrs.xml', data: bytes('<resources/>') },
    ]);
    expect(await layoutsFromFile('x.zip', archive, names)).toEqual({
      ok: true,
      layouts: { layout: full, panelLayout: panel },
      ignored: [],
    });
    expect(
      await layoutsFromFile('y.zip', zip([{ path: 'a.txt', data: bytes('hi') }]), names),
    ).toEqual({
      ok: false,
      problem: 'y.zip has no sheet layout (sheet_full.xml or sheet_panel.xml).',
    });
    const broken = zip([{ path: 'sheet_full.xml', data: bytes('<LinearLayout') }]);
    expect(await layoutsFromFile('z.zip', broken, names)).toMatchObject({ ok: false });

    expect(
      await layoutsFromFile('l.yaml', bytes('sheet layout:\n  - stats\n'), names),
    ).toMatchObject({
      ok: true,
      layouts: { layout: { children: [{ part: 'stats' }] } },
    });
    expect(
      await layoutsFromFile('r.yaml', bytes('version: 2\nsheet layout:\n  - stats\n'), names),
    ).toEqual({
      ok: false,
      problem: 'r.yaml has no sheet layout.',
    });
  });
});
