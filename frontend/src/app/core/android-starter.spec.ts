import { describe, expect, it } from 'vitest';
import { zip } from '../objects/zip-writer';
import { ANDROID_VERSIONS, androidStarterProject, ATTRS, starterFolder } from './android-starter';
import { readZip } from './gear-files';
import { column, part, row } from './sheet-layout';
import { layoutsFromFile } from './sheet-layout-templates';
import { sheetLayoutFromXml, sheetLayoutToXml } from './sheet-layout-xml';

const catalog = {
  stats: [{ id: 's', name: 'Strength', abbreviation: 'STR' }],
  skills: [{ id: 'g', name: 'Combat', group: true }],
};
const full = column(
  [
    row([part('stats', { id: 's', columns: 2 }), part('skills:Combat', { id: 'c' })], {
      id: 'r',
      title: 'Body',
    }),
  ],
  {
    id: 'sheet',
  },
);
const panel = column([part('hp', { id: 'h' })], { id: 'p' });

describe('the Android Studio starter project', () => {
  it('holds a small Android project with the two layouts, in a folder named after the campaign', () => {
    const files = androidStarterProject('Tomb of Annihilation!', catalog, full, panel);
    const root = 'Tomb-of-Annihilation-sheet-design';
    expect(starterFolder('Tomb of Annihilation!')).toBe(root);
    expect(files.map((f) => f.path)).toEqual([
      `${root}/README.md`,
      `${root}/settings.gradle.kts`,
      `${root}/build.gradle.kts`,
      `${root}/gradle.properties`,
      `${root}/gradle/wrapper/gradle-wrapper.properties`,
      `${root}/app/build.gradle.kts`,
      `${root}/app/src/main/AndroidManifest.xml`,
      `${root}/app/src/main/java/rrpg/sheet/Box.java`,
      `${root}/app/src/main/java/rrpg/sheet/Part.java`,
      `${root}/app/src/main/res/values/attrs.xml`,
      `${root}/app/src/main/res/values/styles.xml`,
      `${root}/app/src/main/res/layout/sheet_full.xml`,
      `${root}/app/src/main/res/layout/sheet_panel.xml`,
    ]);
    const text = (path: string) =>
      new TextDecoder().decode(files.find((f) => f.path.endsWith(path))!.data);
    expect(text('build.gradle.kts')).toContain(`version "${ANDROID_VERSIONS.androidGradlePlugin}"`);
    expect(text('app/build.gradle.kts')).toContain(`compileSdk = ${ANDROID_VERSIONS.compileSdk}`);
    expect(text('gradle-wrapper.properties')).toContain(
      `gradle-${ANDROID_VERSIONS.gradle}-bin.zip`,
    );
    expect(text('sheet_full.xml')).toBe(sheetLayoutToXml(full, 'full'));
    expect(text('sheet_panel.xml')).toBe(sheetLayoutToXml(panel, 'panel'));
    expect(text('README.md')).toContain('- `skills:Combat` (Combat)');
    expect(text('README.md')).toContain('- `stat:STR` (STR)');
    // The Java classes read the attributes the layouts use.
    expect(text('Part.java')).toContain('R.styleable.Part_part');
    expect(text('Box.java')).toContain('R.styleable.Box_title');
  });

  it("declares every app: attribute the layouts use, so Android Studio's Attributes panel offers them", () => {
    const xml = sheetLayoutToXml(
      column(
        [
          row([part('stats', { columns: 2, order: ['STR'], hideTitle: true })], {
            title: 'T',
            frame: 'line',
            gap: 'small',
            align: 'end',
            wrap: false,
          }),
        ],
        { id: 'sheet' },
      ),
      'full',
    );
    const used = new Set([...xml.matchAll(/app:(\w+)=/g)].map((m) => m[1]));
    const declared = new Set([...ATTRS.matchAll(/<attr name="(\w+)"/g)].map((m) => m[1]));
    expect([...used].filter((a) => !declared.has(a))).toEqual([]);
    expect(used.size).toBeGreaterThanOrEqual(10);
  });

  it("gives the panel the full sheet's layout while it has none of its own, and comes back from a ZIP of it", async () => {
    const files = androidStarterProject('Tomb', catalog, full, null);
    const panelXml = new TextDecoder().decode(
      files.find((f) => f.path.endsWith('sheet_panel.xml'))!.data,
    );
    const read = sheetLayoutFromXml(panelXml, { groups: ['Combat'], stats: ['STR'] }, []);
    expect(read.ok && read.view).toBe('panel');
    expect(read.ok && read.layout).toEqual(full);

    const bytes = zip(files);
    expect([...(await readZip(bytes)).keys()]).toHaveLength(files.length);
    const back = await layoutsFromFile('Tomb-sheet-design.zip', bytes, {
      groups: ['Combat'],
      stats: ['STR'],
    });
    expect(back).toEqual({ ok: true, layouts: { layout: full, panelLayout: full }, ignored: [] });
  });
});
