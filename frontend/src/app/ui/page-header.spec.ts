import { Component, signal } from '@angular/core';
import { provideBoardStore } from '../../testing/board-store';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withHashLocation } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppVersionService } from '../core/app-version';
import { SessionInfo } from '../core/models';
import { setTabParticipant } from '../core/tab-login';
import { BACK_TO_BOARD, BackLink, PageHeader } from './page-header';

@Component({
  imports: [PageHeader],
  template: `
    <app-page-header heading="All campaigns" subtitle="All campaigns." [back]="back()">
      <span pageHeaderTitle class="beside">Public</span>
      <button type="button" class="own">Import</button>
    </app-page-header>
  `,
})
class Host {
  readonly back = signal<BackLink | readonly BackLink[] | undefined>(undefined);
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

function render(inCampaign: boolean, back?: BackLink | readonly BackLink[]) {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([{ path: 'board', children: [] }], withHashLocation()),
      ...provideBoardStore({ me: signal(inCampaign ? me : null) }),
    ],
  });
  const fixture = TestBed.createComponent(Host);
  fixture.componentInstance.back.set(back);
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const links = () =>
    [...root.querySelectorAll<HTMLAnchorElement>('.actions a')].map((a) => [
      a.textContent?.trim(),
      a.getAttribute('aria-label'),
      a.getAttribute('href'),
    ]);
  return { fixture, root, links };
}

describe('PageHeader', () => {
  afterEach(() => setTabParticipant(null));

  it('shows the title, what goes beside it, the line under it and the page buttons', () => {
    const { root } = render(true);

    expect(root.querySelector('h1')?.textContent).toBe('All campaigns');
    expect(root.querySelector('.title .beside')?.textContent).toBe('Public');
    expect(root.querySelector('p')?.textContent).toBe('All campaigns.');
    expect(root.querySelector('.actions .own')).not.toBeNull();
  });

  it('links back to the board, as a link, for a tab in a campaign', async () => {
    const { fixture, root, links } = render(true);
    expect(links()).toEqual([['Board', 'Back to board', '#/board']]);

    root.querySelector<HTMLAnchorElement>('[aria-label="Back to board"]')!.click();
    await fixture.whenStable();
    expect(TestBed.inject(Router).url).toBe('/board');
  });

  it('links back to the home page for someone in no campaign, e.g. an admin', () => {
    const { links } = render(false);
    expect(links()).toEqual([['Home', 'Back to the home page', '#/']]);
  });

  it('links back to the board for a tab whose campaign login is not restored yet (after a reload)', () => {
    setTabParticipant('p');
    const { links } = render(false);
    expect(links()).toEqual([['Board', 'Back to board', '#/board']]);
  });

  it('links where the page says, nearest first, each with its icon', () => {
    const projects: BackLink = {
      label: 'Projects',
      route: '/generator',
      ariaLabel: 'Back to the projects',
    };
    const { root, links } = render(false, [projects, { ...BACK_TO_BOARD, icon: 'map' }]);
    expect(links()).toEqual([
      ['Projects', 'Back to the projects', '#/generator'],
      ['Board', 'Back to board', '#/board'],
    ]);
    expect(root.querySelectorAll('.actions a app-icon').length).toBe(2);
  });

  it('leaves out the title while the page shows something else in its place, and the line under it when there is none', () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), ...provideBoardStore({ me: signal(null) })],
    });
    const fixture = TestBed.createComponent(PageHeader);
    fixture.componentRef.setInput('heading', 'Settings');
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('h1')).not.toBeNull();
    expect(root.querySelector('p')).toBeNull();

    fixture.componentRef.setInput('heading', '');
    fixture.detectChanges();
    expect(root.querySelector('h1')).toBeNull();
  });

  it('offers Reload for new version before the links once one is out', () => {
    const version = { available: signal(false), reload: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        ...provideBoardStore({ me: signal(null) }),
        { provide: AppVersionService, useValue: version },
      ],
    });
    const fixture = TestBed.createComponent(PageHeader);
    fixture.componentRef.setInput('heading', 'Settings');
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.new-version')).toBeNull();

    version.available.set(true);
    fixture.detectChanges();
    const button = root.querySelector<HTMLButtonElement>('.actions button.new-version')!;
    expect(button.textContent?.trim()).toBe('Reload for new version');
    expect(button.nextElementSibling?.matches('a.back')).toBe(true);
    button.click();
    expect(version.reload).toHaveBeenCalled();
  });

  it('is a bar with a smaller title on a page that fills the window', () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), ...provideBoardStore({ me: signal(null) })],
    });
    const fixture = TestBed.createComponent(PageHeader);
    fixture.componentRef.setInput('heading', 'Enchanted wood');
    fixture.componentRef.setInput('bar', true);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).classList).toContain('bar');
  });
});
