import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { PICTURE_TOOL_TAB, PictureToolTabLink } from './picture-tool-tab';

@Component({
  imports: [PictureToolTabLink],
  template: `<a href="#/picture-tool" appPictureToolTab>Picture tool</a>`,
})
class Host {}

describe('PictureToolTabLink', () => {
  afterEach(() => vi.restoreAllMocks());

  // What every such link does is tested with the help tab's (help-tab.spec.ts).
  it.each([
    { me: { participantId: 'p1' }, name: `${PICTURE_TOOL_TAB}p1` },
    { me: null, name: PICTURE_TOOL_TAB },
  ])('opens by a script, which takes the campaign along, in the tab $name', ({ me, name }) => {
    TestBed.configureTestingModule({ providers: provideBoardStore({ me: signal(me) }) });
    const open = vi.spyOn(window, 'open').mockReturnValue({ opener: window } as unknown as Window);
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const link = (fixture.nativeElement as HTMLElement).querySelector('a')!;
    link.click();
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
    expect(open.mock.calls).toEqual([
      [link.href, name],
      [link.href, name],
    ]);
  });
});
