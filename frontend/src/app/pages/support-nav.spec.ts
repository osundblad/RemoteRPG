import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { SessionInfo } from '../core/models';
import { setTabParticipant } from '../core/tab-login';
import { SupportNav, SupportPage } from './support-nav';

@Component({
  imports: [SupportNav],
  template: `<app-support-nav [current]="current()" [end]="end()" />`,
})
class Host {
  readonly current = signal<SupportPage | undefined>(undefined);
  readonly end = signal(false);
}

const me: SessionInfo = {
  sessionId: 's',
  sessionName: 'Dragons',
  joinCode: 'ABCD2345',
  participantId: 'p',
  displayName: 'Ada',
  role: 'GM',
  rejoinKey: 'k',
};

/** The bar, on the support page given, for a tab in a campaign or not; at the page's bottom when end. */
function render(current?: SupportPage, inCampaign = false, end = false): HTMLElement {
  TestBed.configureTestingModule({
    providers: provideBoardStore({ me: signal(inCampaign ? me : null) }),
  });
  const fixture = TestBed.createComponent(Host);
  fixture.componentInstance.current.set(current);
  fixture.componentInstance.end.set(end);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

/** The way back: its word, what it says to a screen reader, and where it goes. */
function back(root: HTMLElement): [string | undefined, string | null, string | null] {
  const link = root.querySelector('a.back');
  return [
    link?.textContent?.trim(),
    link?.getAttribute('aria-label') ?? null,
    link?.getAttribute('href') ?? null,
  ];
}

describe('SupportNav', () => {
  afterEach(() => setTabParticipant(null));

  it('links to each support page, with what it is for, in the order of the home page', () => {
    const links = [...render().querySelectorAll('nav a')];
    expect(links.map((a) => `${a.textContent} ${a.getAttribute('href')}`)).toEqual([
      'Help #/help',
      'Step-by-step guides #/guide',
      'About #/about',
      'Terms & privacy #/terms',
    ]);
    expect(links.map((a) => a.getAttribute('title'))).toEqual([
      'How everything works',
      'One topic a page, with pictures, in a suggested order',
      'Who made it, and the open source it is made with',
      'The rules of this server, and what it keeps about you',
    ]);
  });

  it('marks the page it is on, and none on a page under one', () => {
    const current = (root: HTMLElement) =>
      [...root.querySelectorAll('nav a[aria-current]')].map((a) => [
        a.textContent,
        a.getAttribute('aria-current'),
      ]);
    expect(current(render('about'))).toEqual([['About', 'page']]);
    TestBed.resetTestingModule();
    expect(current(render())).toEqual([]);
  });

  it('leads back to the home page from a tab in no campaign', () => {
    expect(back(render('help'))).toEqual(['Home', 'Back to the home page', '#/']);
  });

  it('leads back to the board from a tab in a campaign, entered or still to be restored', () => {
    expect(back(render('help', true))).toEqual(['Board', 'Back to board', '#/board']);
    TestBed.resetTestingModule();
    setTabParticipant('p');
    expect(back(render('help'))).toEqual(['Board', 'Back to board', '#/board']);
  });

  it('is only the way back at the bottom of the page, the same as at the top', () => {
    const root = render('help', false, true);
    expect(root.querySelector('app-support-nav')?.classList).toContain('end');
    expect(root.querySelector('nav')).toBeNull();
    expect(back(root)).toEqual(['Home', 'Back to the home page', '#/']);
    TestBed.resetTestingModule();
    expect(back(render('help', true, true))).toEqual(['Board', 'Back to board', '#/board']);
    TestBed.resetTestingModule();
    expect(render('help').querySelector('app-support-nav')?.classList).not.toContain('end');
  });
});
