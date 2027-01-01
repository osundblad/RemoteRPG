import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setTabParticipant } from './tab-login';
import { provideBoardStore } from '../../testing/board-store';
import { PICTURE_TOOL_TAB, PictureToolTabLink } from './picture-tool-tab';

@Component({
  imports: [PictureToolTabLink],
  template: `<a href="#/picture-tool" appPictureToolTab>Picture tool</a>`,
})
class Host {}

describe('PictureToolTabLink', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    setTabParticipant(null);
  });

  // What every such link does is tested with the help tab's (help-tab.spec.ts).
  it.each([
    { me: { participantId: 'p1' }, login: 'p1', name: `${PICTURE_TOOL_TAB}p1` },
    // The login is not read back yet, or could not be: still no tab of another campaign.
    { me: null, login: 'p2', name: `${PICTURE_TOOL_TAB}p2` },
    { me: null, login: null, name: PICTURE_TOOL_TAB },
  ])(
    'opens by a script, which takes the campaign along, in the tab $name',
    ({ me, login, name }) => {
      setTabParticipant(login);
      TestBed.configureTestingModule({ providers: provideBoardStore({ me: signal(me) }) });
      const open = vi
        .spyOn(window, 'open')
        .mockReturnValue({ opener: window } as unknown as Window);
      const fixture = TestBed.createComponent(Host);
      fixture.detectChanges();
      const link = (fixture.nativeElement as HTMLElement).querySelector('a')!;
      link.click();
      link.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }),
      );
      expect(open.mock.calls).toEqual([
        [link.href, name],
        [link.href, name],
      ]);
    },
  );
});
