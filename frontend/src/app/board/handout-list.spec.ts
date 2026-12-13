import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { Handout } from '../core/models';
import { HandoutList } from './handout-list';

function handout(
  id: string,
  title: string,
  revealed = true,
  shownAt: string | null = null,
): Handout {
  return {
    id,
    title,
    playerText: '',
    gmText: null,
    imageId: null,
    revealed,
    toAll: true,
    players: null,
    shownAt,
  };
}

const handouts = [
  handout('h1', 'Letter 10', true, '2026-12-11T10:00:00Z'),
  handout('h2', 'letter 2', false),
  handout('h3', 'Map scrap', true, '2026-12-11T12:00:00Z'),
  handout('h4', 'Altar', true, '2026-12-11T11:00:00Z'),
];

describe('HandoutList', () => {
  function create(isGm: boolean, shown: Handout[] = handouts, unread = new Set<string>()) {
    const fixture = TestBed.createComponent(HandoutList);
    fixture.componentRef.setInput('handouts', shown);
    fixture.componentRef.setInput('isGm', isGm);
    fixture.componentRef.setInput('unread', unread);
    fixture.detectChanges();
    const events: unknown[] = [];
    const list = fixture.componentInstance;
    list.opened.subscribe((id) => events.push(['opened', id]));
    list.added.subscribe(() => events.push(['added']));
    list.revealChange.subscribe((change) => events.push(['reveal', change]));
    list.openForPlayers.subscribe((id) => events.push(['open for players', id]));
    list.deleteRequested.subscribe((id) => events.push(['delete', id]));
    const root = fixture.nativeElement as HTMLElement;
    const rows = () => [...root.querySelectorAll('li')];
    const titles = () =>
      rows().map((li) => li.querySelector('.handout-title')?.textContent?.trim());
    const button = (label: string) =>
      root.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
    return { root, rows, titles, events, button };
  }

  it('lists every handout for the GM by title, ignoring case and with numbers by value, the hidden ones dimmed', () => {
    const { titles, rows } = create(true);

    expect(titles()).toEqual(['Altar', 'letter 2', 'Letter 10', 'Map scrap']);
    expect(rows()[1].classList).toContain('hidden-handout');
    expect(rows()[0].classList).not.toContain('hidden-handout');
  });

  it('lists the revealed ones for a player, the newest shown first, without the GM’s buttons', () => {
    const { titles, root } = create(false);

    expect(titles()).toEqual(['Map scrap', 'Altar', 'Letter 10']);
    expect(root.querySelector('button')).toBeNull();
  });

  it('marks the handouts a player has not read with a dot and bold, and says so in the tooltip', () => {
    const { rows } = create(false, handouts, new Set(['h4']));

    expect(rows().map((r) => r.classList.contains('unread'))).toEqual([false, true, false]);
    expect(rows()[1].title).toBe('Altar (new): click to open');
  });

  it('opens a handout on a click or Enter', () => {
    const { rows, events } = create(false);

    rows()[0].click();
    rows()[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));

    expect(events).toEqual([
      ['opened', 'h3'],
      ['opened', 'h4'],
    ]);
  });

  it('gives the GM the eye, Open for players and the trash can, none of which opens the window', () => {
    const { button, events } = create(true);

    button('Reveal letter 2').click();
    button('Hide Altar').click();
    button('Open Altar for players').click();
    button('Delete Map scrap').click();

    expect(events).toEqual([
      ['reveal', { id: 'h2', revealed: true }],
      ['reveal', { id: 'h4', revealed: false }],
      ['open for players', 'h4'],
      ['delete', 'h3'],
    ]);
  });

  it('has a short + Handout below the list for the GM', () => {
    const { root, button, events } = create(true);
    const add = button('Add handout');

    expect(add.textContent?.trim()).toBe('Handout');
    expect(add.previousElementSibling?.matches('ul.handout-list')).toBe(true);
    add.click();

    expect(events).toEqual([['added']]);
    expect(root.querySelectorAll('button.add-handout')).toHaveLength(1);
  });

  describe('recaps', () => {
    const recap = (id: string, day: number, revealed = true) => ({
      ...handout(id, `Recap of ${day} Dec`, revealed, `2026-12-${day + 1}T10:00:00Z`),
      recapOf: `2026-12-${String(day).padStart(2, '0')}T18:00:00Z`,
    });
    const recaps = [recap('r1', 6), recap('r2', 20), recap('r3', 13), recap('r4', 27, false)];

    it('come first under their own heading, the latest session first, the latest three until All recaps', () => {
      const { root, titles } = create(true, [...handouts, ...recaps]);

      expect([...root.querySelectorAll('h3')].map((h) => h.textContent?.trim())).toEqual([
        'Recaps',
        'Handouts',
      ]);
      expect(titles().slice(0, 3)).toEqual([
        'Recap of 27 Dec',
        'Recap of 20 Dec',
        'Recap of 13 Dec',
      ]);
      expect(titles().slice(3)).toEqual(['Altar', 'letter 2', 'Letter 10', 'Map scrap']);

      const all = [...root.querySelectorAll<HTMLButtonElement>('button.more-recaps')][0];
      expect(all.textContent?.trim()).toBe('All recaps (4)');
      all.click();
      TestBed.tick();
      expect(titles().slice(0, 4)).toEqual([
        'Recap of 27 Dec',
        'Recap of 20 Dec',
        'Recap of 13 Dec',
        'Recap of 6 Dec',
      ]);
      expect(all.textContent?.trim()).toBe('Latest recaps only');
    });

    it('are a player’s too when revealed, with no other heading when there are no other handouts', () => {
      const { root, titles, rows } = create(false, recaps);

      expect([...root.querySelectorAll('h3')].map((h) => h.textContent?.trim())).toEqual([
        'Recaps',
      ]);
      expect(titles()).toEqual(['Recap of 20 Dec', 'Recap of 13 Dec', 'Recap of 6 Dec']);
      expect(root.querySelector('button.more-recaps')).toBeNull();
      expect(rows().some((li) => li.classList.contains('empty'))).toBe(false);
    });
  });

  it('says what handouts are when there are none, to the GM and to a player', () => {
    expect(create(true, []).rows()[0].textContent).toContain('letters, maps or portraits');
    expect(create(false, [handout('h2', 'Hidden', false)]).rows()[0].textContent).toContain(
      'What the GM gives you appears here',
    );
  });
});
