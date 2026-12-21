import { Component, ErrorHandler } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HELP_TAB, HelpTabLink, inHelpTab } from './help-tab';

@Component({
  imports: [HelpTabLink],
  template: `<a href="#/help#safety-tools" appHelpTab>How the safety card works</a>`,
})
class Host {}

/** The link, rendered, a stand-in for window.open that records what it is asked, and the errors the app got. */
function render(): { link: HTMLAnchorElement; open: ReturnType<typeof vi.fn>; errors: unknown[] } {
  const errors: unknown[] = [];
  TestBed.configureTestingModule({
    providers: [
      { provide: ErrorHandler, useValue: { handleError: (e: unknown) => errors.push(e) } },
    ],
  });
  const open = vi.fn();
  vi.spyOn(window, 'open').mockImplementation(open);
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  return { link: (fixture.nativeElement as HTMLElement).querySelector('a')!, open, errors };
}

/** Clicks the link as described and says whether the browser was left to follow it. */
function click(link: HTMLAnchorElement, init: MouseEventInit = {}): boolean {
  return link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init }));
}

describe('HelpTabLink', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.name = '';
  });

  it('opens a plain click in the one help tab, by a script, so that the tab can close itself again', () => {
    const { link, open } = render();
    expect(click(link)).toBe(false);
    expect(open).toHaveBeenCalledExactlyOnceWith(link.href, HELP_TAB);
    expect(link.href).toMatch(/#\/help#safety-tools$/);
  });

  it('leaves the help tab no handle on the board, as rel="noopener" did, while it keeps its name', () => {
    const tab = { opener: window as Window | null } as unknown as Window; // a new tab starts with the board as opener
    const { link, open } = render();
    open.mockReturnValue(tab);

    click(link);

    expect(open).toHaveBeenCalledExactlyOnceWith(link.href, HELP_TAB); // no noopener feature: that would lose the name
    expect(tab.opener).toBeNull();
  });

  it('opens nothing more when the browser gives no tab back (a blocked pop-up)', () => {
    const { link, open, errors } = render();
    open.mockReturnValue(null);
    click(link);
    expect(open).toHaveBeenCalledTimes(1);
    expect(errors).toEqual([]);
  });

  it("goes on quietly when the reused tab still shows another site's page, whose opener cannot be set", () => {
    const tab = {} as Window;
    Object.defineProperty(tab, 'opener', {
      set: () => {
        throw new DOMException(
          'Blocked a frame from accessing a cross-origin frame.',
          'SecurityError',
        );
      },
    });
    const { link, open, errors } = render();
    open.mockReturnValue(tab);
    click(link);
    expect(open).toHaveBeenCalledTimes(1);
    expect(errors).toEqual([]);
  });

  it('marks the link noopener for the clicks left to the browser, which a named target would give a handle', () => {
    expect(render().link.getAttribute('rel')).toBe('noopener');
  });

  it('names the help tab as its target, so the browser reuses it should the click go past the script', () => {
    expect(render().link.getAttribute('target')).toBe(HELP_TAB);
  });

  it.each([
    ['Ctrl', { ctrlKey: true }],
    ['Cmd', { metaKey: true }],
    ['Shift', { shiftKey: true }],
    ['Alt', { altKey: true }],
    ['the middle button', { button: 1 }],
  ])('leaves a click with %s to the browser, a tab or window of its own as asked', (_, init) => {
    const { link, open } = render();
    expect(click(link, init)).toBe(true);
    expect(open).not.toHaveBeenCalled();
  });

  it('leaves alone a click something else already handled', () => {
    const { link, open } = render();
    link.addEventListener('click', (event) => event.preventDefault(), { capture: true });
    click(link);
    expect(open).not.toHaveBeenCalled();
  });
});

describe('inHelpTab', () => {
  afterEach(() => (window.name = ''));

  it('tells the help tab the board opened by its name, wherever it has gone since', () => {
    expect(inHelpTab()).toBe(false);
    window.name = HELP_TAB;
    expect(inHelpTab()).toBe(true);
    window.name = 'another';
    expect(inHelpTab()).toBe(false);
  });
});
