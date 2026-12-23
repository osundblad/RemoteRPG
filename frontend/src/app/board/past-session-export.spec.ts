import { describe, expect, it } from 'vitest';
import { PastFight, PastSession, PastSessionLog, Roll } from '../core/models';
import {
  exportCounts,
  fightHeading,
  logEntries,
  logFileName,
  logMarkdown,
  PLAYERS_VIEW,
  recapTitle,
  rollText,
  sessionRow,
} from './past-session-export';

const ZONE = 'Europe/Stockholm';
const NOW = new Date('2026-12-21T12:00:00Z');

function session(changed: Partial<PastSession> = {}): PastSession {
  return {
    from: '2026-12-20T18:02:00Z',
    to: '2026-12-20T21:40:00.000001Z',
    start: '2026-12-20T18:02:00Z',
    planned: false,
    note: null,
    firstAt: '2026-12-20T18:02:00Z',
    lastAt: '2026-12-20T21:40:00Z',
    rolls: 84,
    fights: 2,
    recapId: null,
    playersStart: '2026-12-20T18:02:00Z',
    ...changed,
  };
}

function roll(id: string, at: string, changed: Partial<Roll> = {}): Roll {
  return {
    id,
    participantId: 'p1',
    name: 'Alice',
    notation: '2d6',
    results: [{ parts: [], total: 7 }],
    hidden: false,
    at,
    ...changed,
  };
}

function fight(changed: Partial<PastFight> = {}): PastFight {
  return {
    id: 'f1',
    mapName: 'Crypt level 1',
    mapShown: true,
    startedAt: '2026-12-20T19:00:00Z',
    endedAt: '2026-12-20T19:30:00Z',
    lines: [
      { at: '2026-12-20T19:00:00Z', round: 1, text: 'Round 1', gmOnly: false },
      { at: '2026-12-20T19:01:00Z', round: 1, text: 'Ghost’s turn', gmOnly: true },
      { at: '2026-12-20T19:20:00Z', round: 4, text: 'Round 4', gmOnly: false },
    ],
    ...changed,
  };
}

describe('past session export', () => {
  it('writes a session’s row: its day and hours, its rolls and fights', () => {
    expect(sessionRow(session(), NOW, ZONE)).toBe('Sun 20 Dec, 19:02–22:40 · 84 rolls · 2 fights');
    expect(sessionRow(session({ rolls: 1, fights: 0 }), NOW, ZONE)).toBe(
      'Sun 20 Dec, 19:02–22:40 · 1 roll',
    );
    // Rolled within one minute: one time, not 19:02–19:02.
    expect(sessionRow(session({ lastAt: '2026-12-20T18:02:40Z', fights: 0 }), NOW, ZONE)).toBe(
      'Sun 20 Dec, 19:02 · 84 rolls',
    );
    expect(
      sessionRow(
        session({
          planned: true,
          start: '2026-12-20T18:00:00Z',
          firstAt: null,
          lastAt: null,
          rolls: 0,
          fights: 0,
        }),
        NOW,
        ZONE,
      ),
    ).toBe('Sun 20 Dec, 19:00 · no rolls');
  });

  it('calls a recap after the day the players had its session, and names none when they saw nothing of it', () => {
    expect(recapTitle(session({ playersStart: '2026-12-20T18:00:00Z' }), NOW, ZONE)).toBe(
      'Recap of Sun 20 Dec',
    );
    // The GM's hidden rolls began the evening before the players' first roll, after midnight.
    expect(
      recapTitle(
        session({ start: '2026-12-19T22:30:00Z', playersStart: '2026-12-19T23:30:00Z' }),
        NOW,
        ZONE,
      ),
    ).toBe('Recap of Sun 20 Dec');
    expect(recapTitle(session({ playersStart: null }), NOW, ZONE)).toBe('Recap');
  });

  it('heads a fight with its map only where the view may name it, and its rounds', () => {
    const lines = fight().lines;
    expect(fightHeading(fight(), lines, PLAYERS_VIEW)).toBe('Fight on Crypt level 1 · rounds 1–4');
    expect(fightHeading(fight({ mapShown: false }), lines, PLAYERS_VIEW)).toBe(
      'Fight · rounds 1–4',
    );
    expect(
      fightHeading(fight({ mapShown: false }), lines, {
        includeHidden: true,
        nameHiddenMaps: true,
      }),
    ).toBe('Fight on Crypt level 1 · rounds 1–4');
    expect(fightHeading(fight({ mapName: null }), [lines[0]], PLAYERS_VIEW)).toBe(
      'Fight · round 1',
    );
    expect(fightHeading(fight(), [], PLAYERS_VIEW)).toBe('Fight on Crypt level 1');
  });

  describe('logEntries', () => {
    const log: PastSessionLog = {
      rolls: [
        roll('a', '2026-12-20T18:02:00Z'),
        roll('b', '2026-12-20T19:05:00Z', { name: 'GM', hidden: true }),
        roll('c', '2026-12-20T19:10:00Z'),
        roll('d', '2026-12-20T21:40:00Z'),
      ],
      fights: [fight()],
    };

    it('puts the rolls made while a fight went on under it, in time order, as the players got them', () => {
      const entries = logEntries(log, PLAYERS_VIEW);

      expect(entries.map((e) => e.kind)).toEqual(['roll', 'fight', 'roll']);
      const inFight = entries[1].kind === 'fight' ? entries[1].entries : [];
      expect(inFight.map((e) => (e.kind === 'roll' ? `roll ${e.roll.id}` : e.line.text))).toEqual([
        'Round 1',
        'roll c',
        'Round 4',
      ]);
      expect(exportCounts(entries)).toEqual({ rolls: 3, fights: 1 });
    });

    it('has the hidden rolls and the GM’s lines too when asked', () => {
      const entries = logEntries(log, { includeHidden: true, nameHiddenMaps: false });

      const inFight = entries[1].kind === 'fight' ? entries[1].entries : [];
      expect(inFight).toHaveLength(5);
      expect(exportCounts(entries)).toEqual({ rolls: 4, fights: 1 });
    });

    it('leaves out a fight the players got nothing of', () => {
      const secret = fight({ lines: [fight().lines[1]] });

      expect(logEntries({ rolls: [], fights: [secret] }, PLAYERS_VIEW)).toEqual([]);
      const during = roll('c', '2026-12-20T19:10:00Z');
      expect(logEntries({ rolls: [during], fights: [secret] }, PLAYERS_VIEW)).toEqual([
        { kind: 'roll', at: during.at, roll: during },
      ]);
    });

    it('has a fight from the first line the players got to the last, and the GM’s from start to end', () => {
      const lines = fight().lines;
      const late = fight({ lines: [{ ...lines[0], gmOnly: true }, lines[2], lines[1]] });
      late.lines[2] = { ...lines[1], at: '2026-12-20T19:25:00Z' };
      const rolls = [roll('c', '2026-12-20T19:10:00Z'), roll('e', '2026-12-20T19:28:00Z')];

      expect(
        logEntries({ rolls, fights: [late] }, PLAYERS_VIEW).map((e) => [e.kind, e.at]),
      ).toEqual([
        ['roll', '2026-12-20T19:10:00Z'],
        ['fight', '2026-12-20T19:20:00Z'],
        ['roll', '2026-12-20T19:28:00Z'],
      ]);
      const gms = logEntries(
        { rolls, fights: [late] },
        { includeHidden: true, nameHiddenMaps: true },
      );
      expect(gms.map((e) => [e.kind, e.at])).toEqual([['fight', '2026-12-20T19:00:00Z']]);
    });
  });

  it('writes a roll as a line: who, what for, the dice and what came up', () => {
    expect(
      rollText(roll('a', NOW.toISOString(), { label: 'Hit location of Orc', notation: 'd20' })),
    ).toBe('Alice: Hit location of Orc: d20 = 7');
    expect(
      rollText(
        roll('a', NOW.toISOString(), {
          name: 'GM',
          notation: 'd20',
          hidden: true,
          results: [],
          pcs: [
            { tokenId: 't1', name: 'Brom', results: [{ parts: [], total: 12 }] },
            { tokenId: 't2', name: 'Vasana', results: [{ parts: [], total: 7 }] },
          ],
        }),
      ),
    ).toBe('GM: d20 = Brom 12, Vasana 7 (hidden)');
    expect(
      rollText(roll('a', NOW.toISOString(), { name: 'Gwen', note: 'Vasana · Bennies 2 → 3' })),
    ).toBe('Gwen: Vasana · Bennies 2 → 3');
    expect(rollText(roll('a', NOW.toISOString(), { note: 'Long rest: Brom', undone: true }))).toBe(
      'Alice: Long rest: Brom (taken back)',
    );
  });

  it('writes the log as Markdown under the campaign, the session and its note', () => {
    const entries = logEntries(
      {
        rolls: [roll('a', '2026-12-20T18:02:00Z'), roll('c', '2026-12-20T19:10:00Z')],
        fights: [fight()],
      },
      PLAYERS_VIEW,
    );

    expect(
      logMarkdown('The Haunted Keep', session({ note: 'The crypt' }), entries, NOW, ZONE),
    ).toBe(
      [
        '## The Haunted Keep · Sun 20 Dec, 19:02–20:10 · The crypt',
        '',
        '- 19:02 Alice: 2d6 = 7',
        '- 20:00 **Fight on Crypt level 1 · rounds 1–4**',
        '  - 20:00 Round 1',
        '  - 20:10 Alice: 2d6 = 7',
        '  - 20:20 Round 4',
        '',
      ].join('\n'),
    );
    // Nothing in it for the readers: the GM's day of it is left out.
    expect(logMarkdown('Kryptan', session(), [], NOW, ZONE)).toBe(
      '## Kryptan\n\nNothing was rolled.\n',
    );
    expect(logMarkdown('', session(), [], NOW, ZONE)).toBe('## Log\n\nNothing was rolled.\n');
    const plan = session({ planned: true, start: '2026-12-20T18:00:00Z' });
    expect(logMarkdown('', plan, [], NOW, ZONE)).toBe(
      '## Sun 20 Dec, 19:00\n\nNothing was rolled.\n',
    );
  });

  it('names the downloaded file after the campaign and the day of what it holds', () => {
    const entries = logEntries(
      { rolls: [roll('a', '2026-12-20T18:02:00Z')], fights: [] },
      PLAYERS_VIEW,
    );
    expect(logFileName('The Haunted Keep', session(), entries, ZONE)).toBe(
      'The Haunted Keep 2026-12-20.md',
    );
    expect(logFileName('a/b: c?', session(), entries, ZONE)).toBe('a_b_ c_ 2026-12-20.md');
    expect(logFileName('', session(), entries, ZONE)).toBe('Campaign 2026-12-20.md');
    // The GM's hidden roll the evening before is not in the players' copy.
    const gms = {
      rolls: [
        roll('g', '2026-12-19T22:30:00Z', { hidden: true }),
        roll('a', '2026-12-19T23:30:00Z'),
      ],
      fights: [],
    };
    const early = session({ start: '2026-12-19T22:30:00Z', firstAt: '2026-12-19T22:30:00Z' });
    expect(logFileName('Kryptan', early, logEntries(gms, PLAYERS_VIEW), ZONE)).toBe(
      'Kryptan 2026-12-20.md',
    );
    expect(logFileName('Kryptan', early, [], ZONE)).toBe('Kryptan.md');
    const plan = session({ planned: true, start: '2026-12-20T18:00:00Z' });
    expect(logFileName('Kryptan', plan, [], ZONE)).toBe('Kryptan 2026-12-20.md');
  });
});
