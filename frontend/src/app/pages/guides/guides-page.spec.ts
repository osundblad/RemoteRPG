import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { provideBoardStore } from '../../../testing/board-store';
import { guideHref, GUIDES } from './guide-list';
import { GuidesPage } from './guides-page';

/** The overview of the guides. */
function open(): HTMLElement {
  TestBed.configureTestingModule({ providers: provideBoardStore({ me: signal(null) }) });
  const fixture = TestBed.createComponent(GuidesPage);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

/** The titles of the guides right under an element: a list's own, or those under a guide. */
function titles(list: Element | null | undefined): string[] {
  return [...(list?.querySelectorAll(':scope > li > .card > a') ?? [])].map(
    (a) => a.textContent ?? '',
  );
}

/** The list of a group, by its title. */
function listOf(root: HTMLElement, title: string): Element {
  return root.querySelector(`ul.tree[aria-label="${title}"]`)!;
}

/** The list under a guide's card. */
function under(root: HTMLElement, title: string): Element | null {
  const link = [...root.querySelectorAll('.tree a')].find((a) => a.textContent === title)!;
  return link.closest('li')!.querySelector(':scope > ul');
}

describe('GuidesPage', () => {
  it("has the Game Masters' guides in groups, each a tree with every guide under the one it needs", () => {
    const root = open();
    expect([...root.querySelectorAll('h3')].map((h) => h.textContent)).toEqual([
      'First steps',
      'Your map',
      'Running the game',
      'Characters',
      'Your campaign',
    ]);
    expect(titles(listOf(root, 'First steps'))).toEqual(['Start a game and invite your players']);
    // Those of other groups are in theirs, not under the first steps they need.
    expect(titles(under(root, 'Start a game and invite your players'))).toEqual([
      'Tokens and a background',
    ]);
    expect(under(root, 'Tokens and a background')).toBeNull();
    expect(titles(listOf(root, 'Your map'))).toEqual([
      'Draw on the map',
      'Several maps',
      'Put objects on the map',
      'Walls, doors and fog of war',
      'Make a background with the generator',
      'Use a hex map picture',
      'Travel across a land',
    ]);
    expect(titles(under(root, 'Walls, doors and fog of war'))).toEqual([
      'See what the players see',
      'Light and darkness',
      'Dyson hatching',
    ]);
    expect(titles(under(root, 'Roll dice'))).toEqual(['Random tables']);
    expect(titles(under(root, 'Characters: sheets and stats'))).toEqual(['Hit points']);
  });

  it('shows every guide once, linked, with what it gets its reader', () => {
    const cards = [...open().querySelectorAll('.tree .card')];
    expect(cards.map((card) => card.querySelector('a')?.getAttribute('href')).sort()).toEqual(
      GUIDES.map((g) => guideHref(g.id)).sort(),
    );
    for (const card of cards) {
      expect(card.querySelector('.goal')?.textContent).toMatch(/\w.*\.$/);
    }
    const second = cards.find((card) => card.textContent?.includes('Tokens and a background'))!;
    expect(second.querySelector('.milestone')?.textContent).toBe('★ You can play now');
  });

  it('starts with the links among the support pages, the guides marked, and the way back home, and ends with it', () => {
    const root = open();
    expect(root.querySelector('main > app-support-nav a[aria-current]')?.textContent).toBe(
      'Step-by-step guides',
    );
    expect(root.querySelector('app-support-nav a.back')?.getAttribute('href')).toBe('#/');
    const end = root.querySelector('main > app-support-nav.end:last-child');
    expect(end?.querySelector('nav')).toBeNull();
    expect(end?.querySelector('a.back')?.getAttribute('href')).toBe('#/');
  });

  it("has the players' own map, and leads to the help for the quickest start", () => {
    const root = open();
    expect(titles(listOf(root, 'Guides for players'))).toEqual(['Join a game and play']);
    expect(root.querySelector('a[href="#/help#start-here"]')?.textContent).toBe('Start here');
  });
});
