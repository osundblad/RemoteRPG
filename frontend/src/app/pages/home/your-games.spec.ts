import { TestBed } from '@angular/core/testing';
import { provideRouter, withHashLocation } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { schedule, STOCKHOLM_CLOCK } from '../../../testing/schedule';
import { HomeRecap, Schedule, SessionInfo, TrashedCampaign } from '../../core/models';
import { ScheduleApiService } from '../../core/schedule-api.service';
import { VIEWER_CLOCK } from '../../core/session-times';
import { ArchiveGame, EnterGame, GameScheduleChange, YourGames } from './your-games';

const game = (fields: Partial<SessionInfo>): SessionInfo =>
  ({
    sessionId: 's1',
    sessionName: 'Sasserine',
    participantId: 'p1',
    displayName: 'Alice',
    role: 'PLAYER',
    joinCode: null,
    rejoinKey: null,
    mayArchive: true,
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
    return { fixture, root, rows, entered, asked };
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

  it('says whom to ask when a campaign has no owner, and when nobody runs it', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([], withHashLocation())] });
    const { rows } = create([
      game({ role: 'GM', gmName: 'Alice', ownerless: true }),
      game({ participantId: 'p2', gmName: 'Gwen', ownerless: true }),
      game({ participantId: 'p3', gmName: null, ownerless: true }),
    ]);
    const said = rows().map((r) => r.querySelector('.ownerless')?.textContent?.trim() ?? null);
    expect(said).toEqual([
      'No owner now. Want to be? Ask an admin.',
      null, // a player whose game still has a game master sees no difference
      'No Game Master now. An admin of this server can make one of you Game Master: ask them.',
    ]);
    expect(rows()[0].querySelector('.ownerless a')?.getAttribute('href')).toContain('/feedback');
  });

  it('asks about a campaign offered to the user in its row, and says so on the archived fold', () => {
    const offered = game({ role: 'GM', gmName: 'Olle', offered: true });
    const { fixture, root, rows } = create([
      offered,
      game({ participantId: 'p2' }),
      game({ participantId: 'p3', archived: true, offered: true, gmName: 'Olle' }),
    ]);
    const answers: string[] = [];
    fixture.componentInstance.accept.subscribe((l) => answers.push(`yes ${l.participantId}`));
    fixture.componentInstance.decline.subscribe((l) => answers.push(`no ${l.participantId}`));

    expect(rows()[0].querySelector('.offered p')?.textContent?.trim()).toBe(
      'Olle offers you this campaign.',
    );
    expect(rows()[1].querySelector('.offered')).toBeNull();
    expect(root.querySelector('.archived summary')?.textContent).toContain('1 is offered to you');
    rows()[0].querySelector<HTMLButtonElement>('[aria-label="Accept Sasserine"]')!.click();
    rows()[0].querySelector<HTMLButtonElement>('[aria-label="No thanks to Sasserine"]')!.click();
    expect(answers).toEqual(['yes p1', 'no p1']);

    fixture.componentRef.setInput('awaitingApproval', true);
    fixture.detectChanges();
    expect(rows()[0].querySelector('[aria-label="Accept Sasserine"]')).toBeNull();
    expect(rows()[0].querySelector('.offered p')?.textContent).toContain(
      'once an admin has approved your account',
    );
  });

  it('says why an owner who waits for approval deletes no campaign, which they may download', () => {
    const { fixture, root, rows, asked } = create([game({ role: 'GM', mayDelete: true })]);
    const forGood: unknown[] = [];
    fixture.componentInstance.deleteForGood.subscribe((campaign) => forGood.push(campaign));
    fixture.componentRef.setInput('awaitingApproval', true);
    fixture.componentRef.setInput('trash', [
      {
        participantId: 'p9',
        name: 'Old',
        trashedAt: '2026-12-20T10:00:00Z',
        goneAt: '2027-01-19T10:00:00Z',
        byAdmin: false,
        others: false,
      },
    ]);
    fixture.detectChanges();
    const items = () => [...rows()[0].querySelectorAll<HTMLButtonElement>('[role=menuitem]')];
    const item = (words: string) => items().find((i) => i.textContent?.includes(words))!;

    expect(rows()[0].querySelector('.more .menu-trigger')?.getAttribute('title')).toBe(
      'More: download or archive the campaign',
    );
    expect(item('Download campaign').getAttribute('aria-disabled')).toBeNull();
    expect(item('Delete campaign...').getAttribute('aria-disabled')).toBe('true');
    expect(item('Delete campaign...').textContent).toContain(
      'Once an admin has approved your account',
    );
    item('Delete campaign...').click();
    const last = root.querySelector<HTMLButtonElement>('[aria-label="Delete Old for good"]')!;
    expect(last.disabled).toBe(true);
    expect(rows()[1].textContent).toContain('once an admin has approved your account');
    last.click();
    expect(asked).toEqual([]);
    expect(forGood).toEqual([]);

    fixture.componentRef.setInput('awaitingApproval', false);
    fixture.detectChanges();
    item('Delete campaign...').click();
    last.click();
    expect(asked).toHaveLength(1);
    expect(forGood).toHaveLength(1);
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

  /** What the row's menu holds, by its words. */
  const itemsOf = (row: HTMLElement) =>
    [...row.querySelectorAll<HTMLButtonElement>('app-menu.more [role=menuitem]')].map((b) =>
      b.textContent?.trim(),
    );

  it("has in each row's menu what the user may do with the campaign", () => {
    const { root, rows } = create([
      game({ participantId: 'p1', role: 'GM', mayRename: true, mayDelete: true }),
      game({ participantId: 'p2', sessionName: 'Theirs', mayLeave: true }),
      game({ participantId: 'p3' }),
      game({ participantId: 'p4', role: 'GM', mayRename: true, mayLeave: true }),
      game({ participantId: 'p5', role: 'GM', mayRename: true, mayArchive: false }),
    ]);
    expect(rows().map(itemsOf)).toEqual([
      ['Rename campaign...', 'Download campaign', 'Archive campaign', 'Delete campaign...'],
      ['Archive campaign', 'Leave campaign...'],
      ['Archive campaign'],
      ['Rename campaign...', 'Archive campaign', 'Leave campaign...'],
      ['Rename campaign...'],
    ]);
    const buttons = [...root.querySelectorAll('app-menu.more .menu-trigger')];
    expect(buttons[1].getAttribute('aria-label')).toBe('More for Theirs');
    expect(buttons.map((b) => b.getAttribute('title'))).toEqual([
      'More: rename, download, archive or delete the campaign',
      'More: archive or leave the campaign',
      'More: archive the campaign',
      'More: rename, archive or leave the campaign',
      'More: rename the campaign',
    ]);
  });

  it('has no menu for a campaign with nothing to do from here: one a superadmin only looks into', () => {
    const { rows } = create([game({ role: 'GM', mayArchive: false })]);

    expect(rows()[0].querySelector('app-menu.more')).toBeNull();
    expect(rows()[0].querySelector('button.enter')).not.toBeNull();
  });

  it('passes on what is chosen in the menu: the download itself, the rest to the page', () => {
    const mine = game({
      participantId: 'p2',
      sessionName: 'Mine',
      mayRename: true,
      mayDelete: true,
      mayLeave: true,
    });
    const { fixture, root, asked } = create([mine]);
    const left: SessionInfo[] = [];
    fixture.componentInstance.leave.subscribe((login) => left.push(login));
    const archived: ArchiveGame[] = [];
    fixture.componentInstance.archive.subscribe((change) => archived.push(change));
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
    const renamed: SessionInfo[] = [];
    fixture.componentInstance.rename.subscribe((login) => renamed.push(login));
    item('Rename campaign...').click();
    expect(renamed).toEqual([mine]);
    item('Leave campaign...').click();
    expect(left).toEqual([mine]);
    item('Archive campaign').click();
    expect(archived).toEqual([{ login: mine, archived: true }]);
  });

  it('folds the archived away, saying when one has a session planned, with rows that work as the others', () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: ScheduleApiService, useValue: {} },
        { provide: VIEWER_CLOCK, useValue: STOCKHOLM_CLOCK },
      ],
    });
    const old = game({ participantId: 'p2', sessionName: 'Old', archived: true });
    const { fixture, root, entered } = create([game({}), old]);
    const fold = root.querySelector<HTMLDetailsElement>('details.archived')!;
    const line = () => fold.querySelector('summary')?.textContent?.replace(/\s+/g, ' ').trim();
    expect(fold.open).toBe(false);
    expect(line()).toBe('Archived (1)');
    expect(itemsOf(fold.querySelector('li.game')!)).toEqual(['Move back to your campaigns']);

    fixture.componentRef.setInput('schedules', new Map([['p2', schedule()]]));
    fixture.detectChanges();
    expect(line()).toBe('Archived (1) · 1 has a session planned');

    fold.querySelector<HTMLButtonElement>('.enter')!.click();
    expect(entered).toEqual([{ login: old, asPlayer: false }]);
  });

  it('folds the trash away: restored or deleted for good from there, but not what an admin deleted', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: VIEWER_CLOCK, useValue: STOCKHOLM_CLOCK }],
    });
    const { fixture, root } = create([]);
    expect(root.querySelector('details')).toBeNull();
    const day = 24 * 60 * 60 * 1000;
    const trashed: TrashedCampaign = {
      participantId: 'p5',
      name: 'Gone',
      trashedAt: new Date(Date.now() - 3 * day).toISOString(),
      goneAt: new Date(Date.now() + 27 * day - 1000).toISOString(),
      byAdmin: false,
      others: true,
    };
    fixture.componentRef.setInput('trash', [
      trashed,
      { ...trashed, participantId: 'p6', name: 'Taken', byAdmin: true },
    ]);
    fixture.detectChanges();
    const restored = vi.fn();
    const forGood = vi.fn();
    fixture.componentInstance.restore.subscribe(restored);
    fixture.componentInstance.deleteForGood.subscribe(forGood);

    const fold = root.querySelector('details.trash')!;
    expect(fold.querySelector('summary')?.textContent?.trim()).toBe('Trash (2)');
    const [own, admins] = fold.querySelectorAll('li');
    expect(own.querySelector('.gm')?.textContent).toMatch(/^Deleted .+ · 27 days left$/);
    (own.querySelector('[aria-label="Restore Gone"]') as HTMLButtonElement).click();
    (own.querySelector('[aria-label="Delete Gone for good"]') as HTMLButtonElement).click();
    expect(restored).toHaveBeenCalledWith(trashed);
    expect(forGood).toHaveBeenCalledWith(trashed);
    expect(admins.textContent).toContain('Deleted by an admin of this server.');
    expect(admins.querySelector('button')).toBeNull();
    expect(root.querySelector('.empty')?.textContent?.trim()).toBe('No campaigns here now.');
  });

  it('says that there are none here when the last one has gone', () => {
    const { root, rows } = create([]);
    expect(rows()).toEqual([]);
    expect(root.querySelector('.empty')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'No campaigns here now.',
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
    expect(root.textContent).not.toContain('No campaigns here now.');
    (failed.querySelector('button') as HTMLButtonElement).click();
    expect(retried).toHaveBeenCalledOnce();
  });
});
