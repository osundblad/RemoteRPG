import dragonbane from '../../../../systems/Drakar & Demoner/sheet layout.yaml' with {
  loader: 'text',
};
import dnd from '../../../../systems/Dungeons & Dragons/sheet layout.yaml' with { loader: 'text' };
import runequest from '../../../../systems/RuneQuest/sheet layout.yaml' with { loader: 'text' };
import { parse } from 'yaml';
import { RULES_FILE_VERSION } from './campaign-settings-yaml';
import { SheetLayout, SheetLayouts } from './models';
import { column, DEFAULT_LAYOUT, part, row } from './sheet-layout';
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
