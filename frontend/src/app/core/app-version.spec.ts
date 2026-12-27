import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, Routes } from '@angular/router';
import { NoticeService } from '../ui/notices';
import { UnsavedWork } from '../ui/unsaved-work';
import {
  AppVersionService,
  BOARD_AWAY_RELOAD_MS,
  buildOf,
  isCodeMissing,
  isTyping,
  NEW_VERSION_TEXT,
  PageLoad,
  SAVE_FIRST_TEXT,
  VERSION_CHECK_EVERY_MS,
  versionLine,
} from './app-version';
import { LimitsService } from './limits';
import { BoardSocketService } from './board-socket.service';

@Component({ template: '' })
class Blank {}

/** What a browser says when a page's code is no longer on the server. */
const MISSING_CODE = new TypeError(
  'Failed to fetch dynamically imported module: https://eris.se/chunk-ABCDEFGH.js',
);

const routes: Routes = [
  { path: '', component: Blank },
  { path: 'board', component: Blank },
  { path: 'other', component: Blank },
  { path: 'campaign', loadComponent: () => Promise.reject(MISSING_CODE) },
];

const RUNNING = ['main-AAAAAAAA.js', 'styles-BBBBBBBB.css'];
const NEWER = ['main-CCCCCCCC.js', 'styles-BBBBBBBB.css'];

/** A page naming the build's files, as index.html does. */
function pageOf(names: readonly string[]): string {
  const tags = names.map((name) =>
    name.endsWith('.js')
      ? `<script src="${name}" type="module"></script>`
      : `<link rel="stylesheet" href="${name}">`,
  );
  return `<!doctype html><html><head><link rel="icon" href="favicon.ico">${tags.join('')}</head><body></body></html>`;
}

function parse(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

describe('buildOf', () => {
  it("names a page's hashed main script and styles, sorted, and nothing else", () => {
    expect(buildOf(parse(pageOf(['styles-7TPPFDOW.css', 'main-U7V6TMID.js'])))).toBe(
      'main-U7V6TMID.js styles-7TPPFDOW.css',
    );
  });

  it('is empty for the dev server, and for a page that names no build (an error page)', () => {
    expect(buildOf(parse(pageOf(['main.js', 'styles.css', 'polyfills.js'])))).toBe('');
    expect(buildOf(parse('<html><body>502 Bad Gateway</body></html>'))).toBe('');
  });
});

describe('versionLine', () => {
  const commit = 'c570d8df0123456789abcdef0123456789abcdef';

  it("says the build's day and short commit, and its time in the title", () => {
    expect(versionLine({ builtAt: '2026-12-15T05:41:23Z', commit })).toEqual({
      text: 'Version 2026-12-15 · c570d8df',
      title: 'Built 2026-12-15 05:41 UTC from commit c570d8df',
    });
  });

  it("keeps a stage build's mark for changes not committed", () => {
    expect(versionLine({ builtAt: '2026-12-15T05:41:23Z', commit: commit + '-dirty' }).text).toBe(
      'Version 2026-12-15 · c570d8df-dirty',
    );
  });

  it('says only when for a build of no known commit', () => {
    expect(versionLine({ builtAt: '2026-12-15T05:41:23Z', commit: null })).toEqual({
      text: 'Version 2026-12-15',
      title: 'Built 2026-12-15 05:41 UTC',
    });
  });

  it("gives UTC's day and time, as the deploy tags do, wherever the browser is", () => {
    expect(versionLine({ builtAt: '2026-12-16T00:30:00+01:00', commit }).title).toBe(
      'Built 2026-12-15 23:30 UTC from commit c570d8df',
    );
  });
});

describe('isTyping and isCodeMissing', () => {
  it('tells fields that take text from other controls', () => {
    const field = (html: string) => parse(`<body>${html}</body>`).body.firstElementChild;
    expect(isTyping(field('<textarea></textarea>'))).toBe(true);
    expect(isTyping(field('<input type="text">'))).toBe(true);
    expect(isTyping(field('<input type="number">'))).toBe(true);
    expect(isTyping(field('<input type="checkbox">'))).toBe(false);
    expect(isTyping(field('<button></button>'))).toBe(false);
    expect(isTyping(null)).toBe(false);
  });

  it("tells each browser's words for a page's code that is not there", () => {
    expect(isCodeMissing(MISSING_CODE)).toBe(true);
    expect(isCodeMissing(new TypeError('error loading dynamically imported module: x.js'))).toBe(
      true,
    );
    expect(isCodeMissing(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(isCodeMissing(new Error('Cannot read properties of undefined'))).toBe(false);
    expect(isCodeMissing('dynamically imported module')).toBe(false);
  });
});

describe('AppVersionService', () => {
  /** What the server answers: its page's build ("down": an error page), and whether the new main script is there. */
  let served: { page: readonly string[] | 'down'; scriptThere: boolean };
  let fetched: string[];
  let reload: ReturnType<typeof vi.fn>;
  let visibility: DocumentVisibilityState;

  beforeEach(() => {
    served = { page: RUNNING, scriptThere: true };
    fetched = [];
    visibility = 'visible';
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibility,
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === '/api/limits') {
          return Response.json({});
        }
        fetched.push(init?.method === 'HEAD' ? `HEAD ${url}` : url);
        if (url === 'index.html') {
          return served.page === 'down'
            ? new Response('<html><body>502 Bad Gateway</body></html>', { status: 200 })
            : new Response(pageOf(served.page), { status: 200 });
        }
        return new Response(null, { status: served.scriptThere ? 200 : 404 });
      }),
    );
    reload = vi.fn();
    TestBed.configureTestingModule({
      providers: [provideRouter(routes), { provide: PageLoad, useValue: { reload } }],
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    document.head.querySelectorAll('[data-build]').forEach((element) => element.remove());
    sessionStorage.clear();
    // The document's own visibilityState again
    delete (document as { visibilityState?: unknown }).visibilityState;
  });

  /** The service in a page of the build given (none: the dev server's page), started. */
  function start(names: readonly string[] = RUNNING): AppVersionService {
    for (const name of names) {
      const element = document.createElement(name.endsWith('.js') ? 'script' : 'link');
      element.setAttribute(name.endsWith('.js') ? 'src' : 'href', name);
      element.setAttribute('data-build', '');
      document.head.append(element);
    }
    const version = TestBed.inject(AppVersionService);
    version.start();
    return version;
  }

  const told = () => TestBed.inject(NoticeService).notices();
  const settle = () => new Promise((resolve) => setTimeout(resolve));

  it('asks for the limits too, as one raised meanwhile is told by no refusal', async () => {
    const refresh = vi.spyOn(TestBed.inject(LimitsService), 'refresh').mockResolvedValue();
    const version = start();
    refresh.mockClear();

    await version.check(true);
    expect(refresh).toHaveBeenCalledTimes(1);

    await version.check(); // asked just now
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('tells of a newer build the server names, once its script is there, with Reload', async () => {
    const version = start();
    served.page = NEWER;

    await version.check(true);
    TestBed.tick();

    expect(version.available()).toBe(true);
    expect(fetched).toEqual(['index.html', 'HEAD main-CCCCCCCC.js']);
    expect(told()).toEqual([expect.objectContaining({ kind: 'info', text: NEW_VERSION_TEXT })]);
    expect(told()[0].action?.label).toBe('Reload');

    await version.check(true); // the same news again: no second notice
    TestBed.tick();
    expect(told()).toHaveLength(1);
  });

  it('takes the news back when the build this page runs is served again (a deploy undone)', async () => {
    const version = start();
    served.page = NEWER;
    await version.check(true);
    TestBed.tick();

    served.page = RUNNING;
    await version.check(true);
    TestBed.tick();

    expect(version.available()).toBe(false);
    expect(told()).toEqual([]);
  });

  it('takes no news from what it cannot tell: an error page, or a new script not there yet', async () => {
    const version = start();
    served.page = 'down';
    await version.check(true);
    expect(version.available()).toBe(false);

    served = { page: NEWER, scriptThere: false };
    await version.check(true);
    expect(version.available()).toBe(false);

    vi.mocked(fetch).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await version.check(true);
    expect(version.available()).toBe(false);
  });

  it('never asks on the dev server, whose page names no build', async () => {
    const version = start([]);
    served.page = NEWER;

    await version.check(true);

    expect(fetched).toEqual([]);
    expect(version.available()).toBe(false);
  });

  it('asks at most once a minute unless forced', async () => {
    const version = start();
    await version.check();
    await version.check();
    expect(fetched).toEqual(['index.html']);

    await version.check(true);
    expect(fetched).toEqual(['index.html', 'index.html']);
  });

  it('asks when the board connects again after losing its connection, and on each page opened', async () => {
    start();
    const socket = TestBed.inject(BoardSocketService);
    socket.state.set('connecting');
    TestBed.tick();
    socket.state.set('connected'); // the first connection: nothing to ask
    TestBed.tick();
    await settle();
    expect(fetched).toEqual([]);

    socket.state.set('connecting'); // lost, as when a deploy restarts the server
    TestBed.tick();
    socket.state.set('connected');
    TestBed.tick();
    await settle();
    expect(fetched).toEqual(['index.html']);

    await TestBed.inject(Router).navigateByUrl('/other');
    socket.state.set('connecting');
    TestBed.tick();
    socket.state.set('connected');
    TestBed.tick();
    await settle();
    expect(fetched).toEqual(['index.html', 'index.html']); // the page opened within the minute did not ask
  });

  it('asks every 15 minutes while the page is in sight', async () => {
    vi.useFakeTimers();
    const version = start();
    served.page = NEWER;

    visibility = 'hidden';
    await vi.advanceTimersByTimeAsync(VERSION_CHECK_EVERY_MS);
    expect(fetched).toEqual([]);

    visibility = 'visible';
    await vi.advanceTimersByTimeAsync(VERSION_CHECK_EVERY_MS);
    expect(version.available()).toBe(true);
  });

  it('holds the notice while something is typed, and shows it once the typing is left', async () => {
    const version = start();
    const field = document.createElement('input');
    document.body.append(field);
    field.focus();
    served.page = NEWER;

    await version.check(true);
    TestBed.tick();
    expect(told()).toEqual([]);

    field.blur();
    await settle();
    expect(told().map((n) => n.text)).toEqual([NEW_VERSION_TEXT]);
    field.remove();
  });

  describe('Reload', () => {
    it('saves first what waits to save by itself, then loads the page again', async () => {
      const version = start();
      const order: string[] = [];
      TestBed.inject(UnsavedWork).trackPendingSave(async () => {
        order.push('saved');
      });
      reload.mockImplementation(() => order.push('reloaded'));

      await version.reload();

      expect(order).toEqual(['saved', 'reloaded']);
      expect(reload).toHaveBeenCalledWith(undefined);
    });

    it('refuses while drafts are unsaved, and says what to do', async () => {
      const version = start();
      TestBed.inject(UnsavedWork).trackDrafts(signal(true));

      await version.reload();

      expect(reload).not.toHaveBeenCalled();
      expect(told()).toEqual([expect.objectContaining({ kind: 'warning', text: SAVE_FIRST_TEXT })]);
    });

    it("is the notice's button", async () => {
      const version = start();
      served.page = NEWER;
      await version.check(true);
      TestBed.tick();

      TestBed.inject(NoticeService).act(told()[0].id);
      await settle();

      expect(reload).toHaveBeenCalled();
    });
  });

  describe('opening another page', () => {
    it('loads the page anew with the new version once one is out', async () => {
      const version = start();
      const router = TestBed.inject(Router);
      await router.navigateByUrl('/board');
      served.page = NEWER;
      await version.check(true);

      await router.navigateByUrl('/other');
      await settle();

      expect(reload).toHaveBeenCalledWith('/other');
    });

    it('stays on the same page for a change of its query only, and without a new version', async () => {
      const version = start();
      const router = TestBed.inject(Router);
      await router.navigateByUrl('/board');
      await router.navigateByUrl('/other'); // no new version yet
      await router.navigateByUrl('/board');
      served.page = NEWER;
      await version.check(true);

      await router.navigateByUrl('/board?map=2');
      await settle();

      expect(reload).not.toHaveBeenCalled();
    });

    it('loads a page anew whose code is no longer there, but only once in a while for the same page', async () => {
      start([]); // also on a page that cannot tell its build
      const router = TestBed.inject(Router);

      await router.navigateByUrl('/campaign').catch(() => false);
      await settle();
      expect(reload).toHaveBeenCalledWith('/campaign');

      // The page loaded anew, and its code still not there: it does not load again and again
      TestBed.resetTestingModule();
      reload = vi.fn();
      TestBed.configureTestingModule({
        providers: [provideRouter(routes), { provide: PageLoad, useValue: { reload } }],
      });
      start([]);
      await TestBed.inject(Router)
        .navigateByUrl('/campaign')
        .catch(() => false);
      await settle();
      expect(reload).not.toHaveBeenCalled();
    });
  });

  describe('coming back in sight', () => {
    const asked = () => fetched.filter((url) => url === 'index.html').length;

    /** Out of sight for the time given, and back: it asks at once, whatever it asked before. */
    async function hideFor(awayMs: number): Promise<void> {
      const before = asked();
      visibility = 'hidden';
      document.dispatchEvent(new Event('visibilitychange'));
      vi.setSystemTime(Date.now() + awayMs);
      visibility = 'visible';
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.waitFor(() => expect(asked()).toBe(before + 1));
    }

    /** On the page given, a new version out, then out of sight for the time given and back. */
    async function awayAndBack(page: string, awayMs: number): Promise<void> {
      vi.useFakeTimers({ toFake: ['Date'] });
      const version = start();
      await TestBed.inject(Router).navigateByUrl(page);
      served.page = NEWER;
      await version.check(true);
      await hideFor(awayMs);
    }

    it('loads the new version at once on a page other than the board', async () => {
      await awayAndBack('/other', 1000);

      await vi.waitFor(() => expect(reload).toHaveBeenCalledWith(undefined));
    });

    it('does not with drafts unsaved', async () => {
      TestBed.inject(UnsavedWork).trackDrafts(signal(true));

      await awayAndBack('/other', 1000);
      await settle();

      expect(reload).not.toHaveBeenCalled();
    });

    it('does not with something open that would be lost, but Reload does', async () => {
      TestBed.inject(UnsavedWork).trackOpen(signal(true));

      await awayAndBack('/other', 1000);
      await settle();
      expect(reload).not.toHaveBeenCalled();

      await TestBed.inject(AppVersionService).reload();
      expect(reload).toHaveBeenCalledOnce();
    });

    it('loads it on the board only after an hour away', async () => {
      await awayAndBack('/board', BOARD_AWAY_RELOAD_MS - 60_000);
      await settle();
      expect(reload).not.toHaveBeenCalled();

      await hideFor(BOARD_AWAY_RELOAD_MS);

      await vi.waitFor(() => expect(reload).toHaveBeenCalledWith(undefined));
    });
  });
});
