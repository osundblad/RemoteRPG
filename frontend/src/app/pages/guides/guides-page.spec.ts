import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { GuidesPage } from './guides-page';

/** The overview of the guides. */
function open(): HTMLElement {
  const fixture = TestBed.createComponent(GuidesPage);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

/** The text of a guide's card on the map, spaces made single. */
function cardText(li: Element): string {
  return li.querySelector(':scope > .card')?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
}

describe('GuidesPage', () => {
  it("draws the Game Masters' guides as a tree, each under the guide it needs", () => {
    const tree = open().querySelector('ul.tree[aria-label="Guides for Game Masters"]')!;
    const roots = tree.querySelectorAll(':scope > li');
    expect([...roots].map(cardText)).toEqual(['1 Start a game and invite your players']);
    const second = roots[0].querySelectorAll(':scope > ul > li');
    expect([...second].map(cardText)).toEqual([
      '2 Tokens and a background ★ You can play now',
      '16 Co-GMs, players and guests to come',
      '17 Save and share a campaign to come',
    ]);
    const characters = [...tree.querySelectorAll('li')].find((li) =>
      cardText(li).includes('Characters'),
    )!;
    expect([...characters.querySelectorAll(':scope > ul > li')].map(cardText)).toEqual([
      '9 Hit points to come',
      '10 Initiative and fights to come',
    ]);
    expect(tree.querySelectorAll('li').length).toBe(17);
  });

  it('links the written guides, and marks the others as to come, unlinked', () => {
    const root = open();
    const linked = [...root.querySelectorAll('.tree a')].map((a) => [
      a.textContent?.trim(),
      a.getAttribute('href'),
    ]);
    expect(linked).toEqual([
      ['Start a game and invite your players', '#/guide/start-a-game'],
      ['Tokens and a background', '#/guide/first-game'],
    ]);
    const planned = root.querySelectorAll('.tree .card.soon');
    expect(planned.length).toBe(16);
    for (const card of planned) {
      expect(card.querySelector('a')).toBeNull();
      expect(card.querySelector('.to-come')?.textContent).toBe('to come');
    }
  });

  it("has the players' own map, and leads to the help for the quickest start", () => {
    const root = open();
    const players = root.querySelector('ul.tree[aria-label="Guides for players"]')!;
    expect([...players.querySelectorAll('li')].map(cardText)).toEqual([
      'Join a game and play to come',
    ]);
    expect(root.querySelector('a[href="#/help#start-here"]')?.textContent).toBe('Start here');
  });
});
