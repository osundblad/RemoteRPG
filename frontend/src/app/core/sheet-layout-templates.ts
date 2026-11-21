import dragonbane from '../../../../systems/Drakar & Demoner/sheet layout.yaml' with {
  loader: 'text',
};
import dnd from '../../../../systems/Dungeons & Dragons/sheet layout.yaml' with { loader: 'text' };
import runequest from '../../../../systems/RuneQuest/sheet layout.yaml' with { loader: 'text' };
import { parse } from 'yaml';
import { RULES_FILE_VERSION } from './campaign-settings-yaml';
import { SheetLayout, SheetLayouts } from './models';
import { column, DEFAULT_LAYOUT, part, row } from './sheet-layout';
import { readZip } from './gear-files';
import { LayoutView, sheetLayoutFromXml } from './sheet-layout-xml';
import { LayoutFileNames, sheetLayoutFromFile } from './sheet-layout-yaml';

/**
 * A layout to start from in the sheet designer: for any campaign, or for a game system (with the names of its
 * {@code campaign settings.yaml}). It gives the full sheet's layout, the panel's, or both; a layout it does not give is
 * left as it is.
 */
export interface SheetLayoutTemplate {
  key: string;
  name: string;
  /** The game system it is written for, if any. */
  system?: string;
  /** Its layouts read against the campaign's names: what does not match is left out and named in {@code ignored}. */
  read(names: LayoutFileNames, ignored: string[]): Partial<SheetLayouts>;
}

/** The layouts of a layout file, or of a whole rules file: its {@code sheet layout} and {@code sheet panel layout}. */
export function layoutsFromText(
  text: string,
  names: LayoutFileNames,
  ignored: string[],
): Partial<SheetLayouts> | null {
  let file: unknown;
  try {
    file = parse(text);
  } catch {
    return null;
  }
  if (typeof file !== 'object' || file === null || Array.isArray(file)) {
    return null;
  }
  const record = file as Record<string, unknown>;
  const version = record['version'];
  if (
    (version !== undefined && !(typeof version === 'number' && version <= RULES_FILE_VERSION)) ||
    (!('sheet layout' in record) && !('sheet panel layout' in record))
  ) {
    return null;
  }
  return {
    ...('sheet layout' in record
      ? { layout: sheetLayoutFromFile(record['sheet layout'], names, ignored) }
      : {}),
    ...('sheet panel layout' in record
      ? { panelLayout: sheetLayoutFromFile(record['sheet panel layout'], names, ignored) }
      : {}),
  };
}

function fromFile(key: string, name: string, system: string, text: string): SheetLayoutTemplate {
  return {
    key,
    name,
    system,
    read: (names, ignored) => layoutsFromText(text, names, ignored) ?? {},
  };
}

function fixed(
  key: string,
  name: string,
  layouts: () => Partial<SheetLayouts>,
): SheetLayoutTemplate {
  return { key, name, read: () => layouts() };
}

/** The game systems' layout files, as bundled from systems/. */
export const SYSTEM_TEMPLATE_FILES: Record<string, string> = {
  'Drakar & Demoner': dragonbane,
  'Dungeons & Dragons': dnd,
  RuneQuest: runequest,
};

/** The templates the designer offers: for any campaign first, then for each game system. */
export const SHEET_LAYOUT_TEMPLATES: readonly SheetLayoutTemplate[] = [
  fixed('classic', 'Classic: the sections one below the other', () => ({
    layout: structuredClone(DEFAULT_LAYOUT),
  })),
  fixed('two-columns', 'Two columns', () => ({
    layout: column([
      part('description'),
      row([
        column([part('stats', { columns: 2 }), part('skills')]),
        column([part('hp'), part('weapons'), part('gear')], { weight: 2 }),
      ]),
    ]) satisfies SheetLayout,
  })),
  fixed('compact-panel', 'Compact panel: stats, hit points and weapons', () => ({
    panelLayout: column([part('stats', { columns: 4 }), row([part('hp'), part('weapons')])]),
  })),
  ...Object.entries(SYSTEM_TEMPLATE_FILES).map(([system, text]) =>
    fromFile(`system:${system}`, system, system, text),
  ),
];

/** A layout file read: the layouts it gives (each only when it gives it), or why it gives none. */
export type LayoutFileRead =
  { ok: true; layouts: Partial<SheetLayouts>; ignored: string[] } | { ok: false; problem: string };

/**
 * Reads a layout file of any of the kinds the designer takes: an Android layout file (the full sheet's or the
 * panel's, as its {@code app:sheetView} says, else as its name does: one with "panel" in it is the panel's), a ZIP of
 * them (the designer's download, or an Android Studio project with them in res/layout), or a YAML layout or rules
 * file. What cannot be used is named in {@code ignored}, with the file it was in when there are several.
 */
export async function layoutsFromFile(
  name: string,
  bytes: Uint8Array,
  names: LayoutFileNames,
): Promise<LayoutFileRead> {
  const ignored: string[] = [];
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    let entries: Map<string, string>;
    try {
      entries = await readZip(bytes);
    } catch {
      return { ok: false, problem: `${name} is no ZIP archive that can be read.` };
    }
    const layouts: Partial<SheetLayouts> = {};
    for (const [path, text] of entries) {
      const file = path.split('/').pop() ?? path;
      if (!file.toLowerCase().endsWith('.xml') || !/sheet/i.test(file)) {
        continue;
      }
      const read = xmlLayouts(file, text, names, ignored);
      if (!read.ok) {
        return { ok: false, problem: `${file}: ${read.problem}` };
      }
      Object.assign(layouts, read.layouts);
    }
    return Object.keys(layouts).length
      ? { ok: true, layouts, ignored }
      : { ok: false, problem: `${name} has no sheet layout (sheet_full.xml or sheet_panel.xml).` };
  }
  const text = new TextDecoder().decode(bytes);
  if (text.trimStart().startsWith('<')) {
    const read = xmlLayouts(name, text, names, ignored);
    return read.ok ? { ok: true, layouts: read.layouts, ignored } : read;
  }
  const layouts = layoutsFromText(text, names, ignored);
  return layouts
    ? { ok: true, layouts, ignored }
    : { ok: false, problem: `${name} has no sheet layout.` };
}

function xmlLayouts(
  file: string,
  text: string,
  names: LayoutFileNames,
  ignored: string[],
): { ok: true; layouts: Partial<SheetLayouts> } | { ok: false; problem: string } {
  const read = sheetLayoutFromXml(text, names, ignored);
  if (!read.ok) {
    return read;
  }
  const view: LayoutView = read.view ?? (/panel/i.test(file) ? 'panel' : 'full');
  return {
    ok: true,
    layouts: view === 'panel' ? { panelLayout: read.layout } : { layout: read.layout },
  };
}
