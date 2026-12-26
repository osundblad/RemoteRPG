import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NoticeService } from '../ui/notices';
import { LIBRARY_TAB, LIBRARY_TAB_TAKEN_TEXT, LibraryTabLink } from './library-tab';

@Component({
  imports: [LibraryTabLink],
  template: `<a href="#/library" appLibraryTab>Image library</a>`,
})
class Host {}

/** The link, rendered. What every such link does is tested with the help tab's (help-tab.spec.ts). */
function render(): HTMLAnchorElement {
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  return (fixture.nativeElement as HTMLElement).querySelector('a')!;
}

describe('LibraryTabLink', () => {
  afterEach(() => vi.restoreAllMocks());

  it('opens the library in its one tab at every click, with no handle on this page', () => {
    const tab = { opener: window as Window | null } as unknown as Window;
    const open = vi.spyOn(window, 'open').mockReturnValue(tab);
    const link = render();

    link.click();
    link.click();

    expect(open.mock.calls).toEqual([
      [link.href, LIBRARY_TAB],
      [link.href, LIBRARY_TAB],
    ]);
    expect(tab.opener).toBeNull();
    expect([link.target, link.rel]).toEqual([LIBRARY_TAB, 'noopener']);
  });

  it('says that the library could not open when its tab shows another site and a new one is blocked', () => {
    const otherSite = Object.defineProperty({}, 'opener', {
      set: () => {
        throw new DOMException('Blocked', 'SecurityError');
      },
    }) as Window;
    vi.spyOn(window, 'open').mockReturnValueOnce(otherSite).mockReturnValueOnce(null);

    render().click();

    const notices = TestBed.inject(NoticeService);
    expect(notices.notices().map((n) => n.text)).toEqual([LIBRARY_TAB_TAKEN_TEXT]);
    notices.clear();
  });
});
