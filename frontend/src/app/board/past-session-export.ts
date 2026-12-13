import { PastFight, PastFightLine, PastSession, PastSessionLog, Roll } from '../core/models';
import { safeFileName } from '../core/download';
import { clockTime, dayName } from '../core/session-times';
import { outcomeOf } from './panels/dice-panel';

/** What a past session's log shows, or a copy of it holds. */
export interface LogView {
  /** Hidden rolls (the GM's choice, off for exports by default) and the lines only the GM may know. */
  includeHidden: boolean;
  /** Whether fights are named by their maps when the players cannot see those now: in the GM's dialog, not in exports. */
  nameHiddenMaps: boolean;
}

/** The players' view, as exports have it unless the GM asks for the hidden rolls too. */
export const PLAYERS_VIEW: LogView = { includeHidden: false, nameHiddenMaps: false };

/** One entry of a past session's log, in time order: a roll, or a fight with its lines and the rolls made in it. */
export type LogEntry =
  | { kind: 'roll'; at: string; roll: Roll }
  | { kind: 'fight'; at: string; fight: PastFight; heading: string; entries: FightEntry[] };

/** In a fight: one of its lines, or a roll made while it went on. */
export type FightEntry =
  { kind: 'line'; at: string; line: PastFightLine } | { kind: 'roll'; at: string; roll: Roll };

/** When a past session was, for its row: "Sun 20 Dec, 19:02–22:40", or its planned start when nothing happened. */
export function sessionWhen(session: PastSession, now: Date, zone: string): string {
  const first = new Date(session.firstAt ?? session.start);
  const day = dayName(first, zone, now);
  const from = clockTime(first, zone);
  const to = session.firstAt && session.lastAt ? clockTime(new Date(session.lastAt), zone) : from;
  return from === to ? `${day}, ${from}` : `${day}, ${from}–${to}`;
}

/** A count for a person: "1 roll", "84 rolls". */
export function counted(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** A past session's row: "Sun 20 Dec, 19:02–22:40 · 84 rolls · 2 fights", or "Sun 20 Dec, 19:00 · no rolls". */
export function sessionRow(session: PastSession, now: Date, zone: string): string {
  const parts = [sessionWhen(session, now, zone)];
  parts.push(session.rolls ? counted(session.rolls, 'roll') : 'no rolls');
  if (session.fights) {
    parts.push(counted(session.fights, 'fight'));
  }
  return parts.join(' · ');
}

/** What a recap of the session is called at first: "Recap of Sun 20 Dec". */
export function recapTitle(session: PastSession, now: Date, zone: string): string {
  return `Recap of ${dayName(new Date(session.start), zone, now)}`;
}

/** A fight's heading: "Fight on Crypt level 1 · rounds 1–4", the map named only as the view allows. */
export function fightHeading(
  fight: PastFight,
  lines: readonly PastFightLine[],
  view: LogView,
): string {
  const named = fight.mapName && (fight.mapShown || view.nameHiddenMaps);
  const rounds = lines.map((l) => l.round);
  const low = Math.min(...rounds);
  const high = Math.max(...rounds);
  const span = !rounds.length ? '' : low === high ? ` · round ${low}` : ` · rounds ${low}–${high}`;
  return `${named ? `Fight on ${fight.mapName}` : 'Fight'}${span}`;
}

/** When a fight ended, for what of the log falls in it: its end, or else its last line (or its start). */
function fightEnd(fight: PastFight): string {
  return fight.endedAt ?? fight.lines.at(-1)?.at ?? fight.startedAt;
}

/**
 * A past session's log as the view shows it, in time order: rolls, and fights with their lines and the rolls made
 * while each went on.
 */
export function logEntries(log: PastSessionLog, view: LogView): LogEntry[] {
  const rolls = log.rolls.filter((r) => view.includeHidden || !r.hidden);
  const fights = [...log.fights].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  const entries: LogEntry[] = [];
  const inFight = new Set<string>();
  for (const fight of fights) {
    const lines = fight.lines.filter((l) => view.includeHidden || !l.gmOnly);
    const end = fightEnd(fight);
    const during = rolls.filter(
      (r) => r.at >= fight.startedAt && r.at <= end && !inFight.has(r.id),
    );
    during.forEach((r) => inFight.add(r.id));
    const fightEntries: FightEntry[] = [
      ...lines.map((line) => ({ kind: 'line' as const, at: line.at, line })),
      ...during.map((roll) => ({ kind: 'roll' as const, at: roll.at, roll })),
    ].sort((a, b) => a.at.localeCompare(b.at));
    if (lines.length || during.length || view.includeHidden) {
      entries.push({
        kind: 'fight',
        at: fight.startedAt,
        fight,
        heading: fightHeading(fight, lines, view),
        entries: fightEntries,
      });
    }
  }
  rolls
    .filter((r) => !inFight.has(r.id))
    .forEach((roll) => entries.push({ kind: 'roll', at: roll.at, roll }));
  return entries.sort((a, b) => a.at.localeCompare(b.at));
}

/** How many rolls and fights an export of the log holds. */
export function exportCounts(entries: readonly LogEntry[]): { rolls: number; fights: number } {
  let rolls = 0;
  let fights = 0;
  for (const entry of entries) {
    if (entry.kind === 'roll') {
      rolls++;
    } else {
      fights++;
      rolls += entry.entries.filter((e) => e.kind === 'roll').length;
    }
  }
  return { rolls, fights };
}

/**
 * A roll as a line of text: "Alice: Hit location of Orc: d20 = 14", for all PCs "GM: d20 = Brom 12, Vasana 7"; a line
 * that is no roll as "Gwen: Vasana · Bennies 2 → 3", with "(taken back)" once it was.
 */
export function rollText(roll: Roll): string {
  if (roll.note) {
    return `${roll.name}: ${roll.note}${roll.undone ? ' (taken back)' : ''}`;
  }
  const label = roll.label ? `${roll.label}: ` : '';
  const outcome = roll.pcs?.length
    ? roll.pcs.map((pc) => `${pc.name} ${pc.results.map(outcomeOf).join(', ')}`).join(', ')
    : roll.results.map(outcomeOf).join(', ');
  return `${roll.name}: ${label}${roll.notation} = ${outcome}${roll.hidden ? ' (hidden)' : ''}`;
}

/**
 * A past session's log as Markdown, for Discord or notes: a heading with the campaign, the session and its note, then
 * each entry as a bullet with its time, a fight's lines and rolls under it.
 */
export function logMarkdown(
  campaign: string,
  session: PastSession,
  entries: readonly LogEntry[],
  now: Date,
  zone: string,
): string {
  const time = (at: string) => clockTime(new Date(at), zone);
  const title = [campaign.trim(), sessionWhen(session, now, zone), session.note?.trim()]
    .filter((part) => !!part)
    .join(' · ');
  const lines = [`## ${title}`, ''];
  for (const entry of entries) {
    if (entry.kind === 'roll') {
      lines.push(`- ${time(entry.at)} ${rollText(entry.roll)}`);
    } else {
      lines.push(`- ${time(entry.at)} **${entry.heading}**`);
      for (const e of entry.entries) {
        lines.push(`  - ${time(e.at)} ${e.kind === 'roll' ? rollText(e.roll) : e.line.text}`);
      }
    }
  }
  if (!entries.length) {
    lines.push('Nothing was rolled.');
  }
  return lines.join('\n') + '\n';
}

/** The name of a session's downloaded log: the campaign and the day, "The Haunted Keep 2026-12-20.md". */
export function logFileName(campaign: string, session: PastSession, zone: string): string {
  const day = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(session.firstAt ?? session.start));
  return `${safeFileName(campaign, 'Campaign')} ${day}.md`;
}
