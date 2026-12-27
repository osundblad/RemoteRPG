import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { provideBoardStore } from '../../../testing/board-store';
import { routes } from '../../app.routes';
import { NEW_PAGE_PER_PARAMS } from '../../core/new-page-per-params';
import { GuidePage } from './guide-page';

/** The guide page for the name, as the route gives it. */
function open(name: string): HTMLElement {
  const fixture = TestBed.createComponent(GuidePage);
  fixture.componentRef.setInput('name', name);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

/** The links' texts and addresses. */
function links(root: Element | null): [string, string | null][] {
  return [...(root?.querySelectorAll('a') ?? [])].map((a) => [
    a.textContent?.replace(/\s+/g, ' ').trim() ?? '',
    a.getAttribute('href'),
  ]);
}

describe('GuidePage', () => {
  // A tab in no campaign: the way back leads home.
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideBoardStore({ me: signal(null) }) });
  });

  it('shows the guide, its place in the order and the guide to follow before it', () => {
    const root = open('first-game');
    expect(root.querySelector('h1')?.textContent).toBe('Tokens and a background');
    expect(root.querySelector('.trail')?.textContent).toContain('Step 2 of 21');
    expect(links(root.querySelector('.trail'))).toEqual([['All step-by-step guides', '#/guide']]);
    expect(links(root.querySelector('.before'))).toEqual([
      ['Start a game and invite your players', '#/guide/start-a-game'],
    ]);
    expect(root.querySelector('article.guide a[href="#/help#rolling-dice"]')).not.toBeNull();
  });

  it('starts with the links among the support pages, none marked under the guides, and the way back home, and ends with it', () => {
    const root = open('first-game');
    expect(root.querySelector('main > app-support-nav')).not.toBeNull();
    expect(root.querySelector('app-support-nav a[aria-current]')).toBeNull();
    expect(root.querySelector('app-support-nav a.back')?.getAttribute('href')).toBe('#/');
    const end = root.querySelector('main > app-support-nav.end:last-child');
    expect(end?.querySelector('nav')).toBeNull();
    expect(end?.querySelector('a.back')?.getAttribute('href')).toBe('#/');
  });

  it('asks at its end what was unclear or missing, but not where there is no such guide', () => {
    const asks = open('first-game').querySelector('app-support-nav.end .unclear')!;
    expect(asks.textContent).toContain('Was something unclear or missing?');
    expect(asks.querySelector('a')?.getAttribute('href')).toBe('#/feedback');
    expect(asks.querySelector('a')?.getAttribute('aria-label')).toBe(
      'Tell me what was unclear or missing',
    );
    expect(open('no-such-guide').querySelector('.unclear')).toBeNull();
  });

  it('says what comes next: the milestone, and the guides that build on it, in their groups', () => {
    const after = open('first-game').querySelector('.after')!;
    expect(after.querySelector('.milestone')?.textContent).toBe('★ You can play now.');
    const groups = [...after.querySelectorAll('h3')].map((h) => [
      h.textContent,
      links(h.nextElementSibling).map(([title]) => title),
    ]);
    expect(groups).toEqual([
      [
        'Your map',
        [
          'Draw on the map',
          'Several maps',
          'Put objects on the map',
          'Walls, doors and fog of war',
          'Make a background with the generator',
          'Use a hex map picture',
          'Travel across a land',
        ],
      ],
      ['Running the game', ['Initiative and fights', 'States', 'Roll dice']],
      ['Characters', ['Characters: sheets and stats']],
    ]);
  });

  it('lists the guides that build on it without a heading when they are all in one group', () => {
    const after = open('characters').querySelector('.after')!;
    expect(after.querySelector('h3')).toBeNull();
    expect(links(after)).toEqual([['Hit points', '#/guide/hit-points']]);
    expect(open('hit-points').querySelector('.after')).toBeNull();
  });

  it('links to the guides before and after it, and says that the next one is a suggestion', () => {
    const first = open('start-a-game');
    expect(first.querySelector('.before')).toBeNull();
    expect(links(first.querySelector('.pager'))).toEqual([
      ['Next in the suggested order: Tokens and a background →', '#/guide/first-game'],
    ]);
    expect(links(open('several-maps').querySelector('.pager'))).toEqual([
      ['← Previous: Draw on the map', '#/guide/drawing'],
      ['Next in the suggested order: Put objects on the map →', '#/guide/objects'],
    ]);
  });

  it("leads back to all the guides from the last one and from the players', which have no next", () => {
    expect(links(open('travel-maps').querySelector('.pager'))).toEqual([
      ['← Previous: Use a hex map picture', '#/guide/hex-map-picture'],
      ['All step-by-step guides', '#/guide'],
    ]);
    const players = open('join-and-play');
    expect(players.querySelector('.trail')?.textContent).not.toContain('Step');
    expect(players.querySelector('.before')).toBeNull();
    expect(links(players.querySelector('.pager'))).toEqual([
      ['All step-by-step guides', '#/guide'],
    ]);
  });

  it('puts the slim pictures beside their steps, and the wide ones under theirs', () => {
    const steps = [...open('start-a-game').querySelectorAll('article.guide ol > li')];
    const shown = steps.map((li) =>
      li.querySelector(':scope > .beside .beside-picture img')
        ? 'beside'
        : li.querySelector('img')
          ? 'under'
          : '-',
    );
    expect(shown).toEqual(['-', 'under', 'beside', 'beside', 'under', '-']);
  });

  it("shows the drawing guide's tools with the icons of their buttons", () => {
    const root = open('drawing');
    const tools = [...root.querySelectorAll('article.guide li')].filter((li) =>
      li.querySelector(':scope > .tool-icon'),
    );
    expect(tools.map((li) => li.querySelector('strong')?.textContent)).toEqual([
      'Select lines',
      'Draw',
      'Line',
      'Grid line',
      'Erase drawings',
      'Erase parts',
    ]);
    expect(
      tools.every((li) => li.querySelector('.tool-icon svg path, .tool-icon svg circle')),
    ).toBe(true);
  });

  it('leads back to all the guides from a name it does not know', () => {
    const root = open('no-such-guide');
    expect(root.querySelector('h1')?.textContent).toBe('No such guide');
    expect(links(root.querySelector('main > p'))).toEqual([['All step-by-step guides', '#/guide']]);
    expect(root.querySelector('.trail')?.textContent).not.toContain('Step');
  });

  it("takes the guide's name from the address", async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'guide/:name', component: GuidePage }], withComponentInputBinding()),
      ],
    });
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/guide/start-a-game', GuidePage);
    harness.detectChanges();
    expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toBe(
      'Start a game and invite your players',
    );
  });

  it('is open to everybody, the overview and each guide loaded when opened, a new page per guide', () => {
    const overview = routes.find((r) => r.path === 'guide')!;
    const guide = routes.find((r) => r.path === 'guide/:name')!;
    for (const route of [overview, guide]) {
      expect(route.loadComponent).toBeDefined();
      expect(route.canActivate).toBeUndefined();
    }
    expect(guide.data).toBe(NEW_PAGE_PER_PARAMS);
    // Before the catch-all, which would send them to the front page.
    expect(routes.indexOf(guide)).toBeLessThan(routes.findIndex((r) => r.path === '**'));
  });
});
