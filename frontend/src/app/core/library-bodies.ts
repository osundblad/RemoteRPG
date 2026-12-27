import { isHitLocationsForm } from './generator';
import { hitLocationTableFromYaml } from './hit-location-yaml';
import { tableNamed } from './hit-tables';
import { CampaignTableProject, HitLocationTable, HitPoints } from './models';
import { MAX_TABLES } from './rules-limits';

/**
 * The hit location tables the campaign's table projects hold, for it to copy (Campaign › Hit points), and for the
 * creatures that name one to bring along: a campaign copies a table and keeps its copy, which the project's later
 * changes leave as it is.
 */

/** A hit location table of a linked table project: the table its form holds, and where it is. */
export interface LibraryBody {
  projectId: string;
  /** The project's name. */
  project: string;
  /** The form's name, with its extension. */
  form: string;
  table: HitLocationTable;
}

/** The most characters of a form that is read for its table; a full table with comments has a few thousand. */
export const MAX_FORM_TEXT = 20_000;

/** The table a form holds; null when it holds none, or none that can be taken whole. */
function tableOf(name: string, content: string): HitLocationTable | null {
  if (content.length > MAX_FORM_TEXT || !isHitLocationsForm(name, content)) {
    return null;
  }
  try {
    const read = hitLocationTableFromYaml(content);
    return read.ok && !read.ignored.length ? read.table : null;
  } catch {
    return null; // one form that cannot be read leaves the others as they are
  }
}

/**
 * The hit location tables of the projects, in their order and each project's forms' order: those whose text a campaign
 * can take whole (a form that would lose a part of its table when read is left out, as it would be copied wrong).
 */
export function libraryBodies(projects: readonly CampaignTableProject[]): LibraryBody[] {
  return projects.flatMap((project) =>
    project.name === null
      ? []
      : project.forms.flatMap((form) => {
          const table = tableOf(form.name, form.content);
          return table
            ? [{ projectId: project.id, project: project.name!, form: form.name, table }]
            : [];
        }),
  );
}

/** The first of the bodies with this name (ignoring case and spaces around it); null when there is none. */
export function bodyNamed(bodies: readonly LibraryBody[], name: string): LibraryBody | null {
  const key = name.trim().toLowerCase();
  return (key && bodies.find((b) => b.table.name.trim().toLowerCase() === key)) || null;
}

/** What creatures that name hit location tables bring along: see {@link bodiesFor}. */
export interface BodiesToBring {
  /** The bodies to copy into the campaign, one per name, in the order the names came. */
  bring: LibraryBody[];
  /** Names the campaign has no table of and no project has a body of: their creatures use the first table. */
  none: string[];
  /** Names a project has a body of, left out as the campaign would have more tables than it may. */
  full: string[];
}

/**
 * The bodies creatures naming these tables bring along: for each name the campaign has no table of (ignoring case),
 * the first body of that name, while the campaign has room for it. A name the campaign has a table of brings nothing,
 * whatever that table holds: the campaign's own is used.
 */
export function bodiesFor(
  names: readonly string[],
  hitPoints: HitPoints,
  bodies: readonly LibraryBody[],
): BodiesToBring {
  const result: BodiesToBring = { bring: [], none: [], full: [] };
  const seen = new Set<string>();
  let room = MAX_TABLES - hitPoints.tables.length;
  for (const raw of names) {
    const name = raw.trim();
    const key = name.toLowerCase();
    if (!name || seen.has(key) || tableNamed(hitPoints, name)) {
      continue;
    }
    seen.add(key);
    const body = bodyNamed(bodies, name);
    if (!body) {
      result.none.push(name);
    } else if (room > 0) {
      result.bring.push(body);
      room--;
    } else {
      result.full.push(body.table.name);
    }
  }
  return result;
}

/**
 * A body as the campaign gets it: without ids, as the server gives them; its Total HP box only when the campaign
 * tracks Total HP, as the campaign's own tables have it.
 */
export function campaignCopy(table: HitLocationTable, hitPoints: HitPoints): HitLocationTable {
  return {
    ...table,
    id: null,
    name: table.name.trim(),
    locations: table.locations.map((l) => ({ ...l, id: null })),
    totalBox: hitPoints.totalHpUsed ? (table.totalBox ?? null) : null,
  };
}

/**
 * What a notice says of the bodies brought: "with the hit location table Kentaurer (from Drakar & Demoner)", or
 * "with the hit location tables Kentaurer and Serpent (from Drakar & Demoner)"; empty for none.
 */
export function broughtText(bodies: readonly LibraryBody[]): string {
  if (!bodies.length) {
    return '';
  }
  const names = bodies.map((b) => b.table.name.trim());
  const list =
    names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
  const projects = [...new Set(bodies.map((b) => b.project))].join(', ');
  return `with the hit location table${names.length === 1 ? '' : 's'} ${list} (from ${projects})`;
}
