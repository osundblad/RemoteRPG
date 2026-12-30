import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Roll, RolledTerm, RollResult } from '../../core/models';
import { SettingsService } from '../../core/settings.service';
import { NoticeService } from '../../ui/notices';
import { provideBoardActions, providedBoardActions } from '../../../testing/board-actions';
import { describeParts, DicePanel, rollTime } from './dice-panel';

const alice = 'p-alice';

/** One die of the given sides that came up {@code face}. */
function die(sides: number, face: number): RollResult {
  return {
    parts: [
      {
        label: null,
        terms: [{ sign: 1, count: 1, sides, dice: [face], value: face }],
        total: face,
      },
    ],
    total: face,
  };
}

/** So many dice of the given sides, each of which came up {@code face}, added up. */
function many(count: number, sides: number, face: number): RolledTerm {
  return { sign: 1, count, sides, dice: Array(count).fill(face), value: count * face };
}

/** A result of one unnamed part with these terms. */
function sum(...terms: RolledTerm[]): RollResult {
  const total = terms.reduce((all, term) => all + term.value, 0);
  return { parts: [{ label: null, terms, total }], total };
}

function roll(overrides: Partial<Roll> = {}): Roll {
  return {
    id: 'r1',
    participantId: 'p-bob',
    name: 'Bob',
    notation: '2d6+1',
    results: [
      {
        parts: [
          {
            label: null,
            terms: [
              { sign: 1, count: 2, sides: 6, dice: [2, 5], value: 7 },
              { sign: 1, count: 0, sides: 0, dice: [], value: 1 },
            ],
            total: 8,
          },
        ],
        total: 8,
      },
    ],
    hidden: false,
    at: '2026-01-01T10:00:00Z',
    ...overrides,
  };
}

function setup(rolls: Roll[], isGm = false, liveRolls: string[] = []) {
  const fixture = TestBed.createComponent(DicePanel);
  const actions = providedBoardActions();
  fixture.componentRef.setInput('rolls', rolls);
  fixture.componentRef.setInput('liveRolls', liveRolls);
  fixture.componentRef.setInput('selfId', alice);
  fixture.componentRef.setInput('isGm', isGm);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const requests: { notation: string; hidden: boolean; forPcs: boolean }[] = [];
  actions.roll.mockImplementation((notation, hidden, forPcs) =>
    requests.push({ notation, hidden, forPcs }),
  );
  const field = el.querySelector('input[aria-label="Dice"]') as HTMLInputElement;
  const hidden = el.querySelector('input[type=checkbox]') as HTMLInputElement;
  const button = (text: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;
  return { fixture, el, requests, field, hidden, button };
}

describe('DicePanel', () => {
  beforeEach(() => provideBoardActions());

  it("names a roll from a sheet by its token, the roller's own too", () => {
    const { el } = setup([
      roll({ participantId: alice, name: 'Hero', tokenId: 't-hero', label: 'Dodge 30' }),
    ]);

    expect(el.querySelector('li.roll .name')?.textContent?.trim()).toBe('Hero');
    expect(el.querySelector('li.roll .label')?.textContent).toBe('Dodge 30:');
  });

  it('writes a line that is no roll as it says, with who made it, struck through once taken back', () => {
    const { el } = setup([
      roll({ id: 'n1', notation: '', results: [], name: 'Gwen', note: 'Vasana · Bennies 2 → 3' }),
      roll({
        id: 'n2',
        participantId: alice,
        notation: '',
        results: [],
        note: 'Long rest: Brom, Vasana',
        pcs: [{ tokenId: 't1', name: 'Brom', results: [] }],
        undone: true,
      }),
    ]);
    const lines = [...el.querySelectorAll('li.roll')];
    expect(
      lines.map((l) => [
        l.querySelector('.note')?.textContent,
        l.querySelector('.by')?.textContent,
      ]),
    ).toEqual([
      ['Vasana · Bennies 2 → 3', 'Gwen'],
      ['Long rest: Brom, Vasana', 'you'],
    ]);
    expect(lines[0].querySelector('.note.undone')).toBeNull();
    const undone = lines[1].querySelector('.note.undone')!;
    expect(undone.getAttribute('aria-label')).toBe('Taken back: Long rest: Brom, Vasana');
    // no results, and no grid of the rest's PCs
    expect(el.querySelector('.result, .pc-grid, .notation')).toBeNull();
  });

  it('shows the shield by the name of an admin of the server, on a roll and on a line that is no roll', () => {
    const { el } = setup([
      roll({ id: 'r1', name: 'Keeper', admin: true }),
      roll({ id: 'n1', notation: '', results: [], name: 'Keeper', note: 'Rest', admin: true }),
      roll({ id: 'r2', name: 'Bob' }),
    ]);
    const lines = [...el.querySelectorAll('.roll')];

    expect(lines.map((line) => !!line.querySelector('app-admin-mark'))).toEqual([
      true,
      true,
      false,
    ]);
    expect(lines[0].querySelector('[role="img"]')?.getAttribute('aria-label')).toBe(
      'Admin of this server',
    );
    // No keyboard stop on each line of the log
    expect(lines[0].querySelector('[role="img"]')?.hasAttribute('tabindex')).toBe(false);
  });

  it('lets the GM show a hidden roll to the players', () => {
    const { el } = setup([roll({ hidden: true })], true);
    const actions = providedBoardActions();

    const reveal = el.querySelector('button.reveal') as HTMLButtonElement;
    expect(reveal.getAttribute('aria-label')).toBe('Show to players');
    reveal.click();

    expect(actions.revealRoll).toHaveBeenCalledWith('r1');
  });

  it('gives a player no button to show a hidden roll', () => {
    const { el } = setup([roll({ participantId: alice, hidden: true })]);

    expect(el.querySelector('button.reveal')).toBeNull();
  });

  it('lists the rolls with who rolled, what, every die and the total', () => {
    const { el } = setup([
      roll(),
      roll({
        id: 'r2',
        participantId: alice,
        name: 'Alice',
        notation: 'd20',
        hidden: true,
      }),
    ]);
    const items = [...el.querySelectorAll('li.roll')];
    expect(items).toHaveLength(2);
    expect(items[0].querySelector('.name')?.textContent).toBe('Bob');
    expect(items[0].querySelector('.notation')?.textContent).toBe('2d6+1');
    expect(items[0].querySelector('.dice')?.textContent).toBe('[2, 5] + 1');
    expect(items[0].querySelector('.total')?.textContent?.trim()).toBe('8');
    expect(items[0].querySelector('.hidden-mark')).toBeNull();
    // The field tells what may be written in it.
    expect(el.querySelector('input[aria-label="Dice"]')?.getAttribute('title')).toContain('4d6kh3');
    // The viewer's own rolls read "You"; a hidden roll is marked.
    expect(items[1].querySelector('.name')?.textContent).toBe('You');
    expect(items[1].querySelector('.hidden-mark')?.getAttribute('aria-label')).toBe(
      'Seen only by the GM and the roller',
    );
  });

  it('strikes out a die dropped and colors the outcome of a test', () => {
    const { el } = setup([
      roll({
        notation: '2d20kh1 >= 15',
        results: [
          {
            parts: [
              {
                label: null,
                terms: [{ sign: 1, count: 2, sides: 20, dice: [7, 16], value: 16, dropped: [0] }],
                total: 16,
                compared: {
                  operator: '>=',
                  terms: [{ sign: 1, count: 0, sides: 0, dice: [], value: 15 }],
                  total: 15,
                },
              },
            ],
            total: 1,
            success: true,
          },
        ],
      }),
    ]);
    const item = el.querySelector('li.roll')!;
    expect(item.querySelector('.dice')?.textContent).toBe('[7, 16] ≥ 15');
    const dropped = item.querySelector('.dice .dropped');
    expect(dropped?.textContent).toBe('7');
    expect(dropped?.getAttribute('title')).toBe('Dropped: does not count');
    const total = item.querySelector('.total')!;
    expect(total.textContent?.trim()).toBe('Success');
    expect(total.classList).toContain('success');
  });

  describe('many dice', () => {
    const twos = `[${Array(11).fill(2).join(', ')}]`;
    const buttons = (el: HTMLElement) => [
      ...el.querySelectorAll<HTMLButtonElement>('.dice button'),
    ];
    const dice = (el: HTMLElement) =>
      [...el.querySelectorAll('.dice')].map((d) => d.textContent?.replace(/\s+/g, ' ').trim());

    it('are their sum until clicked, and again after another click', () => {
      const { fixture, el } = setup([roll({ results: [sum(many(3, 6, 4), many(11, 4, 2))] })]);
      expect(dice(el)).toEqual(['[4, 4, 4] + 11d4: 22']);
      const [button] = buttons(el);
      expect(button.textContent?.trim()).toBe('11d4: 22');
      expect(button.getAttribute('aria-expanded')).toBe('false');
      expect(button.title).toBe('Show each die');
      const into = vi.fn();
      el.querySelector('.dice')!.scrollIntoView = into;

      button.click();
      fixture.detectChanges();
      expect(dice(el)).toEqual([`[4, 4, 4] + 11d4: 22 ${twos}`]);
      expect(buttons(el)[0]).toBe(button); // the same button, so the focus stays on it
      expect(button.getAttribute('aria-expanded')).toBe('true');
      expect(button.title).toBe('Hide the dice');
      expect(into).toHaveBeenCalledExactlyOnceWith({ block: 'nearest' });

      button.click();
      fixture.detectChanges();
      expect(dice(el)).toEqual(['[4, 4, 4] + 11d4: 22']);
      expect(into).toHaveBeenCalledOnce();
    });

    it('open one group at a time, which stays open when others roll', () => {
      const first = roll({ results: [sum(many(11, 4, 2), many(11, 4, 2)), sum(many(11, 4, 2))] });
      const { fixture, el } = setup([first]);
      buttons(el)[1].click();
      fixture.detectChanges();
      const opened = [`11d4: 22 + 11d4: 22 ${twos}`, '11d4: 22'];
      expect(dice(el)).toEqual(opened);

      const next = roll({ id: 'r2', results: [sum(many(11, 4, 2))] });
      fixture.componentRef.setInput('rolls', [first, next]);
      fixture.detectChanges();
      expect(dice(el)).toEqual([...opened, '11d4: 22']);
    });

    it('open for one PC alone in a roll for all PCs', () => {
      const pc = (tokenId: string) => ({ tokenId, name: tokenId, results: [sum(many(11, 4, 2))] });
      const { fixture, el } = setup([roll({ results: [], pcs: [pc('ada'), pc('lina')] })]);
      buttons(el)[1].click();
      fixture.detectChanges();
      expect(dice(el)).toEqual(['11d4: 22', `11d4: 22 ${twos}`]);
    });
  });

  it('works out what came up of a result once, however often the log is drawn', () => {
    const result = sum(many(11, 4, 2));
    let read = 0;
    const counted = new Proxy(result, {
      get: (target, key, self) => {
        read += key === 'parts' ? 1 : 0;
        return Reflect.get(target, key, self);
      },
    });
    const first = roll({ results: [counted] });
    const { fixture } = setup([first]);
    const once = read;
    fixture.componentInstance['describe'](counted);
    expect(once).toBeGreaterThan(0);
    expect(read).toBe(once);
  });

  it('says what a roll was for before what was rolled, when it says', () => {
    const { el } = setup([
      roll({ label: 'Hit location of Orc', notation: 'd20' }),
      roll({ id: 'r2' }),
    ]);
    const items = [...el.querySelectorAll('li.roll')];
    expect(items[0].querySelector('.label')?.textContent).toBe('Hit location of Orc:');
    expect(items[0].querySelector('.notation')?.textContent).toBe('d20');
    expect(items[1].querySelector('.label')).toBeNull();
  });

  it('marks a roll made in the player view as one', () => {
    const { el } = setup([roll({ hidden: true, preview: true })]);
    const mark = el.querySelector('li.roll .preview-mark');
    expect(mark?.textContent?.trim()).toBe('Player view');
    expect(mark?.getAttribute('title')).toBe('Rolled in the player view: only game masters see it');
    expect(el.querySelector('li.roll app-icon.hidden-mark')).toBeNull();
  });

  it('shows when each roll was made after what was rolled, to the second in a popup', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 0, 1, 12, 0));
    try {
      const at = new Date(2026, 0, 1, 9, 5, 7).toISOString(); // 09:05:07 in the test's own time zone
      const { fixture, el } = setup([roll({ at })]);
      const clock = el.querySelector('li.roll .time')!;
      expect(clock.previousElementSibling?.classList).toContain('notation');
      expect(clock.textContent?.trim()).toBe('09:05');
      expect(clock.getAttribute('aria-label')).toBe('Rolled at 09:05:07');
      expect(el.querySelector('[role=tooltip]')).toBeNull();

      clock.dispatchEvent(new MouseEvent('mouseenter'));
      vi.advanceTimersByTime(400);
      fixture.detectChanges();
      const tip = el.querySelector('[role=tooltip]');
      expect(tip?.textContent?.trim()).toBe('09:05:07');
      expect(tip?.classList).toContain('compact');
      expect(tip?.querySelector('p, app-description-view')).toBeNull(); // one plain line, no paragraph

      clock.dispatchEvent(new MouseEvent('mouseleave'));
      fixture.detectChanges();
      expect(el.querySelector('[role=tooltip]')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('gives a roll’s day in the popup when it was not today, under a divider that says when its session was', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 0, 2, 12, 0));
    try {
      const { el } = setup([roll({ at: new Date(2026, 0, 1, 9, 5, 7).toISOString() })]);

      const clock = el.querySelector('li.roll .time')!;
      expect(clock.textContent?.trim()).toBe('09:05');
      expect(clock.getAttribute('aria-label')).toBe('Rolled at Thu 1 Jan, 09:05:07');
      expect(
        [...el.querySelectorAll('[role=separator]')].map((d) => d.textContent?.trim()),
      ).toEqual(['Thu 1 Jan, 09:05']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('parts one session from the next with a divider after four hours without rolls', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 0, 1, 20, 0));
    try {
      const at = (hour: number, minute = 0) => new Date(2026, 0, 1, hour, minute).toISOString();
      const { el } = setup([
        roll({ id: 'a', at: at(9) }),
        roll({ id: 'b', at: at(13) }),
        roll({ id: 'c', at: at(17, 1) }),
      ]);

      const items = [...el.querySelectorAll('ol.log > li')];
      expect(
        items.map((li) => (li.matches('[role=separator]') ? li.textContent?.trim() : 'roll')),
      ).toEqual(['roll', 'roll', 'Today, 17:01', 'roll']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('links to Past sessions above a full log, where the older rolls are', () => {
    const many = (n: number) =>
      Array.from({ length: n }, (_, i) =>
        roll({ id: `r${i}`, at: new Date(Date.UTC(2026, 0, 1, 10, i)).toISOString() }),
      );
    const { fixture, el } = setup(many(199));
    expect(el.textContent).not.toContain('Older rolls are in Past sessions');

    let asked = 0;
    fixture.componentInstance.pastSessions.subscribe(() => asked++);
    fixture.componentRef.setInput('rolls', many(200));
    fixture.detectChanges();
    const link = [...el.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Older rolls are in Past sessions',
    )!;
    link.click();

    expect(asked).toBe(1);
  });

  describe('scrolling', () => {
    /** Makes the log look 1000 px high in a 200 px window, scrolled to {@code top}, and reports a scroll. */
    function scrollLog(log: HTMLElement, top: number): void {
      Object.defineProperty(log, 'scrollHeight', { configurable: true, value: 1000 });
      Object.defineProperty(log, 'clientHeight', { configurable: true, value: 200 });
      log.scrollTop = top;
      log.dispatchEvent(new Event('scroll'));
    }

    /** The notation of each roll scrolled into view, in order. */
    function shown(): string[] {
      return calls.map((li) => li.querySelector('.notation')?.textContent ?? '');
    }

    let calls: Element[] = [];
    beforeEach(() => {
      calls = [];
      Element.prototype.scrollIntoView = function (this: Element) {
        calls.push(this);
      };
    });
    afterEach(() => {
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    });

    it("shows the viewer's own new roll even when scrolled up", () => {
      const { fixture, el } = setup([roll()]);
      scrollLog(el.querySelector<HTMLElement>('.log')!, 0); // scrolled to the top
      fixture.componentRef.setInput('rolls', [
        roll(),
        roll({ id: 'r2', participantId: alice, notation: 'd6' }),
      ]);
      fixture.detectChanges();
      expect(shown()).toEqual(['2d6+1', 'd6']);
    });

    it('folds to its dice field and buttons, and shows the newest roll again when unfolded', () => {
      const { fixture, el } = setup([roll()]);
      fixture.componentRef.setInput('folded', true);
      fixture.detectChanges();
      expect(el.classList).toContain('folded');
      expect(el.querySelector('input[aria-label="Dice"]')).not.toBeNull(); // rolling still works
      fixture.componentRef.setInput('rolls', [roll(), roll({ id: 'r2', notation: 'd8' })]);
      fixture.detectChanges();
      calls = [];

      fixture.componentRef.setInput('folded', false);
      fixture.detectChanges();

      expect(el.classList).not.toContain('folded');
      expect(shown()).toEqual(['d8']);
    });

    it("shows others' new rolls only while at the end of the log", () => {
      const { fixture, el } = setup([roll()]);
      const log = el.querySelector<HTMLElement>('.log')!;
      scrollLog(log, 0);
      fixture.componentRef.setInput('rolls', [roll(), roll({ id: 'r2', notation: 'd8' })]);
      fixture.detectChanges();
      expect(shown()).toEqual(['2d6+1']);

      scrollLog(log, 800); // back at the end
      fixture.componentRef.setInput('rolls', [
        roll(),
        roll({ id: 'r2', notation: 'd8' }),
        roll({ id: 'r3', notation: 'd10' }),
      ]);
      fixture.detectChanges();
      expect(shown()).toEqual(['2d6+1', 'd10']);
    });

    it('notices a new roll when the full log drops its oldest', () => {
      const { fixture } = setup([roll(), roll({ id: 'r2', notation: 'd8' })]);
      fixture.componentRef.setInput('rolls', [
        roll({ id: 'r2', notation: 'd8' }),
        roll({ id: 'r3', participantId: alice, notation: 'd12' }),
      ]);
      fixture.detectChanges();
      expect(shown()).toEqual(['d8', 'd12']);
    });
  });

  it('says when there are no rolls yet, and is marked empty until there are some', () => {
    const { fixture, el } = setup([]);
    expect(el.querySelector('li.empty')?.textContent).toContain('No rolls yet');
    expect(el.classList).toContain('empty'); // pinned, the log then takes no more room than that line

    fixture.componentRef.setInput('rolls', [roll()]);
    fixture.detectChanges();
    expect(el.classList).not.toContain('empty');
  });

  describe('a roll just made', () => {
    const d6 = (id: string) => roll({ id, notation: 'd6', results: [die(6, 4)] });
    const lit = (el: HTMLElement) =>
      [...el.querySelectorAll('li.roll')].map((li) => li.classList.contains('fresh'));

    it('lights up, also when it came up as the roll before, until its own animation ends', () => {
      const { fixture, el } = setup([d6('r1')]);

      fixture.componentRef.setInput('rolls', [d6('r1'), d6('r2')]);
      fixture.componentRef.setInput('liveRolls', ['r2']);
      fixture.detectChanges();
      expect(lit(el)).toEqual([false, true]);

      const newest = el.querySelectorAll('li.roll')[1];
      newest.querySelector('.total')!.dispatchEvent(new Event('animationend', { bubbles: true }));
      fixture.detectChanges();
      expect(lit(el)).toEqual([false, true]); // the total landing is not the end of it

      newest.dispatchEvent(new Event('animationend'));
      fixture.detectChanges();
      expect(lit(el)).toEqual([false, false]);
    });

    it('lights up each of two rolls that arrive together', () => {
      const { fixture, el } = setup([d6('r1')], false, ['r1']);
      fixture.componentRef.setInput('rolls', [d6('r1'), d6('r2'), d6('r3')]);
      fixture.componentRef.setInput('liveRolls', ['r1', 'r2', 'r3']);
      fixture.detectChanges();
      expect(lit(el)).toEqual([false, true, true]);
    });

    it('does not light up the rolls the log has when it opens, nor those loaded with the board', () => {
      const { fixture, el } = setup([d6('r1'), d6('r2')], false, ['r2']);
      expect(lit(el)).toEqual([false, false]);

      fixture.componentRef.setInput('rolls', [d6('r1'), d6('r2'), d6('r3')]); // the board loaded again
      fixture.detectChanges();
      expect(lit(el)).toEqual([false, false, false]);
    });
  });

  it('rolls what is typed, and keeps it for rolling again', () => {
    const { fixture, requests, field, button } = setup([]);
    expect(button('Roll').disabled).toBe(true);
    field.value = ' 3T6-2 ';
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(button('Roll').disabled).toBe(false);
    field.form!.dispatchEvent(new Event('submit'));
    expect(requests).toEqual([{ notation: '3T6-2', hidden: false, forPcs: false }]);
    expect(field.value).toBe(' 3T6-2 ');
  });

  it('rolls one die with a click, hidden when asked to', () => {
    const { fixture, requests, hidden, button } = setup([]);
    button('d20').click();
    hidden.checked = true;
    hidden.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    button('d100').click();
    expect(requests).toEqual([
      { notation: 'd20', hidden: false, forPcs: false },
      { notation: 'd100', hidden: true, forPcs: false },
    ]);
  });

  it('rolls once for each quick click, however fast they come', () => {
    const { requests, button } = setup([]);
    button('d20').click();
    button('d20').click();
    button('d20').click();
    expect(requests).toHaveLength(3);
  });

  it('rolls once while Enter is held down, in the field and on a die', () => {
    const { field, button } = setup([]);
    /** Whether the browser goes on to submit the form or click the button. */
    const goesOn = (target: HTMLElement, repeat: boolean) =>
      target.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', repeat, bubbles: true, cancelable: true }),
      );
    for (const target of [field, button('d20')]) {
      expect(goesOn(target, false)).toBe(true);
      expect(goesOn(target, true)).toBe(false);
    }
  });

  it('puts quick rolls of the same dice under one heading, each read out with who and what', async () => {
    const quick = (id: string, second: string, face: number) =>
      roll({ id, notation: 'd20', results: [die(20, face)], at: `2026-01-01T10:00:0${second}Z` });
    const { fixture, el } = setup([quick('a', '0', 12), quick('b', '1', 7)]);
    fixture.componentRef.setInput('rolls', [
      quick('a', '0', 12),
      quick('b', '1', 7),
      quick('c', '3', 19),
    ]);
    fixture.componentRef.setInput('liveRolls', ['c']);
    fixture.detectChanges();
    const entries = [...el.querySelectorAll('li.roll')];

    expect(entries.map((e) => e.classList.contains('continued'))).toEqual([false, true, true]);
    expect(entries.map((e) => e.querySelector('.who')!.classList.contains('sr-only'))).toEqual([
      false,
      true,
      true,
    ]);
    expect(entries.map((e) => e.querySelector('.name')?.textContent?.trim())).toEqual([
      'Bob',
      'Bob',
      'Bob',
    ]);
    expect(entries.map((e) => e.querySelector('.total')?.textContent?.trim())).toEqual([
      '12',
      '7',
      '19',
    ]);
    expect(entries.map((e) => e.classList.contains('fresh'))).toEqual([false, false, true]);

    vi.useFakeTimers();
    try {
      entries[1].querySelector('.result')!.dispatchEvent(new MouseEvent('mouseenter'));
      vi.advanceTimersByTime(400);
      fixture.detectChanges();
      expect(entries[1].querySelector('.result [role=tooltip]')?.textContent).toMatch(/:00:01/);
    } finally {
      vi.useRealTimers();
    }
  });

  it('lists separate rolls one per line, each with its own total and no grand total', () => {
    const { el } = setup([
      roll({ notation: 'd20 d20 d6', results: [die(20, 4), die(20, 17), die(6, 2)] }),
    ]);
    const lines = [...el.querySelectorAll('.lines li')].map((li) => [
      li.querySelector('.dice')?.textContent?.trim(),
      li.querySelector('.total')?.textContent?.trim(),
    ]);
    expect(lines).toEqual([
      ['[4]', '4'],
      ['[17]', '17'],
      ['[2]', '2'],
    ]);
    expect(el.querySelectorAll('li.roll .total')).toHaveLength(3);
  });

  it('lets the GM roll once for each PC, and lists one PC per line with each of its results', () => {
    const forAll = roll({
      id: 'r3',
      participantId: 'p-gm',
      name: 'GM',
      notation: 'd20 d6',
      results: [],
      pcs: [
        { tokenId: 't1', name: 'Ada', results: [die(20, 7), die(6, 3)] },
        { tokenId: 't2', name: 'Lina', results: [die(20, 18), die(6, 6)] },
      ],
    });
    const { fixture, el, requests, button } = setup([forAll], true);
    // A row per PC: the name, then the dice and the total of each roll, in columns that line up across the rows.
    const grid = el.querySelector<HTMLElement>('.pc-grid')!;
    expect(grid.style.getPropertyValue('--results')).toBe('2');
    const rows = [...grid.querySelectorAll('li.pc-line')].map((li) =>
      [...li.children].map((cell) => cell.textContent?.trim()),
    );
    expect(rows).toEqual([
      ['Ada', '[7]', '7', '[3]', '3'],
      ['Lina', '[18]', '18', '[6]', '6'],
    ]);
    expect(el.querySelector('li.roll > .result')).toBeNull();
    // A long PC name is cut short; the whole of it shows on hover.
    const names = [...grid.querySelectorAll<HTMLElement>('.pc')];
    expect(names.map((n) => n.title)).toEqual(['Ada', 'Lina']);
    expect(names.every((n) => n.classList.contains('ellipsis'))).toBe(true);

    const forPcs = [...el.querySelectorAll('label')]
      .find((l) => l.textContent?.trim() === 'Roll for all PCs')!
      .querySelector('input')!;
    forPcs.checked = true;
    forPcs.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    button('d20').click();
    expect(requests).toEqual([{ notation: 'd20', hidden: false, forPcs: true }]);
  });

  it('shows the initiative cards drawn by their names, each card a result', () => {
    const card = (name: string, total: number) => ({
      parts: [{ label: name, terms: [], total }],
      total,
    });
    const drawn = roll({
      id: 'r4',
      notation: '2 cards, keeping the highest',
      label: 'Initiative',
      results: [],
      pcs: [
        { tokenId: 't1', name: 'Ada', results: [card('K♠', 48), card('Joker', 53)] },
        { tokenId: 't2', name: 'Orc', results: [card('7', 7)] },
      ],
    });
    const { el } = setup([drawn], true);
    const rows = [...el.querySelectorAll('.pc-grid li.pc-line')].map((li) =>
      [...li.children].map((cell) => cell.textContent?.trim()),
    );
    expect(rows).toEqual([
      ['Ada', '', 'K♠', '', 'Joker'],
      ['Orc', '', '7'],
    ]);
    expect(el.querySelector('.pc-grid .total')?.getAttribute('aria-label')).toBe('Ada total K♠');
  });

  it('does not offer players to roll for all PCs', () => {
    const { el } = setup([]);
    expect(el.textContent).not.toContain('Roll for all PCs');
  });

  describe("the GM's own dice buttons", () => {
    beforeEach(() => localStorage.clear());
    afterEach(() => localStorage.clear());

    const custom = (el: HTMLElement) => [
      ...el.querySelectorAll<HTMLButtonElement>('button.custom'),
    ];
    const press = (type: 'keydown' | 'keyup', key = ' ', target: EventTarget = document) =>
      target.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true }));

    it('adds what is typed as a button that rolls it', () => {
      const { fixture, el, requests, field } = setup([], true);
      const add = el.querySelector<HTMLButtonElement>('button[aria-label="Add as a dice button"]')!;
      expect(add.classList).toContain('icon');
      expect(add.title).toBe('Add these dice as a button below');
      expect(add.disabled).toBe(true);
      field.value = 'd20 d20';
      field.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      add.click();
      fixture.detectChanges();
      expect(custom(el).map((b) => b.textContent?.trim())).toEqual(['d20 d20']);
      expect(add.disabled).toBe(true); // already there

      custom(el)[0].click();
      expect(requests).toEqual([{ notation: 'd20 d20', hidden: false, forPcs: false }]);
    });

    it('refuses dice with emoji as a button, saying why', () => {
      const { fixture, el, field } = setup([], true);
      const notices = TestBed.inject(NoticeService);
      const add = el.querySelector<HTMLButtonElement>('button[aria-label="Add as a dice button"]')!;
      field.value = "'\u{1F6E1}\u{FE0F}' d20";
      field.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      add.click();
      fixture.detectChanges();
      expect(custom(el)).toEqual([]);
      expect(notices.notices().map((n) => n.text)).toEqual(["Dice buttons can't have emoji."]);
    });

    it('removes a button clicked while the erase key is held', () => {
      TestBed.inject(SettingsService).addCustomDie('3d6');
      const { fixture, el, requests } = setup([], true);
      expect(custom(el)[0].getAttribute('aria-label')).toBe(
        'Roll 3d6; hold Space and click to remove',
      );

      press('keydown');
      fixture.detectChanges();
      expect(el.querySelector('.quick.removing')).not.toBeNull();
      expect(custom(el)[0].getAttribute('aria-label')).toBe('Remove 3d6');
      custom(el)[0].dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true }));
      fixture.detectChanges();
      expect(custom(el)).toEqual([]);
      expect(requests).toEqual([]);
      press('keyup');
    });

    it('rolls rather than removes when the erase key clicks a focused button', () => {
      TestBed.inject(SettingsService).addCustomDie('3d6');
      const { fixture, el, requests } = setup([], true);
      press('keydown');
      fixture.detectChanges();
      custom(el)[0].dispatchEvent(new MouseEvent('click', { detail: 0, bubbles: true }));
      press('keyup');
      fixture.detectChanges();
      expect(custom(el)).toHaveLength(1);
      expect(requests).toEqual([{ notation: '3d6', hidden: false, forPcs: false }]);
    });

    it('does not take a space typed in the dice field as the erase key', () => {
      const { fixture, el, field } = setup([], true);
      press('keydown', ' ', field);
      fixture.detectChanges();
      expect(el.querySelector('.quick.removing')).toBeNull();
    });

    it('follows the erase key the user chose', () => {
      TestBed.inject(SettingsService).setShortcut('endWall', 'x');
      TestBed.inject(SettingsService).addCustomDie('3d6');
      const { fixture, el } = setup([], true);
      press('keydown', ' ');
      fixture.detectChanges();
      expect(el.querySelector('.quick.removing')).toBeNull();
      press('keydown', 'X');
      fixture.detectChanges();
      expect(el.querySelector('.quick.removing')).not.toBeNull();
      press('keyup', 'x');
      fixture.detectChanges();
      expect(el.querySelector('.quick.removing')).toBeNull();
    });

    it("are the GM's only", () => {
      TestBed.inject(SettingsService).addCustomDie('3d6');
      const { el } = setup([], false);
      expect(custom(el)).toEqual([]);
      expect(el.querySelector('button[aria-label="Add as a dice button"]')).toBeNull();
    });
  });

  it('names the hidden choice for the GM and for players', () => {
    const label = (isGm: boolean) => setup([], isGm).hidden.closest('label')?.textContent?.trim();
    expect(label(true)).toBe('Hidden from players');
    expect(label(false)).toBe('Only to the GM');
  });
});

describe('rollTime', () => {
  it('gives hours and minutes on a 24-hour clock, in the viewer’s zone', () => {
    expect(rollTime('2026-01-01T20:07:59Z', 'Europe/Stockholm')).toBe('21:07');
    expect(rollTime('2026-01-01T23:00:00Z', 'Europe/Stockholm')).toBe('00:00');
    expect(rollTime('2026-01-01T23:00:00Z', 'America/New_York')).toBe('18:00');
  });
});

describe('describeParts', () => {
  /** The pieces as text, a die dropped in ~...~ and a success in *...*. */
  const shown = (parts: Parameters<typeof describeParts>[0]) =>
    describeParts(parts)
      .map((p) =>
        p.mark === 'dropped' ? `~${p.text}~` : p.mark === 'success' ? `*${p.text}*` : p.text,
      )
      .join('');

  it('shows subtracted terms and named parts', () => {
    expect(
      shown([
        {
          label: null,
          terms: [
            { sign: 1, count: 1, sides: 6, dice: [4], value: 4 },
            { sign: -1, count: 0, sides: 0, dice: [], value: -2 },
          ],
          total: 2,
        },
        {
          label: 'sb:',
          terms: [{ sign: 1, count: 1, sides: 4, dice: [3], value: 3 }],
          total: 3,
        },
      ]),
    ).toBe('[4] - 2 sb: [3]');
  });

  it('strikes out the dice dropped and marks those that exploded', () => {
    expect(
      shown([
        {
          label: null,
          terms: [{ sign: 1, count: 4, sides: 6, dice: [3, 6, 1, 5], value: 14, dropped: [2] }],
          total: 14,
        },
      ]),
    ).toBe('[3, 6, ~1~, 5]');
    expect(
      shown([
        {
          label: 'Three d6:',
          terms: [
            { sign: 1, count: 3, sides: 6, dice: [5, 5, 4, 5, 1], value: 20, exploded: [0, 1] },
          ],
          total: 20,
        },
      ]),
    ).toBe('Three d6: [5!, 5!, 4, 5, 1]');
  });

  it('marks the dice that succeed', () => {
    const pieces = describeParts([
      {
        label: null,
        terms: [{ sign: 1, count: 3, sides: 6, dice: [6, 3, 6], value: 2, successes: [0, 2] }],
        total: 2,
      },
    ]);
    expect(pieces).toEqual([
      { text: '[' },
      { text: '6', mark: 'success' },
      { text: ', 3, ' },
      { text: '6', mark: 'success' },
      { text: ']' },
    ]);
  });

  it('shows the dice a formula rolled, and its value beside other parts', () => {
    const formula = {
      label: null,
      terms: [
        { sign: 1, count: 2, sides: 6, dice: [3, 4], value: 7 },
        { sign: 1, count: 1, sides: 4, dice: [2], value: 2 },
      ],
      total: 16,
      formula: true,
    };
    expect(shown([formula])).toBe('[3, 4] [2]');
    expect(
      shown([
        formula,
        { label: 'sb:', terms: [{ sign: 1, count: 0, sides: 0, dice: [], value: 2 }], total: 2 },
      ]),
    ).toBe('[3, 4] [2] (16) sb: 2');
    expect(shown([{ label: 'Bonus', terms: [], total: 3, formula: true }, formula])).toBe(
      'Bonus 3 [3, 4] [2] (16)',
    );
  });

  it('shows what a test compared', () => {
    expect(
      shown([
        {
          label: null,
          terms: [
            { sign: 1, count: 1, sides: 20, dice: [12], value: 12 },
            { sign: 1, count: 0, sides: 0, dice: [], value: 5 },
          ],
          total: 17,
          compared: {
            operator: '>=',
            terms: [{ sign: 1, count: 0, sides: 0, dice: [], value: 15 }],
            total: 15,
          },
        },
      ]),
    ).toBe('[12] + 5 (17) ≥ 15');
    expect(
      shown([
        {
          label: null,
          terms: [{ sign: 1, count: 1, sides: 20, dice: [3], value: 3 }],
          total: 3,
          compared: {
            operator: '<',
            terms: [
              { sign: 1, count: 1, sides: 20, dice: [9], value: 9 },
              { sign: -1, count: 0, sides: 0, dice: [], value: -1 },
            ],
            total: 8,
          },
        },
      ]),
    ).toBe('[3] < [9] - 1 (8)');
  });

  describe('of more than ten dice', () => {
    const texts = (...terms: RolledTerm[]) => shown(sum(...terms).parts);
    const listed = (count: number, face: number) => `[${Array(count).fill(face).join(', ')}]`;

    it('gives their sum, with the dice beside it, and ten one by one', () => {
      expect(texts(many(10, 6, 3))).toBe(listed(10, 3));
      expect(describeParts(sum(many(11, 6, 3)).parts)).toEqual([
        { text: '11d6: 33', dice: listed(11, 3) },
      ]);
    });

    it('goes by each group, a subtracted one without its sign, and keeps what follows', () => {
      const subtracted = { ...many(12, 4, 2), sign: -1, value: -24 };
      const five = { sign: 1, count: 0, sides: 0, dice: [], value: 5 };
      expect(texts(many(20, 6, 1), subtracted, many(2, 8, 7), five)).toBe(
        '20d6: 20 - 12d4: 24 + [7, 7] + 5',
      );
    });

    it('does so in a formula and on both sides of a test', () => {
      const part = { label: null, terms: [many(11, 6, 3)], total: 16 };
      expect(shown([{ ...part, formula: true }])).toBe('11d6: 33');
      const compared = { operator: '>=', terms: [many(12, 6, 2)], total: 24 };
      expect(shown([{ ...part, total: 33, compared }])).toBe('11d6: 33 ≥ 12d6: 24');
    });

    it('shows each die when some were dropped, exploded or counted, also when none succeeded', () => {
      expect(texts({ ...many(12, 6, 3), value: 33, dropped: [0] })).toContain('[~3~, 3');
      expect(texts({ ...many(12, 6, 3), exploded: [0] })).toContain('[3!, 3');
      expect(texts({ ...many(12, 6, 6), value: 12, successes: [0] })).toContain('[*6*, 6');
      expect(texts({ ...many(12, 6, 3), value: 0 })).toBe(listed(12, 3));
    });
  });
});
