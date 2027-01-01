import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import usage from '../../../../USAGE.md' with { loader: 'text' };
import { provideBoardStore } from '../../testing/board-store';
import { routes } from '../app.routes';
import { GUIDES, guideHref } from './guides/guide-list';
import { HelpPage } from './help-page';
import { headingSlug, helpGuide, sectionHref, usageHtml } from './markdown-guide';

describe('headingSlug', () => {
  it.each([
    ['Playing', 'playing'],
    ['Random tables (GM)', 'random-tables-gm'],
    ['The PC/NPC panel', 'the-pcnpc-panel'],
    ['Controls:', 'controls'],
    ["I'm a Game Master", 'im-a-game-master'],
    ['Föremål & vapen', 'föremål--vapen'],
  ])('makes the id GitHub gives "%s"', (text, slug) => {
    expect(headingSlug(text)).toBe(slug);
  });
});

describe('usageHtml', () => {
  const html = (markdown: string) => {
    const doc = document.createElement('div');
    doc.innerHTML = usageHtml(markdown);
    return doc;
  };

  it('gives the headings ids, a number after repeated ones', () => {
    const doc = html('# Usage\n\n## Maps\n\n### Notes\n\n## Notes');
    expect([...doc.querySelectorAll('h1, h2, h3')].map((h) => h.id)).toEqual([
      'usage',
      'maps',
      'notes',
      'notes-1',
    ]);
  });

  it('keeps links to sections, opens other sites in a new tab and leaves links to source files as text', () => {
    const doc = html(
      '[Maps](#maps), [site](https://example.com) and [README.md](README.md) for setting up.',
    );
    const links = [...doc.querySelectorAll('a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['#maps', 'https://example.com']);
    expect(links[1].target).toBe('_blank');
    expect(links[1].rel).toBe('noopener');
    expect(doc.textContent?.trim()).toBe('Maps, site and README.md for setting up.');
  });

  it('keeps email links as they are, in this tab', () => {
    const link = html('Write to [me](mailto:me@example.com).').querySelector('a')!;
    expect(link.getAttribute('href')).toBe('mailto:me@example.com');
    expect(link.hasAttribute('target')).toBe(false);
  });

  it('sanitizes as any Markdown is', () => {
    const doc = html('<script>alert(1)</script>\n\n<button>Click</button>\n\n**bold**');
    expect(doc.querySelector('script, button')).toBeNull();
    expect(doc.querySelector('strong')?.textContent).toBe('bold');
  });
});

describe('helpGuide', () => {
  const guide = (markdown: string) => {
    const { html, outline } = helpGuide(markdown);
    const doc = document.createElement('div');
    doc.innerHTML = html;
    return { doc, outline };
  };

  it('makes the contents of its parts and their sections, a "(GM)" or "(admin)" a tag', () => {
    const { doc, outline } = guide(
      '# Help\n\n## Maps\n\n### Floors (GM)\n\n## Settings (GM)\n\n### Admin tools (admin)\n\n#### Deep',
    );

    expect(outline).toEqual([
      { id: 'maps', label: 'Maps', level: 2, tag: null },
      { id: 'floors-gm', label: 'Floors', level: 3, tag: 'GM' },
      { id: 'settings-gm', label: 'Settings', level: 2, tag: 'GM' },
      { id: 'admin-tools-admin', label: 'Admin tools', level: 3, tag: 'admin' },
    ]);
    // The heading keeps its id (made from its whole text), its tag shown apart.
    const floors = doc.querySelector('#floors-gm')!;
    expect(floors.textContent).toBe('Floors GM');
    expect(floors.querySelector('.tag.gm')?.textContent).toBe('GM');
    expect(doc.querySelector('#admin-tools-admin .tag.admin')?.textContent).toBe('admin');
  });

  it("makes the links between sections the help page's own addresses", () => {
    const { doc } = guide('See [Maps](#maps) and [the site](https://example.com).\n\n## Maps');
    expect([...doc.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
      '#/help#maps',
      'https://example.com',
    ]);
    expect(sectionHref('maps')).toBe('#/help#maps');
  });

  it('shows a picture still to come as a box saying what it will show and the file it waits for', () => {
    const { doc } = guide(
      'Text.\n\n![The board, with a PC](help/player-board.png "mock")\n\nMore.',
    );

    const mock = doc.querySelector('.picture-mock')!;
    expect(mock.getAttribute('role')).toBe('img');
    expect(mock.getAttribute('aria-label')).toBe('Picture to come: The board, with a PC');
    expect([...mock.children].map((part) => part.textContent)).toEqual([
      'Picture to come',
      'The board, with a PC',
      'help/player-board.png',
    ]);
    // In place of its paragraph, not inside one.
    expect(mock.parentElement).toBe(doc);
    expect(doc.querySelector('img')).toBeNull();
  });

  it('sets a small picture beside the paragraph or list item it starts, the text kept whole', () => {
    const { doc } = guide(
      '![A ring](help/turn-rings.jpg "mock small")\nWhose turn it is is ringed in gold.\n\n' +
        '- ![Doors](help/doors.jpg "small")\n  A door is filled.\n- A window.\n\n' +
        '![One](help/one.jpg "mock small")\n![Two](help/two.jpg "mock small")',
    );

    const paragraph = doc.querySelector('p')!;
    const mock = paragraph.querySelector('span.picture-mock.small')!;
    expect(mock.querySelector('.mock-file')?.textContent).toBe('help/turn-rings.jpg');
    expect(paragraph.textContent).toContain('Whose turn it is is ringed in gold.');
    // In the list item, a real small picture.
    const picture = doc.querySelector('li img')!;
    expect(picture.classList).toContain('small');
    expect(picture.getAttribute('srcset')).toBe('help/doors.jpg 2x');
    expect(doc.querySelector('li')?.textContent).toContain('A door is filled.');
    // Two pictures alone in a paragraph: both stay.
    expect([...doc.querySelectorAll('.picture-mock .mock-file')].map((f) => f.textContent)).toEqual(
      ['help/turn-rings.jpg', 'help/one.jpg', 'help/two.jpg'],
    );
  });

  it('shows a picture of the help folder lazily, and leaves out any other, which would be fetched from elsewhere', () => {
    const { doc } = guide(
      '![Here](help/join-a-game.png)\n\n![There](https://example.com/x.png)\n\n![Root](/x.png)\n\n' +
        '![Up](help/../secret.png)',
    );

    const pictures = [...doc.querySelectorAll('img')];
    expect(pictures.map((img) => img.getAttribute('srcset'))).toEqual(['help/join-a-game.png 2x']);
    expect(pictures[0].getAttribute('loading')).toBe('lazy');
    // Taken at twice the screen's size, so shown at half of it, on any screen (no src to take at its own size).
    expect(pictures[0].hasAttribute('src')).toBe(false);
    expect(pictures[0].alt).toBe('Here');
    expect(doc.querySelectorAll('p')).toHaveLength(1);
  });
});

/** The user guide as the help page shows it. */
const GUIDE = helpGuide(usage);

describe('the user guide', () => {
  const { html, outline } = GUIDE;
  const doc = document.createElement('div');
  doc.innerHTML = html;
  const ids = new Set([...doc.querySelectorAll('[id]')].map((e) => e.id));

  /** The elements of a section: from its heading to the next heading of its level or above. */
  function section(id: string): Element[] {
    const heading = doc.querySelector(`[id="${id}"]`)!;
    const level = Number(heading.tagName[1]);
    const parts: Element[] = [];
    for (let e = heading.nextElementSibling; e; e = e.nextElementSibling) {
      if (/^H[1-6]$/.test(e.tagName) && Number(e.tagName[1]) <= level) {
        break;
      }
      parts.push(e);
    }
    return parts;
  }

  it('keeps every section the guide and the app could link to before', () => {
    // The ids of USAGE.md's headings before the Start here section; "contents" is now the page's own contents.
    const before = [
      'remoterpg-help',
      'playing',
      'the-pcnpc-panel',
      'sheet-layout-gm',
      'attributes-gm',
      'derived-values-gm',
      'initiative-gm',
      'fights',
      'gear-and-weapons-gm',
      'the-objects-panel',
      'floors-gm',
      'controls',
      'fog-of-war',
      'light-and-darkness',
      'owner-gms-and-players',
      'player-view-gm',
      'hand-drawn-picture-of-the-map-gm',
      'pinging-a-spot',
      'rolling-dice',
      'maps',
      'rejoining',
      'random-tables-gm',
      'the-table-format',
      'object-generator',
      'background-generator',
      'image-library',
    ];
    for (const id of before) {
      expect(ids, id).toContain(id);
    }
  });

  it('describes the token maker', () => {
    expect(ids).toContain('token-maker');
    expect(ids).toContain('picture-tool');
  });

  it('links only to sections it has, and to the step-by-step guides', () => {
    const all = [...doc.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')];
    const guides = all.filter((link) => link.getAttribute('href')!.startsWith('#/guide'));
    expect(guides.filter((link) => link.getAttribute('href') === '#/guide').length).toBe(1);
    // A guide linked by itself is a written one.
    const written = GUIDES.filter((g) => g.markdown).map((g) => guideHref(g.id));
    for (const link of guides.filter((l) => l.getAttribute('href') !== '#/guide')) {
      expect(written).toContain(link.getAttribute('href'));
    }
    const links = all.filter((link) => !guides.includes(link));
    expect(links.length).toBeGreaterThan(30);
    for (const link of links) {
      const href = link.getAttribute('href')!;
      expect(href, link.textContent ?? '').toMatch(/^#\/help#/);
      expect(ids, href).toContain(href.slice('#/help#'.length));
    }
  });

  it('starts with a path for players and one for game masters', () => {
    const start = outline.findIndex((e) => e.id === 'start-here');
    expect(outline.slice(start, start + 3).map((e) => e.label)).toEqual([
      'Start here',
      "I'm a player",
      "I'm a Game Master",
    ]);
    expect(outline[start - 1]).toBeUndefined(); // the first part of the guide
  });

  it('gets a player going in at most 150 words, each step pointing to its details', () => {
    const parts = section('im-a-player').filter((e) => !e.classList.contains('picture-mock'));
    const words = parts
      .map((e) => e.textContent ?? '')
      .join(' ')
      .split(/\s+/)
      .filter(Boolean);
    expect(words.length).toBeLessThanOrEqual(150);
    const steps = parts.find((e) => e.tagName === 'OL')!.querySelectorAll(':scope > li');
    expect(steps.length).toBe(5);
    expect(steps[4].textContent).toContain('Your campaigns');
    expect(parts.some((e) => e.querySelector('a[href^="#/help#"]'))).toBe(true);
  });

  it("takes a game master through seven steps, as the board's Getting started card does, each with its details", () => {
    const parts = section('im-a-game-master');
    const steps = [...parts.find((e) => e.tagName === 'OL')!.querySelectorAll(':scope > li')];
    expect(steps.map((step) => step.querySelector('strong')?.textContent)).toEqual([
      'Create a game.',
      'Put a map on the board.',
      'Add the PCs.',
      'Add the NPCs.',
      'Invite the players.',
      'Give each PC to its player.',
      'Play.',
    ]);
    for (const step of steps) {
      const details = step.querySelectorAll('a[href^="#/help#"]');
      expect(details.length, step.textContent ?? '').toBeGreaterThan(0);
    }
    // Where the card sends the GM for a map, and what is there.
    for (const words of [
      'Open the Map section',
      'Background',
      'Upload...',
      'DD2VTT',
      'Library...',
      'Generate...',
    ]) {
      expect(steps[1].textContent, words).toContain(words);
    }
  });

  it('shows the pictures of Start here, none still to come there', () => {
    const startHere = [...section('im-a-player'), ...section('im-a-game-master')];
    expect(
      startHere
        .flatMap((e) => [...e.querySelectorAll('img')])
        .map((img) => img.getAttribute('srcset')),
    ).toEqual([
      'help/join-a-game.jpg 2x',
      'help/player-board.jpg 2x',
      'help/gm-tools.jpg 2x',
      'help/getting-started.jpg 2x',
      'help/invite.jpg 2x',
      'help/pc-controlled-by.jpg 2x',
    ]);
    expect(startHere.some((e) => e.querySelector('.picture-mock'))).toBe(false);
  });

  it('sets each picture of Start here in the step it shows, the slim ones beside the step', () => {
    const shown = (id: string) =>
      [
        ...section(id)
          .find((e) => e.tagName === 'OL')!
          .querySelectorAll(':scope > li'),
      ].map((li) => {
        const img = li.querySelector('img');
        const file = img?.getAttribute('srcset')?.replace(/^help\/(.+)\.jpg 2x$/, '$1');
        return !img
          ? '-'
          : li.querySelector(':scope > .beside .beside-picture img')
            ? `${file} beside`
            : file;
      });
    expect(shown('im-a-player')).toEqual(['-', 'join-a-game', '-', 'player-board', '-']);
    expect(shown('im-a-game-master')).toEqual([
      'gm-tools',
      'getting-started beside',
      '-',
      '-',
      'invite beside',
      'pc-controlled-by beside',
      '-',
    ]);
  });

  it('puts every picture marked slim beside the step it ends', () => {
    const slim = [...usage.matchAll(/!\[[^\]]*\]\([^)\s]+ "[^"]*\bslim\b[^"]*"\)/g)].length;
    expect(slim).toBeGreaterThan(0);
    expect(doc.querySelectorAll('li > .beside > .beside-picture img.slim').length).toBe(slim);
  });

  it('sets small pictures still to come beside what they show, in the reference', () => {
    const mocks = [...doc.querySelectorAll('.picture-mock')];
    expect(mocks.every((m) => m.classList.contains('small'))).toBe(true);
    expect(mocks.map((m) => m.querySelector('.mock-file')?.textContent)).toEqual([
      'help/npc-filter.jpg',
      'help/state-badges.jpg',
      'help/selected-outline.jpg',
      'help/darkness-object.jpg',
      'help/token-names.jpg',
      'help/fog-explored.jpg',
      'help/doors.jpg',
      'help/hand-drawn-pencil.jpg',
      'help/hand-drawn-pen.jpg',
      'help/ping.jpg',
      'help/placement-areas.jpg',
    ]);
  });

  it('sets small pictures beside what they show, in the reference', () => {
    // Beside the text it starts: "Whose turn it is" right after its ring.
    const ring = doc.querySelector('img.small[srcset*="help/turn-rings.jpg"]')!;
    expect(ring.closest('li')?.textContent).toContain('Whose turn it is');
  });

  it('says what each of its pictures shows (that they load is checked in the browser, e2e/help.spec.ts)', () => {
    for (const img of doc.querySelectorAll('img')) {
      expect(img.alt.length, img.getAttribute('srcset')!).toBeGreaterThan(20);
    }
  });

  it("keeps a campaign's settings apart from creating it", () => {
    const settings = section('campaign-settings-gm')
      .map((e) => e.textContent)
      .join(' ');
    for (const text of ['Download System', 'Import as new campaign', 'Use the picture of a map']) {
      expect(settings).toContain(text);
    }
    expect(section('admin-tools-admin')[0].textContent).toContain('Manage users');
    // Playing's first step creates the game and points there.
    const creating = section('playing')
      .find((e) => e.tagName === 'OL')!
      .querySelector('li')!;
    const text = creating.textContent?.replace(/\s+/g, ' ');
    expect(text).toContain('Create campaign as Game Master');
    expect(text).not.toContain('Download System');
    expect(text).not.toContain('Manage users');
    expect(creating.querySelector('a')?.getAttribute('href')).toBe('#/help#campaign-settings-gm');
  });

  it('tags the sections for game masters and for admins in its contents', () => {
    const entry = (id: string) => outline.find((e) => e.id === id);
    expect(entry('sheet-layout-gm')).toMatchObject({ label: 'Sheet layout', tag: 'GM', level: 3 });
    expect(entry('random-tables-gm')).toMatchObject({
      label: 'Random tables',
      tag: 'GM',
      level: 2,
    });
    expect(entry('admin-tools-admin')).toMatchObject({ label: 'Admin tools', tag: 'admin' });
    expect(entry('maps')).toMatchObject({ tag: null });
    expect(outline.some((e) => /\((GM|admin)\)/.test(e.label))).toBe(false);
    // A heading over a table ends in a colon; its entry does not.
    expect(entry('controls')).toMatchObject({ label: 'Controls', level: 3 });
  });
});

/** What the page reads of an IntersectionObserverEntry. */
interface Watched {
  isIntersecting: boolean;
  target: Element;
  boundingClientRect: { top: number };
}

describe('HelpPage', () => {
  let wide: boolean;
  let mediaChanged: ((event: { matches: boolean }) => void) | undefined;
  let scrolled: string[];
  let observed: ((entries: Watched[]) => void) | undefined;
  let watched: string[];
  let disconnected: boolean;

  beforeEach(() => {
    wide = true;
    mediaChanged = undefined;
    scrolled = [];
    observed = undefined;
    watched = [];
    disconnected = false;
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: wide,
      media: query,
      addEventListener: (_: string, listener: (event: { matches: boolean }) => void) => {
        mediaChanged = listener;
      },
      removeEventListener: vi.fn(),
    }));
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: (entries: Watched[]) => void) {
          observed = callback;
        }
        observe(heading: Element) {
          watched.push(heading.id);
        }
        disconnect() {
          disconnected = true;
        }
      },
    );
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this.id);
    };
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete (Element.prototype as Partial<Element>).scrollIntoView;
  });

  /** The help page at its route, opened at the address. */
  async function open(url = '/help') {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'help', component: HelpPage }]),
        ...provideBoardStore({ me: signal(null) }),
      ],
    });
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url, HelpPage);
    await harness.fixture.whenStable();
    harness.detectChanges();
    const root = harness.routeNativeElement!;
    const details = () => root.querySelector<HTMLDetailsElement>('nav#contents details')!;
    const router = TestBed.inject(Router);
    return { harness, root, details, router };
  }

  it('shows the user guide, speaking to the people playing', async () => {
    const { root } = await open();
    expect(root.querySelector('h1')?.textContent).toBe('RemoteRPG help');
    expect(root.textContent).not.toContain('This file');
    expect(root.textContent).not.toContain('README.md');
  });

  it('lists every part and section in its contents, sections under their parts, with their tags', async () => {
    const { root } = await open();
    const entries = [...root.querySelectorAll('nav#contents li')];
    expect(entries.length).toBe(GUIDE.outline.length);
    const sheet = entries.find((li) => li.textContent?.includes('Sheet layout'))!;
    expect(sheet.classList).toContain('sub');
    expect(sheet.querySelector('a')?.getAttribute('href')).toBe('#/help#sheet-layout-gm');
    expect(sheet.querySelector('.tag')?.textContent).toBe('GM');
    const maps = entries.find((li) => li.querySelector('a')?.textContent === 'Maps')!;
    expect(maps.classList).not.toContain('sub');
    expect(maps.querySelector('.tag')).toBeNull();
  });

  it('keeps the contents open beside the guide on a wide window', async () => {
    const { details } = await open();
    expect(details().open).toBe(true);
  });

  it('folds the contents up above the guide on a narrow window, and again after a section is picked', async () => {
    wide = false;
    const { harness, root, details, router } = await open();
    expect(details().open).toBe(false);

    // As a click on Contents does: the browser unfolds it, then says so.
    details().open = true;
    details().dispatchEvent(new Event('toggle'));
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(details().open).toBe(true);

    root.querySelector<HTMLAnchorElement>('nav#contents a[href="#/help#fog-of-war"]')!.click();
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(scrolled).toEqual(['fog-of-war']);
    expect(details().open).toBe(false);
    expect(router.url).toBe('/help#fog-of-war');
  });

  it('follows the window from narrow to wide', async () => {
    wide = false;
    const { harness, details } = await open();
    mediaChanged!({ matches: true });
    harness.detectChanges();
    expect(details().open).toBe(true);
  });

  it('scrolls to a section linked in the guide, and puts it in the address', async () => {
    const { harness, root, router } = await open();
    const link = root.querySelector<HTMLAnchorElement>('.guide a[href="#/help#maps"]')!;

    const click = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    link.dispatchEvent(click);
    await harness.fixture.whenStable();

    expect(click.defaultPrevented).toBe(true);
    expect(scrolled).toEqual(['maps']);
    expect(router.url).toBe('/help#maps');
  });

  it('leaves a link opened in another tab to the browser', async () => {
    const { root } = await open();
    const link = root.querySelector<HTMLAnchorElement>('.guide a[href="#/help#maps"]')!;
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
    link.addEventListener('click', (event) => {
      expect(event.defaultPrevented).toBe(false);
      event.preventDefault(); // instead of the browser
    });
    link.dispatchEvent(click);
    expect(scrolled).toEqual([]);
  });

  it('opens at the section its address names', async () => {
    const { root } = await open('/help#sheet-layout-gm');
    expect(scrolled).toEqual(['sheet-layout-gm']);
    expect(root.querySelector('nav#contents a[aria-current]')?.getAttribute('href')).toBe(
      '#/help#sheet-layout-gm',
    );
  });

  it('scrolls to the section of an address changed while it is open', async () => {
    const { harness } = await open('/help#maps');
    await harness.navigateByUrl('/help#fog-of-war');
    await harness.fixture.whenStable();
    expect(scrolled).toEqual(['maps', 'fog-of-war']);
  });

  it('ignores an address naming no section', async () => {
    await open('/help#nothing-here');
    expect(scrolled).toEqual([]);
  });

  it('marks the section being read in its contents', async () => {
    const { harness, root } = await open();
    // It watches every part's and section's heading, and stops once the page is closed.
    expect(watched).toEqual(GUIDE.outline.map((e) => e.id));
    const heading = root.querySelector('#rolling-dice')!;
    observed!([{ isIntersecting: true, target: heading, boundingClientRect: { top: 40 } }]);
    harness.detectChanges();
    const current = root.querySelectorAll('nav#contents a[aria-current]');
    expect(current).toHaveLength(1);
    expect(current[0].getAttribute('href')).toBe('#/help#rolling-dice');
    expect(current[0].getAttribute('aria-current')).toBe('location');

    // After a jump, a part's heading and its first section's come up together: the part's is the one being read.
    observed!([
      {
        isIntersecting: true,
        target: root.querySelector('#name')!,
        boundingClientRect: { top: 90 },
      },
      {
        isIntersecting: true,
        target: root.querySelector('#campaign-settings-gm')!,
        boundingClientRect: { top: 10 },
      },
      { isIntersecting: false, target: heading, boundingClientRect: { top: -400 } },
    ]);
    harness.detectChanges();
    expect(root.querySelector('nav#contents a[aria-current]')?.getAttribute('href')).toBe(
      '#/help#campaign-settings-gm',
    );

    harness.fixture.destroy();
    expect(disconnected).toBe(true);
  });

  it('keeps the section being read in the middle half of its contents, the sections around it in sight', async () => {
    const { harness, root } = await open();
    // The contents stuck to the top of a page read far down, 800px high, scrolling as a browser does (never above
    // their top), each entry 20px. As in a browser, the entries' offsetTop counts from the sticky contents, and
    // theirs from the top of the page.
    const nav = root.querySelector<HTMLElement>('nav#contents')!;
    let scrollTop = 0;
    Object.defineProperties(nav, {
      offsetTop: { value: 40_000 },
      clientHeight: { value: 800 },
      scrollTop: { get: () => scrollTop, set: (top: number) => (scrollTop = Math.max(0, top)) },
      getBoundingClientRect: { value: () => ({ top: 0 }) },
    });
    nav.querySelectorAll('li a').forEach((entry, i) =>
      Object.defineProperties(entry, {
        offsetTop: { value: 20 * i },
        offsetHeight: { value: 20 },
        getBoundingClientRect: { value: () => ({ top: 20 * i - scrollTop }) },
      }),
    );
    const outline = GUIDE.outline;
    expect(outline.length).toBeGreaterThan(40);
    const read = (i: number) => {
      const heading = root.querySelector(`[id="${outline[i].id}"]`)!;
      observed!([{ isIntersecting: true, target: heading, boundingClientRect: { top: 0 } }]);
      harness.detectChanges();
    };

    read(15); // 300px down: in the middle half
    expect(scrollTop).toBe(0);
    // 700px down, in sight but with the sections after it hidden below: it comes to the middle.
    read(35);
    expect(scrollTop).toBe(300);
    read(30); // 600px down, 300px into what shows: in the middle half again
    expect(scrollTop).toBe(300);
    read(5); // above what shows: back to the top
    expect(scrollTop).toBe(0);
  });

  it('asks above its contents what is unclear or missing, with the way to tell it', async () => {
    const { root } = await open();
    const asks = root.querySelector('nav#contents > .unclear')!;
    expect(asks.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Something unclear or missing? Tell me',
    );
    expect(asks.nextElementSibling?.tagName).toBe('DETAILS'); // in sight on a narrow window too
    const link = asks.querySelector('a')!;
    expect(link.getAttribute('href')).toBe('#/feedback');
    expect(link.getAttribute('aria-label')).toBe('Tell me what is unclear or missing');
  });

  it('starts with the links to the guides, feedback, About and the terms, Help marked, and the way back home, and ends with it', async () => {
    const { root } = await open();
    const nav = root.querySelector('main > app-support-nav')!;
    expect([...nav.querySelectorAll('nav a')].map((a) => a.getAttribute('href'))).toEqual([
      '#/help',
      '#/guide',
      '#/feedback',
      '#/about',
      '#/terms',
    ]);
    expect(nav.querySelector('a[aria-current]')?.textContent).toBe('Help');
    expect(nav.querySelector('a.back')?.getAttribute('href')).toBe('#/');
    const end = root.querySelector('main > app-support-nav.end:last-child');
    expect(end?.querySelector('nav')).toBeNull();
    expect(end?.querySelector('a.back')?.getAttribute('href')).toBe('#/');
  });

  it('is open to everybody, without a guard', () => {
    const route = routes.find((r) => r.path === 'help');
    expect(route?.loadComponent).toBeDefined();
    expect(route?.canActivate).toBeUndefined();
  });
});
