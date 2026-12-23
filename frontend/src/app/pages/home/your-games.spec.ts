import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { schedule, STOCKHOLM_CLOCK } from '../../../testing/schedule';
import { HomeRecap, Schedule, SessionInfo } from '../../core/models';
import { ScheduleApiService } from '../../core/schedule-api.service';
import { VIEWER_CLOCK } from '../../core/session-times';
import { EnterGame, GameScheduleChange, YourGames } from './your-games';

const game = (fields: Partial<SessionInfo>): SessionInfo =>
  ({
    sessionId: 's1',
    sessionName: 'Sasserine',
    participantId: 'p1',
    displayName: 'Alice',
    role: 'PLAYER',
    joinCode: null,
    rejoinKey: null,
    ...fields,
  }) as SessionInfo;

describe('YourGames', () => {
  function create(logins: SessionInfo[]) {
    const fixture = TestBed.createComponent(YourGames);
    fixture.componentRef.setInput('logins', logins);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const entered: EnterGame[] = [];
    fixture.componentInstance.enter.subscribe((e) => entered.push(e));
    const asked: SessionInfo[] = [];
    fixture.componentInstance.delete.subscribe((login) => asked.push(login));
    const rows = () => [...root.querySelectorAll<HTMLElement>('li.game')];
    return { root, rows, entered, asked };
  }

  it("shows each game's picture, asked for by its own address, or a die where it has none", () => {
    const { rows } = create([
      game({ participantId: 'p1', imageId: 'img 1' }),
      game({ participantId: 'p2', sessionName: 'Plain', imageId: null }),
    ]);
    const picture = rows()[0].querySelector('img.picture')!;
    expect(picture.getAttribute('src')).toBe('/api/me/logins/p1/picture?size=128&v=img%201');
    expect(picture.getAttribute('alt')).toBe('');
    expect(rows()[1].querySelector('img')).toBeNull();
    expect(rows()[1].querySelector('.picture.none app-icon')).not.toBeNull();
  });

  it('names the game master, and who the user is in the game', () => {
    const { rows } = create([
      game({ gmName: 'Gwen' }),
      game({ participantId: 'p2', role: 'GM', displayName: 'Gwen', gmName: 'Gwen' }),
      game({ participantId: 'p3', role: 'GM', displayName: 'Olle', gmName: 'Gwen' }),
      game({ participantId: 'p4', gmName: null }),
    ]);
    expect(rows().map((r) => r.querySelector('.gm')?.textContent?.trim())).toEqual([
      'Game Master: Gwen · you play as Alice',
      'You are the Game Master',
      'Game Master: Gwen · you are a Game Master too',
      'You play as Alice',
    ]);
  });

  it('enters a game, and a GM may enter theirs as a player', () => {
    const player = game({ participantId: 'p1' });
    const gm = game({ participantId: 'p2', role: 'GM', sessionName: 'Mine', displayName: 'Gwen' });
    const { root, rows, entered } = create([player, gm]);

    expect(rows()[0].querySelector('.as-player')).toBeNull();
    (root.querySelector('[aria-label="Enter Sasserine as Alice"]') as HTMLButtonElement).click();
    (root.querySelector('[aria-label="Enter Mine as a player"]') as HTMLButtonElement).click();

    expect(entered).toEqual([
      { login: player, asPlayer: false },
      { login: gm, asPlayer: true },
    ]);
  });

  it("shows each game's planned sessions, where it has any, and passes a change on", () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: ScheduleApiService, useValue: {} },
        { provide: VIEWER_CLOCK, useValue: STOCKHOLM_CLOCK },
      ],
    });
    const fixture = TestBed.createComponent(YourGames);
    fixture.componentRef.setInput('logins', [game({}), game({ participantId: 'p2' })]);
    fixture.componentRef.setInput('schedules', new Map<string, Schedule>([['p1', schedule()]]));
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const changes: GameScheduleChange[] = [];
    fixture.componentInstance.scheduleChanged.subscribe((c) => changes.push(c));

    const rows = [...root.querySelectorAll('li.game')];
    expect(rows[0].querySelector('app-session-schedule .next')?.textContent).toContain(
      'Next session',
    );
    expect(rows[1].querySelector('app-session-schedule')).toBeNull();

    const sessions = fixture.debugElement.query((d) => d.name === 'app-session-schedule');
    sessions.componentInstance.changed.emit(schedule({ sessions: [] }));
    expect(changes).toEqual([{ participantId: 'p1', schedule: schedule({ sessions: [] }) }]);
  });

  it('links to the latest recap, read on the home page, its picture left for the game', async () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: ScheduleApiService, useValue: {} },
        { provide: VIEWER_CLOCK, useValue: STOCKHOLM_CLOCK },
      ],
    });
    const recap: HomeRecap = {
      id: 'h1',
      title: 'Recap of Sun 20 Dec',
      text: 'We found the **crypt**.',
      recapOf: '2026-12-20T18:00:00Z',
      shownAt: '2026-12-21T10:00:00Z',
      picture: true,
    };
    const fixture = TestBed.createComponent(YourGames);
    fixture.componentRef.setInput('logins', [game({}), game({ participantId: 'p2' })]);
    fixture.componentRef.setInput(
      'schedules',
      new Map<string, Schedule>([
        ['p1', schedule({ recap })],
        ['p2', schedule()],
      ]),
    );
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const rows = [...root.querySelectorAll('li.game')];
    expect(rows[1].querySelector('button.recap')).toBeNull();

    const link = rows[0].querySelector<HTMLButtonElement>('button.recap')!;
    expect(link.textContent?.trim()).toBe('Recap of Sun 20 Dec');
    link.click();
    fixture.detectChanges();
    await vi.dynamicImportSettled(); // the Markdown renderer is loaded when a recap is first opened
    fixture.detectChanges();

    const dialog = root.querySelector('[role=dialog]')!;
    expect(dialog.querySelector('h2, h1, [id]')?.textContent).toContain('Recap of Sun 20 Dec');
    expect(dialog.querySelector('.md strong')?.textContent).toBe('crypt');
    expect(dialog.textContent).toContain('It has a picture too: enter the game to see it.');
    [...dialog.querySelectorAll<HTMLButtonElement>('button')]
      .find((b) => b.textContent?.trim() === 'Close')!
      .click();
    fixture.detectChanges();
    expect(root.querySelector('[role=dialog]')).toBeNull();
  });

  it('offers to download and delete a campaign only to who may, also when they entered as a player', async () => {
    const mine = game({ participantId: 'p2', sessionName: 'Mine', mayDelete: true });
    const { root, rows, asked } = create([
      game({ role: 'GM', gmName: 'Gwen', mayDelete: false }),
      mine,
      game({ participantId: 'p3' }),
    ]);
    expect(rows().map((r) => !!r.querySelector('app-menu.more'))).toEqual([false, true, false]);
    expect(root.querySelector('app-menu.more .menu-trigger')?.getAttribute('aria-label')).toBe(
      'More for Mine',
    );
    const item = (words: string) =>
      [...root.querySelectorAll<HTMLButtonElement>('app-menu.more [role=menuitem]')].find(
        (b) => b.textContent?.trim() === words,
      )!;

    let from = '';
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      from = this.getAttribute('href')!;
    });
    item('Download campaign').click();
    click.mockRestore();
    expect(from).toBe('/api/me/logins/p2/campaign/export?participant=p2');
    expect(asked).toEqual([]);

    item('Delete campaign...').click();
    expect(asked).toEqual([mine]);
  });

  it('says how to join one when there are none', () => {
    const { root, rows } = create([]);
    expect(rows()).toEqual([]);
    expect(root.querySelector('.empty')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'You are not in any campaigns yet. Enter the invitation code your Game Master sent you above.',
    );
  });

  it('says when the games could not be read, rather than that there are none, and offers to try again', () => {
    const fixture = TestBed.createComponent(YourGames);
    fixture.componentRef.setInput('logins', []);
    fixture.componentRef.setInput('failed', true);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const retried = vi.fn();
    fixture.componentInstance.retry.subscribe(retried);

    const failed = root.querySelector('.failed')!;
    expect(failed.getAttribute('role')).toBe('alert');
    expect(failed.textContent).toContain('Your campaigns could not be loaded.');
    expect(root.textContent).not.toContain('You are not in any campaigns yet');
    (failed.querySelector('button') as HTMLButtonElement).click();
    expect(retried).toHaveBeenCalledOnce();
  });
});
