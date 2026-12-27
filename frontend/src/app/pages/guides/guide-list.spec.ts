import { describe, expect, it } from 'vitest';
import usage from '../../../../../USAGE.md' with { loader: 'text' };
import { isIconName } from '../../ui/icon-svg';
import { helpGuide, usageHtml } from '../markdown-guide';
import {
  childrenOf,
  GUIDE_GROUPS,
  GUIDES,
  guideById,
  guideHref,
  guideLink,
  nextOf,
  previousOf,
  stepOf,
  topsOf,
} from './guide-list';

/** The ids of the help's sections, which the guides link to. */
const helpIds = (() => {
  const template = document.createElement('template');
  template.innerHTML = usageHtml(usage);
  return new Set([...template.content.querySelectorAll('[id]')].map((e) => e.id));
})();

describe('the list of guides', () => {
  it('names each guide once, and each needs a guide that is on the list', () => {
    const ids = GUIDES.map((g) => g.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const guide of GUIDES) {
      if (guide.parent !== null) {
        expect(ids, guide.id).toContain(guide.parent);
      }
    }
  });

  it('leads from every guide back to one to start with, never round in a circle', () => {
    for (const guide of GUIDES) {
      const seen = new Set<string>();
      let at: string | null = guide.id;
      while (at !== null) {
        expect(seen.has(at), `${guide.id} comes back to ${at}`).toBe(false);
        seen.add(at);
        at = guideById(at)!.parent;
      }
    }
  });

  it('numbers the suggested order 1, 2, 3 and on, each guide after the one it needs', () => {
    const ordered = GUIDES.filter((g) => g.order !== null);
    expect(ordered.map((g) => g.order)).toEqual(ordered.map((_, i) => i + 1));
    for (const guide of ordered) {
      const parent = guideById(guide.parent);
      if (parent) {
        expect(parent.order!, guide.id).toBeLessThan(guide.order!);
      }
    }
  });

  it('has the suggested order: a game to play first, then the map, the characters and the play', () => {
    expect(GUIDES.filter((g) => g.order !== null).map((g) => g.id)).toEqual([
      'start-a-game',
      'first-game',
      'drawing',
      'several-maps',
      'objects',
      'walls-and-fog',
      'player-view',
      'object-generator',
      'background-generator',
      'characters',
      'hit-points',
      'initiative',
      'states',
      'dice',
      'random-tables',
      'light-and-darkness',
      'dyson-hatching',
      'people-and-roles',
      'campaign-files',
      'hex-map-picture',
      'travel-maps',
    ]);
    expect(guideById('first-game')?.milestone).toBe('You can play now');
  });

  it("has every Game Master's guide in a group, and the players' in a list of its own", () => {
    const tops = GUIDE_GROUPS.map((group) => [group.title, topsOf(group.id).map((g) => g.id)]);
    expect(tops).toEqual([
      ['First steps', ['start-a-game']],
      [
        'Your map',
        [
          'drawing',
          'several-maps',
          'objects',
          'walls-and-fog',
          'background-generator',
          'hex-map-picture',
          'travel-maps',
        ],
      ],
      ['Running the game', ['initiative', 'states', 'dice']],
      ['Characters', ['characters']],
      ['Your campaign', ['people-and-roles', 'campaign-files']],
    ]);
    expect(childrenOf('walls-and-fog').map((g) => g.id)).toEqual([
      'player-view',
      'light-and-darkness',
      'dyson-hatching',
    ]);
    expect(childrenOf(null).map((g) => g.id)).toEqual(['start-a-game']);
    expect(childrenOf(null, 'player').map((g) => g.id)).toEqual(['join-and-play']);
    expect(GUIDES.filter((g) => g.group === null).map((g) => g.id)).toEqual(['join-and-play']);
  });

  it('needs, outside its own group, only the first steps, as the overview says', () => {
    for (const guide of GUIDES) {
      const parent = guideById(guide.parent);
      if (parent && parent.group !== guide.group) {
        expect(parent.group, guide.id).toBe('first');
      }
    }
  });

  it('goes back and on in the suggested order, and nowhere from a guide outside it', () => {
    expect(previousOf('start-a-game')).toBeUndefined();
    expect(nextOf('start-a-game')?.id).toBe('first-game');
    expect(previousOf('several-maps')?.id).toBe('drawing');
    expect(nextOf('several-maps')?.id).toBe('objects');
    expect(nextOf('hex-map-picture')?.id).toBe('travel-maps');
    expect(nextOf('travel-maps')).toBeUndefined();
    expect(previousOf('join-and-play')).toBeUndefined();
    expect(nextOf('join-and-play')).toBeUndefined();
    expect(nextOf('no-such-guide')).toBeUndefined();
  });

  it('says where a guide is in the order, and nothing for one outside it', () => {
    expect(stepOf('first-game')).toBe('Step 2 of 21');
    expect(stepOf('join-and-play')).toBeNull();
    expect(stepOf('no-such-guide')).toBeNull();
  });
});

describe('guideLink', () => {
  it.each([
    ['../USAGE.md#maps', '#/help#maps'],
    ['../USAGE.md', '#/help'],
    ['drawing.md', '#/guide/drawing'],
    ['README.md', null],
    ['../README.md', null],
    ['images/x.md', null],
  ])('takes %s to %s', (href, expected) => {
    expect(guideLink(href)).toBe(expected);
  });

  it('is the address a guide has', () => {
    expect(guideHref('first-game')).toBe('#/guide/first-game');
  });
});

describe.each(GUIDES.map((g) => [g.id, g] as const))('the guide %s', (_id, guide) => {
  const markdown = guide.markdown;
  const template = document.createElement('template');
  template.innerHTML = helpGuide(markdown, guideLink).html;
  const parts = [...template.content.children];
  /** The parts under the h2 with this text, up to the next h2. */
  const section = (heading: string): Element[] => {
    const start = parts.findIndex((e) => e.tagName === 'H2' && e.textContent?.trim() === heading);
    expect(start, heading).toBeGreaterThan(0);
    const end = parts.findIndex((e, i) => i > start && e.tagName === 'H2');
    return parts.slice(start + 1, end < 0 ? undefined : end);
  };

  it('starts with its title and a sentence on what it gets you', () => {
    expect(parts[0].tagName).toBe('H1');
    expect(parts[0].textContent).toBe(guide.title);
    expect(parts[1].tagName).toBe('P');
    // The overview shows the sentence as it is, so it has no marks or links in it.
    expect(guide.goal).toBe(parts[1].textContent?.replace(/\s+/g, ' ').trim());
    expect(guide.goal).toMatch(/^[A-Z][^*`[\]]+\.$/);
  });

  it('has 3 to 6 steps, a Try it and the places in the help with more', () => {
    const steps = section('Steps').find((e) => e.tagName === 'OL')!;
    expect(steps.querySelectorAll(':scope > li').length).toBeGreaterThanOrEqual(3);
    expect(steps.querySelectorAll(':scope > li').length).toBeLessThanOrEqual(6);
    expect(section('Try it').length).toBeGreaterThan(0);
    expect(section('More in the help').some((e) => e.querySelector('a[href^="#/help#"]'))).toBe(
      true,
    );
  });

  it('takes at most 300 words, pictures still to come not counted', () => {
    const words = parts
      .filter((e) => !e.classList.contains('picture-mock'))
      .map((e) => e.textContent ?? '')
      .join(' ')
      .split(/\s+/)
      .filter(Boolean);
    expect(words.length).toBeLessThanOrEqual(300);
  });

  it('links only to sections of the help and to guides on the list, none lost on the way', () => {
    const links = [...markdown.matchAll(/(?<!!)\[[^\]]*\]\(([^)\s]+)\)/g)].map((m) => m[1]);
    expect(links.length).toBeGreaterThan(0);
    for (const href of links) {
      const target = guideLink(href);
      expect(target, href).not.toBeNull();
      if (target!.startsWith('#/help#')) {
        expect(helpIds.has(target!.slice('#/help#'.length)), href).toBe(true);
      } else {
        expect(guideById(target!.slice('#/guide/'.length)), href).toBeDefined();
      }
    }
    expect(template.content.querySelectorAll('a').length).toBe(links.length);
  });

  it('puts every picture marked slim beside the step it ends', () => {
    const slim = [...markdown.matchAll(/!\[[^\]]*\]\([^)\s]+ "[^"]*\bslim\b[^"]*"\)/g)].length;
    expect(
      template.content.querySelectorAll('li > .beside > .beside-picture img.slim').length,
    ).toBe(slim);
  });

  it("shows only the help's and the guides' own pictures, each saying what it shows, and the app's own icons", () => {
    const pictures = [...markdown.matchAll(/!\[([^\]]*)\]\(([^)\s]+)/g)];
    for (const [, shows, src] of pictures) {
      const icon = /^icon\/(.+)$/.exec(src)?.[1];
      if (icon !== undefined) {
        expect(isIconName(icon), src).toBe(true);
      } else {
        expect(src).toMatch(/^(help|guide)\/[a-z0-9-]+\.(png|jpe?g|webp)$/);
        expect(shows.length, src).toBeGreaterThan(10);
      }
    }
  });
});
