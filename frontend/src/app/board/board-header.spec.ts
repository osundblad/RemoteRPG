import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HELP_TAB } from '../core/help-tab';
import { By } from '@angular/platform-browser';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppVersionService } from '../core/app-version';
import { Participant, SessionSettings } from '../core/models';
import { provideBoardActions, providedBoardActions } from '../../testing/board-actions';
import { BoardHeader } from './board-header';
import { PlayerRules } from './player-rules';
import { toolDisplay } from './tool-buttons';
import { Icon } from '../ui/icon';

const people: Participant[] = [
  { id: 'gm', displayName: 'Gina', role: 'GM', presence: 'CONNECTED' },
  { id: 'alice', displayName: 'Alice', role: 'PLAYER', presence: 'CONNECTED' },
  { id: 'bob', displayName: 'Bob', role: 'PLAYER', presence: 'DISCONNECTED' },
];

// The bar asks the page's actions to raise hands, play the safety card and change the box's people.
beforeEach(() => provideBoardActions());

function render(isGm: boolean, serverAdmin = false) {
  const fixture = TestBed.createComponent(BoardHeader);
  fixture.componentRef.setInput('sessionName', 'Campaign');
  fixture.componentRef.setInput('displayName', 'Alice');
  fixture.componentRef.setInput('isGm', isGm);
  fixture.componentRef.setInput('serverAdmin', serverAdmin);
  fixture.componentRef.setInput('connection', 'connected');
  fixture.detectChanges();
  return { fixture, root: fixture.nativeElement as HTMLElement };
}

/** Opens the menu under the viewer's name and gives its items, by their words. */
function openMenu(fixture: ComponentFixture<BoardHeader>, root: HTMLElement) {
  root.querySelector<HTMLButtonElement>('button.who')!.click();
  fixture.detectChanges();
  const items = [...root.querySelectorAll<HTMLElement>('[role=menu] [role=menuitem]')];
  return { items, item: (word: string) => items.find((i) => i.textContent?.trim() === word) };
}

describe('BoardHeader tool', () => {
  it('shows the tool in hand after the invite, with its color when it has one', () => {
    const { fixture, root } = render(true);
    fixture.componentRef.setInput('joinCode', 'ABCD');
    fixture.componentRef.setInput('tool', toolDisplay('door'));
    fixture.componentRef.setInput('toolColor', '#8b8680');
    fixture.detectChanges();
    const tool = root.querySelector('.tool')!;
    expect(tool.getAttribute('aria-label')).toBe('Tool: Door, color #8b8680');
    expect(tool.previousElementSibling?.classList).toContain('separator');
    expect(tool.querySelector('.tool-color')).not.toBeNull();

    fixture.componentRef.setInput('tool', toolDisplay('select'));
    fixture.componentRef.setInput('toolColor', null);
    fixture.detectChanges();
    expect(root.querySelector('.tool')!.getAttribute('aria-label')).toBe('Tool: Move');
    expect(root.querySelector('.tool-color')).toBeNull();
  });

  it('shows a grid after Move while tokens snap, saying how in the tooltip', () => {
    const { fixture, root } = render(false);
    fixture.componentRef.setInput('tool', toolDisplay('select'));
    fixture.detectChanges();
    const grid = () =>
      (
        fixture.debugElement.query(By.css('.tool app-icon.tool-snap'))?.componentInstance as
          Icon | undefined
      )?.name() ?? null;
    expect(grid()).toBeNull();

    fixture.componentRef.setInput('toolSnap', 'GRID');
    fixture.detectChanges();
    expect(grid()).toBe('grid');
    const icons = [...root.querySelectorAll('.tool app-icon')];
    expect(icons.indexOf(root.querySelector('.tool app-icon.tool-snap')!)).toBe(1);
    expect(root.querySelector('.tool')!.getAttribute('aria-label')).toBe(
      'Tool: Move, tokens land in the middle of squares',
    );

    fixture.componentRef.setInput('toolSnap', 'HALF');
    fixture.detectChanges();
    expect(grid()).toBe('grid');
    expect(root.querySelector('.tool')!.getAttribute('title')).toBe(
      'Tool: Move, tokens land on half squares',
    );
  });

  it('shows a hex grid after Move on a hex map, where Half lands tokens in hex middles too', () => {
    const { fixture, root } = render(false);
    fixture.componentRef.setInput('tool', toolDisplay('select'));
    fixture.componentRef.setInput('toolSnap', 'HALF');
    fixture.componentRef.setInput('gridShape', 'HEX_FLAT');
    fixture.detectChanges();
    const grid = fixture.debugElement.query(By.css('.tool app-icon.tool-snap'))
      .componentInstance as Icon;
    expect(grid.name()).toBe('hex-grid');
    expect(root.querySelector('.tool')!.getAttribute('title')).toBe(
      'Tool: Move, tokens land in the middle of hexes',
    );
  });

  it('shows players the tool after their People button too', () => {
    const { fixture, root } = render(false);
    fixture.componentRef.setInput('tool', toolDisplay('pen'));
    fixture.detectChanges();
    expect(root.querySelector('.tool')?.previousElementSibling?.classList).toContain('separator');
  });
});

describe('BoardHeader role', () => {
  it('shows a GM the golden crown, and a player the plain person', () => {
    const gm = render(true).root.querySelector('.role')!;
    expect(gm.getAttribute('aria-label')).toBe('Game Master');
    expect(gm.classList).toContain('gm');
    TestBed.resetTestingModule();
    provideBoardActions();

    const player = render(false).root.querySelector('.role')!;
    expect(player.getAttribute('aria-label')).toBe('Player');
    expect(player.classList).not.toContain('gm');
  });
});

describe('BoardHeader admin access', () => {
  it('offers a GM who is an admin All campaigns in the menu under their name, named as its page', () => {
    const { fixture, root } = render(true, true);
    const opened: boolean[] = [];
    fixture.componentInstance.openAdmin.subscribe(() => opened.push(true));

    openMenu(fixture, root).item('All campaigns')!.click();
    fixture.detectChanges();

    expect(opened).toEqual([true]);
    expect(root.querySelector('[role=menu]')).toBeNull(); // a choice closes the menu
  });

  it.each([
    [true, false],
    [false, true],
  ])('does not offer it otherwise (GM: %s, admin: %s)', (isGm, admin) => {
    const { fixture, root } = render(isGm, admin);
    expect(openMenu(fixture, root).item('All campaigns')).toBeUndefined();
  });

  it('opens the random tables for a GM only', () => {
    const { fixture, root } = render(true);
    const opened: boolean[] = [];
    fixture.componentInstance.openGenerator.subscribe(() => opened.push(true));

    (root.querySelector('button[aria-label="Random tables"]') as HTMLButtonElement).click();

    expect(opened).toEqual([true]);
    expect(render(false).root.querySelector('button[aria-label="Random tables"]')).toBeNull();
  });
});

describe('BoardHeader player view switch', () => {
  const toggle = (root: HTMLElement) => root.querySelector<HTMLButtonElement>('button.view-toggle');

  it('lets the GM switch to the player view and back', () => {
    const { fixture, root } = render(true);
    const switched: boolean[] = [];
    fixture.componentInstance.viewAsPlayersChange.subscribe((on) => switched.push(on));

    expect(toggle(root)?.textContent?.trim()).toBe('Player view');
    toggle(root)!.click();
    fixture.componentRef.setInput('viewAsPlayers', true);
    fixture.detectChanges();
    expect(toggle(root)?.textContent?.trim()).toBe('Back to GM view');
    expect(toggle(root)?.getAttribute('aria-pressed')).toBe('true');
    expect(toggle(root)?.classList).toContain('active'); // pressed, in amber: a mode not to forget
    toggle(root)!.click();

    expect(switched).toEqual([true, false]);
  });

  it('is not offered to players', () => {
    expect(toggle(render(false).root)).toBeNull();
  });
});

describe('BoardHeader rename', () => {
  function startRename(isGm: boolean) {
    const { fixture, root } = render(isGm);
    const renamed: string[] = [];
    fixture.componentInstance.renamed.subscribe((name) => renamed.push(name));
    root.querySelector('strong')!.dispatchEvent(new MouseEvent('dblclick'));
    fixture.detectChanges();
    const input = root.querySelector(
      'input[aria-label="Campaign name"]',
    ) as HTMLInputElement | null;
    const key = (k: string) => {
      input!.dispatchEvent(new KeyboardEvent('keydown', { key: k }));
      fixture.detectChanges();
    };
    return { fixture, root, renamed, input, key };
  }

  it('lets the GM rename the campaign with a double-click and Enter', () => {
    const { root, renamed, input, key } = startRename(true);
    expect(input!.value).toBe('Campaign');

    input!.value = '  Dragons  ';
    key('Enter');

    expect(renamed).toEqual(['Dragons']);
    expect(root.querySelector('input[aria-label="Campaign name"]')).toBeNull();
  });

  it('saves on leaving the field, once', () => {
    const { renamed, input, key } = startRename(true);
    input!.value = 'Dragons';
    key('Enter');
    input!.dispatchEvent(new Event('blur'));

    expect(renamed).toEqual(['Dragons']);
  });

  it.each(['Campaign', ' Campaign ', '', '   '])(
    'emits nothing for a name that is unchanged or blank: [%s]',
    (name) => {
      const { renamed, input, key } = startRename(true);
      input!.value = name;
      key('Enter');

      expect(renamed).toEqual([]);
    },
  );

  it('cancels with Escape', () => {
    const { root, renamed, input, key } = startRename(true);
    input!.value = 'Dragons';
    key('Escape');

    expect(renamed).toEqual([]);
    expect(root.querySelector('input[aria-label="Campaign name"]')).toBeNull();
    expect(root.querySelector('strong')!.textContent).toBe('Campaign');
  });

  it('does not let a player rename the campaign', () => {
    const { root, input } = startRename(false);

    expect(input).toBeNull();
    expect(root.querySelector('strong')!.getAttribute('title')).toBe('Campaign');
  });
});

describe('BoardHeader long campaign name', () => {
  it('cuts the name short on one line and gives all of it in the tooltip, with how to rename for the GM', () => {
    const name = 'The Very Long Campaign of the Seven Sunken Cities Beneath the Glass Mountains';
    for (const isGm of [true, false]) {
      const { fixture, root } = render(isGm);
      fixture.componentRef.setInput('sessionName', name);
      fixture.detectChanges();
      const campaign = root.querySelector('strong.campaign')!;
      expect(campaign.classList).toContain('ellipsis');
      expect(campaign.getAttribute('title')).toBe(isGm ? `${name} — double-click to rename` : name);
    }
  });
});

describe('BoardHeader campaign roles', () => {
  it('marks People for the GM the campaign is offered to, for as long as it waits, and for nobody else', () => {
    const { fixture, root } = render(true);
    fixture.componentRef.setInput('participants', people);
    fixture.componentRef.setInput('selfId', 'gm');
    fixture.componentRef.setInput('offer', { participantId: 'gm', needsApproval: false });
    fixture.detectChanges();
    const peopleButton = root.querySelector<HTMLButtonElement>('.people > button')!;

    expect(peopleButton.querySelector('.offered')).not.toBeNull();
    expect(peopleButton.getAttribute('aria-label')).toBe('People: this campaign is offered to you');
    expect(peopleButton.title).toContain('This campaign is offered to you');

    fixture.componentRef.setInput('viewAsPlayers', true);
    fixture.detectChanges();
    expect(peopleButton.querySelector('.offered')).toBeNull();
    fixture.componentRef.setInput('viewAsPlayers', false);
    // The owner, whose offer waits for somebody else
    fixture.componentRef.setInput('selfId', 'owner');
    fixture.detectChanges();
    expect(peopleButton.querySelector('.offered')).toBeNull();
    expect(peopleButton.getAttribute('aria-label')).toBe('People');
  });

  it('lets a GM ask for a new invitation code, only once they confirm', () => {
    const { fixture, root } = render(true);
    fixture.componentRef.setInput('joinCode', 'ABCD');
    fixture.detectChanges();
    let asked = 0;
    fixture.componentInstance.newJoinCode.subscribe(() => asked++);
    const button = (label: string) =>
      [...root.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === label,
      ) as HTMLButtonElement;
    root.querySelector<HTMLButtonElement>('button[aria-label="People"]')!.click();
    fixture.detectChanges();

    button('New code').click();
    fixture.detectChanges();
    expect(asked).toBe(0);
    button('Cancel').click();
    fixture.detectChanges();
    expect(asked).toBe(0);
    expect(button('Make a new code')).toBeUndefined();

    button('New code').click();
    fixture.detectChanges();
    button('Make a new code').click();
    fixture.detectChanges();
    expect(asked).toBe(1);
    expect(button('Make a new code')).toBeUndefined();
  });

  it('lets a GM who entered as a player go back to being GM', () => {
    const { fixture, root } = render(false);
    const back = () =>
      [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Back to GM');
    expect(back()).toBeUndefined();
    fixture.componentRef.setInput('asPlayer', true);
    fixture.detectChanges();
    let asked = 0;
    fixture.componentInstance.backToGm.subscribe(() => asked++);

    (back() as HTMLButtonElement).click();

    expect(asked).toBe(1);
  });
});

describe('BoardHeader saving', () => {
  const unsaved = { unsavedSince: '2026-12-25T17:42:00Z', savedAgainAt: null };

  it('tells a GM first after the space that the game is not saved, so no button moves', () => {
    const { fixture, root } = render(true);
    expect(root.querySelector('app-not-saved button')).toBeNull();
    fixture.componentRef.setInput('saving', unsaved);
    fixture.detectChanges();
    const marker = root.querySelector('app-not-saved')!;
    expect(marker.querySelector('button')?.textContent).toContain('Not saved since');
    expect(marker.previousElementSibling?.classList).toContain('spacer');
    expect(marker.nextElementSibling?.textContent?.trim()).toBe('Player view');

    fixture.componentRef.setInput('connection', 'connecting');
    fixture.detectChanges();
    expect(marker.querySelector('button')).toBeNull();
  });

  it('is not there for a player', () => {
    const { fixture, root } = render(false);
    fixture.componentRef.setInput('saving', unsaved);
    fixture.detectChanges();
    expect(root.querySelector('app-not-saved')).toBeNull();
  });
});

describe('BoardHeader connection', () => {
  it('says nothing on screen while connected, the normal state, but tells screen readers', () => {
    const conn = render(true).root.querySelector('.conn')!;
    expect(conn.classList).toContain('ok');
    expect(conn.classList).toContain('sr-only');
    expect(conn.getAttribute('role')).toBe('status');
    expect(conn.getAttribute('aria-label')).toBe('Connected');
    expect(conn.textContent?.trim()).toBe('');
  });

  it('spells it out when the connection is lost', () => {
    const { fixture, root } = render(false);
    fixture.componentRef.setInput('connection', 'connecting');
    fixture.detectChanges();
    const conn = root.querySelector('.conn')!;
    expect(conn.classList).toContain('lost');
    expect(conn.textContent?.trim()).toBe('Reconnecting...');
  });

  it('offers Reload for new version in its place once one is out, but not while reconnecting', () => {
    const version = { available: signal(true), reload: vi.fn() };
    TestBed.configureTestingModule({
      providers: [{ provide: AppVersionService, useValue: version }],
    });
    const { fixture, root } = render(false);
    const button = root.querySelector<HTMLButtonElement>('button.new-version')!;
    expect(button.getAttribute('aria-label')).toBe('Reload for new version');
    expect(button.title).toBe(
      'Reload to get the new version. The game is kept; open windows close.',
    );
    expect(root.querySelector('.conn')?.getAttribute('aria-label')).toBe('Connected');
    button.click();
    expect(version.reload).toHaveBeenCalled();

    fixture.componentRef.setInput('connection', 'connecting');
    fixture.detectChanges();
    expect(root.querySelector('button.new-version')).toBeNull();
    expect(root.querySelector('.conn')?.textContent?.trim()).toBe('Reconnecting...');
  });

  it('offers no reload without a new version', () => {
    expect(render(true).root.querySelector('button.new-version')).toBeNull();
  });
});

describe('BoardHeader help', () => {
  it.each([true, false])(
    'links everybody to the help in its own tab, the help tab (GM: %s)',
    (isGm) => {
      const help = render(isGm).root.querySelector<HTMLAnchorElement>('a[aria-label="Help"]')!;
      expect(help.getAttribute('href')).toBe('#/help');
      expect(help.target).toBe(HELP_TAB);
      expect(help.getAttribute('rel')).toBe('noopener');
    },
  );
});

describe('BoardHeader people', () => {
  function withCode(isGm = true) {
    const made = render(isGm);
    made.fixture.componentRef.setInput('joinCode', isGm ? 'ABCD2345' : null);
    made.fixture.componentRef.setInput('participants', people);
    made.fixture.componentRef.setInput('selfId', isGm ? 'gm' : 'alice');
    made.fixture.detectChanges();
    const button = () => made.root.querySelector<HTMLButtonElement>('button[aria-label="People"]')!;
    const box = () => made.root.querySelector('[role=dialog][aria-label="People"]');
    const open = () => {
      button().click();
      made.fixture.detectChanges();
    };
    return { ...made, button, box, open };
  }

  it('says how many are connected on the People button', () => {
    const { button } = withCode();
    expect(button().querySelector('.count')?.textContent).toBe('2/3');
    expect(button().title).toBe('People: 2 of 3 connected, and the invite link');
    expect(button().getAttribute('aria-expanded')).toBe('false');
  });

  it("keeps the GM's invitation code and invite link above who is in the game, in a box behind the button", () => {
    const { button, box, open } = withCode();
    expect(box()).toBeNull();

    open();

    expect(button().getAttribute('aria-expanded')).toBe('true');
    const invite = box()!.querySelector('[aria-label="Invite players"]');
    expect(invite?.querySelector('code')?.textContent).toBe('ABCD2345');
    expect(invite?.querySelector('.code-row')?.textContent).toContain('Invitation code');
    expect(invite?.textContent).toContain('Copy invite link');
    expect(invite?.textContent).toContain('New code');
    expect(box()!.querySelector('app-people-panel')?.textContent).toContain('Bob');
  });

  it('tells an owner who waits for approval that they invite nobody new until then, and no other GM', () => {
    const { fixture, box, open } = withCode();
    const own = (owner: boolean) =>
      fixture.componentRef.setInput(
        'participants',
        people.map((p) => (p.id === 'gm' ? { ...p, account: true, owner } : p)),
      );
    const newCode = () =>
      [...box()!.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'New code')!;
    const email = () => box()!.querySelector<HTMLInputElement>('app-people-panel input')!;
    const reason = 'once an admin has approved your account';
    const words = () => box()!.textContent!.replace(/\s+/g, ' ');
    own(true);
    open();
    expect([newCode().disabled, email().disabled]).toEqual([false, false]);
    expect(words()).not.toContain(reason);

    fixture.componentRef.setInput('approved', false);
    fixture.detectChanges();
    expect([newCode().disabled, email().disabled]).toEqual([true, true]);
    expect(words()).toContain(reason);
    expect(words()).toContain('Copy invite link');

    own(false);
    fixture.detectChanges();
    expect([newCode().disabled, email().disabled]).toEqual([false, false]);
    expect(words()).not.toContain(reason);
  });

  it('opens from the getting-started card with the People button marked, and closes from it again', () => {
    const { fixture, button, box, open } = withCode();
    const header = fixture.componentInstance;

    header.togglePeopleFromCard();
    fixture.detectChanges();
    expect(box()).not.toBeNull();
    expect(header.peopleShown()).toBe(true);
    expect(button().classList).toContain('pointed');

    header.togglePeopleFromCard();
    fixture.detectChanges();
    expect(box()).toBeNull();
    expect(header.peopleShown()).toBe(false);
    expect(button().classList).not.toContain('pointed');

    // Opened with the People button itself, it is not marked.
    header.togglePeopleFromCard();
    fixture.detectChanges();
    open(); // closes
    open();
    expect(box()).not.toBeNull();
    expect(button().classList).not.toContain('pointed');
  });

  it('gives players who is in the game, and no invite', () => {
    const { button, box, open } = withCode(false);
    expect(button().title).toBe('People: 2 of 3 connected');

    open();

    expect(box()!.querySelector('[aria-label="Invite players"]')).toBeNull();
    expect(box()!.querySelector('app-people-panel')?.textContent).toContain('Gina');
  });

  it("copies the invite link from the box, as the box's main action", async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const { fixture, box, open } = withCode();
    open();
    const copy = [...box()!.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Copy invite link',
    )!;
    expect(copy.classList).toContain('primary');

    copy.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(writeText).toHaveBeenCalledWith(`${location.origin}/#/join/ABCD2345`);
    expect(copy.textContent?.trim()).toBe('Copied');
    vi.unstubAllGlobals();
  });

  it('closes the box with Escape or a click elsewhere, but not with a click in it', () => {
    const { fixture, root, box, open } = withCode();
    document.body.appendChild(root);
    open();

    (box() as HTMLElement).click();
    fixture.detectChanges();
    expect(box()).not.toBeNull();

    document.body.click();
    fixture.detectChanges();
    expect(box()).toBeNull();

    open();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(box()).toBeNull();
    root.remove();
  });

  it('keeps the box open when Escape only cancels the new code', () => {
    const { fixture, root, box, open } = withCode();
    open();
    [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'New code')!.click();
    fixture.detectChanges();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();

    expect(root.querySelector('app-modal')).toBeNull();
    expect(box()).not.toBeNull();
  });

  it('listens to the page only while the box is open', () => {
    const add = vi.spyOn(document, 'addEventListener');
    const remove = vi.spyOn(document, 'removeEventListener');
    const listeners = (spy: typeof add, type: string) =>
      spy.mock.calls.filter(([t]) => t === type).map(([, listener]) => listener);
    try {
      const { open } = withCode();
      expect(listeners(add, 'click')).toEqual([]);
      expect(listeners(add, 'keydown')).toEqual([]);

      open();
      expect(listeners(add, 'click')).toHaveLength(1);
      expect(listeners(add, 'keydown')).toHaveLength(1);

      open();
      expect(listeners(remove, 'click')).toEqual(listeners(add, 'click'));
      expect(listeners(remove, 'keydown')).toEqual(listeners(add, 'keydown'));
    } finally {
      vi.restoreAllMocks();
    }
  });
});

describe('BoardHeader page buttons', () => {
  it('says in words what each button on the bar opens, the pages in words that give way to their icons', () => {
    const root = render(true).root;
    const words = [...root.querySelectorAll('.labelled .word')].map((b) => b.textContent?.trim());
    expect(words).toEqual(['People', 'Tables', 'Campaign', 'Help']);
    const pages = [...root.querySelectorAll('.labelled.page .word')].map((b) =>
      b.textContent?.trim(),
    );
    expect(pages).toEqual(['Tables', 'Campaign', 'Help']);
  });

  it('shows the random tables with an icon of their own, not the dice of the Dice section', () => {
    const tables = [...render(true).root.querySelectorAll('.labelled')].find(
      (b) => b.querySelector('.word')?.textContent?.trim() === 'Tables',
    );
    expect(tables?.querySelector('app-icon')?.getAttribute('name')).toBe('random-tables');
  });

  it('keeps the names of the buttons whose words a phone hides, for screen readers and tooltips', () => {
    const { fixture, root } = render(true);
    fixture.componentRef.setInput('joinCode', 'ABCD');
    fixture.detectChanges();
    for (const button of root.querySelectorAll<HTMLElement>('.labelled')) {
      const word = button.querySelector('.word')?.textContent?.trim();
      expect(word).toBeTruthy();
      expect(button.getAttribute('aria-label')).toContain(word === 'Tables' ? 'tables' : word);
    }
  });

  it('opens the Campaign page for the GM only', () => {
    const { fixture, root } = render(true);
    let opened = 0;
    fixture.componentInstance.openCampaign.subscribe(() => opened++);
    (root.querySelector('button[aria-label="Campaign"]') as HTMLButtonElement).click();
    expect(opened).toBe(1);
    TestBed.resetTestingModule();
    provideBoardActions();
    expect(render(false).root.querySelector('button[aria-label="Campaign"]')).toBeNull();
  });
});

describe('BoardHeader menu', () => {
  it.each([
    [
      true,
      true,
      ['Away for a moment', 'All campaigns', 'Settings', 'About', 'Feedback', 'Back to home'],
    ],
    [true, false, ['Away for a moment', 'Settings', 'About', 'Feedback', 'Back to home']],
    [false, false, ['Away for a moment', 'Settings', 'About', 'Feedback', 'Back to home']],
  ])(
    'puts who you are last on the bar, with a menu of what play seldom needs (GM: %s, admin: %s)',
    (isGm, admin, words) => {
      const { fixture, root } = render(isGm, admin);
      const who = root.querySelector<HTMLButtonElement>('button.who')!;
      expect(root.lastElementChild?.contains(who)).toBe(true);
      expect(who.textContent).toContain('Alice');
      expect(who.getAttribute('aria-haspopup')).toBe('menu');
      expect(who.getAttribute('aria-expanded')).toBe('false');

      const { items } = openMenu(fixture, root);
      expect(who.getAttribute('aria-expanded')).toBe('true');
      expect(items.map((i) => i.textContent?.trim())).toEqual(words);
      // Back to home, which takes this tab off the board, is apart from the rest.
      expect(items.at(-1)!.previousElementSibling?.getAttribute('role')).toBe('separator');
    },
  );

  it('goes back to the home page from the menu', () => {
    const { fixture, root } = render(false);
    let left = 0;
    fixture.componentInstance.goHome.subscribe(() => left++);
    openMenu(fixture, root).item('Back to home')!.click();
    expect(left).toBe(1);
  });

  it('lets a guest, whom only this browser knows, be forgotten on it', () => {
    const { fixture, root } = render(false);
    fixture.componentRef.setInput('guest', true);
    let forgotten = 0;
    fixture.componentInstance.forgetMe.subscribe(() => forgotten++);
    openMenu(fixture, root).item('Forget me on this computer...')!.click();
    expect(forgotten).toBe(1);
  });

  it('opens Settings', () => {
    const { fixture, root } = render(false);
    let settings = 0;
    fixture.componentInstance.openSettings.subscribe(() => settings++);
    openMenu(fixture, root).item('Settings')!.click();
    expect(settings).toBe(1);
  });

  it('opens Feedback in the help tab, as a link that closes the menu, so the game stays', () => {
    const opened = vi.spyOn(window, 'open').mockReturnValue({ opener: window } as Window);
    try {
      const { fixture, root } = render(false);
      const link = openMenu(fixture, root).item('Feedback') as HTMLAnchorElement;
      expect([link.getAttribute('href'), link.target]).toEqual(['#/feedback', HELP_TAB]);
      expect(link.title).toContain('wrong, confusing or missing');
      link.click();
      fixture.detectChanges();
      expect(opened).toHaveBeenCalledExactlyOnceWith(link.href, HELP_TAB);
      expect(root.querySelector('[role=menu]')).toBeNull();
    } finally {
      opened.mockRestore();
    }
  });

  it('shows About in a dialog over the board, its links in a new tab, and gives the focus back on Close', () => {
    const { fixture, root } = render(true);
    openMenu(fixture, root).item('About')!.click();
    fixture.detectChanges();
    expect(root.querySelector('[role=menu]')).toBeNull();

    const dialog = root.querySelector<HTMLElement>('[role=dialog]')!;
    expect(dialog.querySelector('h2')?.textContent).toBe('About RemoteRPG');
    expect(dialog.querySelector('.author')?.textContent).toContain('Made by');
    expect(dialog.querySelector('h3')?.textContent).toBe('Open source');
    const links = [...dialog.querySelectorAll<HTMLAnchorElement>('a')];
    expect(links.length).toBeGreaterThan(10);
    // Leaving the board would leave the game: the help in the help tab, the rest each in a new one
    expect(links[0].getAttribute('href')).toBe('https://github.com/osundblad/RemoteRPG');
    expect(links[1].getAttribute('href')).toBe('#/help');
    expect(links[1].target).toBe(HELP_TAB);
    expect(links[1].getAttribute('rel')).toBe('noopener');
    expect(links.filter((a) => a !== links[1]).every((a) => a.target === '_blank')).toBe(true);

    [...dialog.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Close')!.click();
    fixture.detectChanges();
    expect(root.querySelector('[role=dialog]')).toBeNull();
    expect(document.activeElement).toBe(root.querySelector('button.who'));
  });

  it('puts the focus on the first item, goes round with the arrow keys, and gives it back on Escape', async () => {
    vi.useFakeTimers();
    try {
      const { fixture, root } = render(true);
      const who = root.querySelector<HTMLButtonElement>('button.who')!;
      who.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      fixture.detectChanges();
      vi.runAllTimers();
      const items = [...root.querySelectorAll<HTMLElement>('[role=menuitem]')];
      expect(document.activeElement).toBe(items[0]);

      const key = (k: string) =>
        document.activeElement!.dispatchEvent(
          new KeyboardEvent('keydown', { key: k, bubbles: true }),
        );
      key('ArrowUp');
      expect(document.activeElement).toBe(items.at(-1));
      key('ArrowDown');
      expect(document.activeElement).toBe(items[0]);
      key('End');
      expect(document.activeElement).toBe(items.at(-1));
      key('Home');
      expect(document.activeElement).toBe(items[0]);

      key('Escape');
      fixture.detectChanges();
      expect(root.querySelector('[role=menu]')).toBeNull();
      expect(document.activeElement).toBe(who);
    } finally {
      vi.useRealTimers();
    }
  });

  it('closes with a click elsewhere, and is never open together with the People box', () => {
    const { fixture, root } = render(true);
    openMenu(fixture, root);
    document.body.click();
    fixture.detectChanges();
    expect(root.querySelector('[role=menu]')).toBeNull();

    openMenu(fixture, root);
    root.querySelector<HTMLButtonElement>('button[aria-label="People"]')!.click();
    fixture.detectChanges();
    expect(root.querySelector('[role=menu]')).toBeNull();
    expect(root.querySelector('.people-box')).not.toBeNull();

    openMenu(fixture, root);
    expect(root.querySelector('.people-box')).toBeNull();
  });
});

describe('BoardHeader at the table', () => {
  function atTable(isGm: boolean, signals = { away: [] as string[], hands: [] as string[] }) {
    const made = render(isGm);
    made.fixture.componentRef.setInput('participants', people);
    made.fixture.componentRef.setInput('selfId', isGm ? 'gm' : 'alice');
    made.fixture.componentRef.setInput('signals', signals);
    made.fixture.detectChanges();
    return { ...made, actions: providedBoardActions() };
  }
  const cardButton = (root: HTMLElement) =>
    root.querySelector<HTMLButtonElement>('button[aria-label="Safety card"]');

  it('gives a player a hand to raise and lower, and the GM none', () => {
    const { fixture, root, actions } = atTable(false);
    const hand = () => root.querySelector<HTMLButtonElement>('button.raise-hand')!;
    expect(hand().getAttribute('aria-label')).toBe('Raise hand');
    expect(hand().getAttribute('aria-pressed')).toBe('false');
    hand().click();
    expect(actions.raiseHand).toHaveBeenCalledWith(true);

    fixture.componentRef.setInput('signals', { away: [], hands: ['alice'] });
    fixture.detectChanges();
    expect(hand().getAttribute('aria-pressed')).toBe('true');
    expect(hand().classList).toContain('up');
    expect(hand().title).toBe('Lower your hand');
    hand().click();
    expect(actions.raiseHand).toHaveBeenCalledWith(false);
  });

  it('gives the GM no hand to raise', () => {
    expect(atTable(true).root.querySelector('button.raise-hand')).toBeNull();
  });

  it('marks People with a gold hand while hands are up, naming them in line', () => {
    const { fixture, root } = atTable(true);
    const people = () => root.querySelector<HTMLButtonElement>('button[aria-label=People]')!;
    expect(people().querySelector('.hands-up')).toBeNull();

    fixture.componentRef.setInput('signals', { away: [], hands: ['bob', 'alice'] });
    fixture.detectChanges();
    expect(people().querySelector('.hands-up')).not.toBeNull();
    expect(people().textContent).toContain('2/3');
    expect(people().title).toBe(
      'People: 2 of 3 connected, and the invite link. Hands up: Bob, then Alice',
    );
  });

  it('opens the safety card, which says what it does and plays the card chosen', () => {
    const { fixture, root, actions } = atTable(false);
    const button = cardButton(root)!;
    expect(button.title).toBe('Safety card: ask to skip, pause or rewind. Nobody sees who.');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    button.click();
    fixture.detectChanges();
    const menu = root.querySelector('.card-menu[role=menu]')!;
    expect(menu.querySelector('.card-lead')?.textContent?.trim()).toBe(
      'Everyone sees it at once. Nobody sees who sent it.',
    );
    expect(menu.querySelector('.no-gm')).toBeNull(); // Gina is on the board
    const items = [...menu.querySelectorAll<HTMLElement>('[role=menuitem]')];
    expect(
      items.map((i) =>
        [...i.querySelectorAll('strong, .sub')].map((part) => part.textContent?.trim()),
      ),
    ).toEqual([
      ['Skip this', "Move past what's happening"],
      ['Pause', 'A short break'],
      ['Rewind', 'Take back what just happened'],
      [],
    ]);
    expect(items[3].textContent?.trim()).toBe('How the safety card works');
    expect(items[3].getAttribute('href')).toBe('#/help#safety-tools');
    expect(items[3].getAttribute('target')).toBe(HELP_TAB);
    expect(items[3].getAttribute('rel')).toBe('noopener');

    items[2].click();
    fixture.detectChanges();
    expect(actions.playSafetyCard).toHaveBeenCalledWith('REWIND');
    expect(root.querySelector('.card-menu')).toBeNull();
    expect(document.activeElement).toBe(button);
    // Nothing marks the card as played here.
    expect(button.getAttribute('aria-pressed')).toBeNull();
    expect(button.className).toBe('small');
  });

  it('tells a player when no GM is on the board, and still plays the card', () => {
    const { fixture, root, actions } = atTable(false);
    fixture.componentRef.setInput('participants', [
      { ...people[0], presence: 'DISCONNECTED' },
      ...people.slice(1),
    ]);
    fixture.detectChanges();
    cardButton(root)!.click();
    fixture.detectChanges();
    expect(root.querySelector('.no-gm')?.textContent?.trim()).toBe(
      'No GM is on the board right now.',
    );
    root.querySelector<HTMLButtonElement>('.card-menu [role=menuitem]')!.click();
    expect(actions.playSafetyCard).toHaveBeenCalledWith('SKIP');
  });

  it('opens the card with the keyboard, and closes it with Escape or a click elsewhere', () => {
    vi.useFakeTimers();
    try {
      const { fixture, root } = atTable(true);
      const button = cardButton(root)!;
      button.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
      fixture.detectChanges();
      vi.runAllTimers();
      const items = [...root.querySelectorAll<HTMLElement>('.card-menu [role=menuitem]')];
      expect(document.activeElement).toBe(items[0]);
      items[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
      expect(document.activeElement).toBe(items[3]);

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      fixture.detectChanges();
      expect(root.querySelector('.card-menu')).toBeNull();
      expect(document.activeElement).toBe(button);

      button.click();
      fixture.detectChanges();
      document.body.click();
      fixture.detectChanges();
      expect(root.querySelector('.card-menu')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('is never open together with the People box or the menu', () => {
    const { fixture, root } = atTable(false);
    root.querySelector<HTMLButtonElement>('button[aria-label=People]')!.click();
    fixture.detectChanges();
    cardButton(root)!.click();
    fixture.detectChanges();
    expect(root.querySelector('.people-box')).toBeNull();
    expect(root.querySelector('.card-menu')).not.toBeNull();

    openMenu(fixture, root);
    expect(root.querySelector('.card-menu')).toBeNull();
    cardButton(root)!.click();
    fixture.detectChanges();
    expect(root.querySelector('.me-menu')).toBeNull();
    root.querySelector<HTMLButtonElement>('button[aria-label=People]')!.click();
    fixture.detectChanges();
    expect(root.querySelector('.card-menu')).toBeNull();
  });

  it('has no safety card when the campaign turned it off', () => {
    const { fixture, root } = atTable(false);
    fixture.componentRef.setInput('safetyCard', false);
    fixture.detectChanges();
    expect(cardButton(root)).toBeNull();
  });

  it('says the viewer is away, and back, from the menu under their name', () => {
    const { fixture, root, actions } = atTable(false);
    expect(root.querySelector<HTMLButtonElement>('button.who')!.title).toBe(
      'Alice, Player: Away, Settings, About, Feedback and Back to home',
    );
    openMenu(fixture, root).item('Away for a moment')!.click();
    expect(actions.setAway).toHaveBeenCalledWith(true);

    fixture.componentRef.setInput('signals', { away: ['alice'], hands: [] });
    fixture.detectChanges();
    openMenu(fixture, root).item("I'm back")!.click();
    expect(actions.setAway).toHaveBeenCalledWith(false);
  });

  describe('for a GM going away', () => {
    const rules = (playersFrozen: boolean) =>
      ({
        playersMoveAnyPc: false,
        playersAddTokens: true,
        playersDraw: true,
        playersFrozen,
      }) as SessionSettings;
    const AWAY = { away: ['gm'], hands: [] };
    const words = (view: ReturnType<typeof openMenu>) =>
      view.items.map((i) => i.textContent?.trim()).filter((w) => /away|back,|I'm back/i.test(w!));
    function gmMenu(frozen: boolean, signals?: { away: string[]; hands: string[] }, isGm = true) {
      const view = atTable(isGm, signals);
      view.fixture.componentRef.setInput('settings', rules(frozen));
      view.fixture.detectChanges();
      return { ...view, menu: openMenu(view.fixture, view.root) };
    }

    it('offers to pause the players too', () => {
      const { menu, actions } = gmMenu(false);
      expect(words(menu)).toEqual(['Away for a moment', 'Away, and pause the players']);
      menu.item('Away, and pause the players')!.click();
      expect(actions.goAwayPausing).toHaveBeenCalledOnce();
    });

    it('offers no pause while paused already, in the player view, or to a player', () => {
      expect(words(gmMenu(true).menu)).toEqual(['Away for a moment']);
      expect(words(gmMenu(false, undefined, false).menu)).toEqual(['Away for a moment']);

      const { fixture, root } = atTable(true);
      fixture.componentRef.setInput('settings', rules(false));
      fixture.componentRef.setInput('viewAsPlayers', true);
      fixture.detectChanges();
      expect(words(openMenu(fixture, root))).toEqual(['Away for a moment']);
    });

    it('asks on coming back whether the players move again, while they are paused', () => {
      const { menu, actions, fixture, root } = gmMenu(true, AWAY);
      expect(words(menu)).toEqual(["I'm back, let the players move", "I'm back"]);
      menu.item("I'm back, let the players move")!.click();
      expect(actions.comeBack).toHaveBeenLastCalledWith(true);
      fixture.detectChanges();
      openMenu(fixture, root).item("I'm back")!.click();
      expect(actions.comeBack).toHaveBeenLastCalledWith(false);
      expect(actions.setAway).not.toHaveBeenCalled();
    });

    it('just comes back when the players are not paused', () => {
      const { menu, actions } = gmMenu(false, AWAY);
      expect(words(menu)).toEqual(["I'm back"]);
      menu.item("I'm back")!.click();
      expect(actions.setAway).toHaveBeenCalledWith(false);
    });

    it('counts the GM as away once every GM on the board is', () => {
      const { fixture } = atTable(false, AWAY);
      fixture.componentRef.setInput('settings', rules(false));
      const gm = people.find((p) => p.id === 'gm')!;
      const away = (gms: Participant[]) => {
        fixture.componentRef.setInput('participants', gms);
        fixture.detectChanges();
        return fixture.debugElement.query(By.directive(PlayerRules)).componentInstance.gmAway();
      };
      expect(away([{ ...gm, presence: 'CONNECTED' }])).toBe(true);
      expect(
        away([
          { ...gm, presence: 'CONNECTED' },
          { ...gm, id: 'gm2', presence: 'CONNECTED' },
        ]),
      ).toBe(false);
      expect(away([{ ...gm, presence: 'DISCONNECTED' }])).toBe(false);
    });
  });
});
