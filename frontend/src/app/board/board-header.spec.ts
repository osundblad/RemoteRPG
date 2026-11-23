import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { describe, expect, it, vi } from 'vitest';
import { Participant } from '../core/models';
import { provideBoardActions } from '../../testing/board-actions';
import { BoardHeader } from './board-header';
import { toolDisplay } from './board-toolbar';
import { Icon } from '../ui/icon';

const people: Participant[] = [
  { id: 'gm', displayName: 'Gina', role: 'GM', presence: 'CONNECTED' },
  { id: 'alice', displayName: 'Alice', role: 'PLAYER', presence: 'CONNECTED' },
  { id: 'bob', displayName: 'Bob', role: 'PLAYER', presence: 'DISCONNECTED' },
];

function render(isGm: boolean) {
  const fixture = TestBed.createComponent(BoardHeader);
  fixture.componentRef.setInput('sessionName', 'Campaign');
  fixture.componentRef.setInput('displayName', 'Alice');
  fixture.componentRef.setInput('isGm', isGm);
  fixture.componentRef.setInput('connection', 'connected');
  fixture.detectChanges();
  return { fixture, root: fixture.nativeElement as HTMLElement };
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
      'Tool: Move, tokens snap to the middle of squares',
    );

    fixture.componentRef.setInput('toolSnap', 'HALF');
    fixture.detectChanges();
    expect(grid()).toBe('grid');
    expect(root.querySelector('.tool')!.getAttribute('title')).toBe(
      'Tool: Move, tokens snap to half squares',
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

    const player = render(false).root.querySelector('.role')!;
    expect(player.getAttribute('aria-label')).toBe('Player');
    expect(player.classList).not.toContain('gm');
  });
});

describe('BoardHeader admin access', () => {
  it('shows the Game sessions button to a GM, named as its page, and emits when clicked', () => {
    const { fixture, root } = render(true);
    const opened: boolean[] = [];
    fixture.componentInstance.openAdmin.subscribe(() => opened.push(true));

    (root.querySelector('button[aria-label="Game sessions"]') as HTMLButtonElement).click();

    expect(opened).toEqual([true]);
  });

  it('does not show the Game sessions button to a player', () => {
    expect(render(false).root.querySelector('button[aria-label="Game sessions"]')).toBeNull();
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
  it('lets a GM ask for a new join code, only once they confirm', () => {
    provideBoardActions();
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

describe('BoardHeader connection', () => {
  it('shows only a small dot while connected', () => {
    const conn = render(true).root.querySelector('.conn')!;
    expect(conn.classList).toContain('ok');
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
});

describe('BoardHeader help', () => {
  it.each([true, false])('links everybody to the help in a new tab (GM: %s)', (isGm) => {
    const help = render(isGm).root.querySelector<HTMLAnchorElement>('a[aria-label="Help"]')!;
    expect(help.getAttribute('href')).toBe('#/help');
    expect(help.target).toBe('_blank');
  });
});

describe('BoardHeader people', () => {
  function withCode(isGm = true) {
    // The box's people list asks the page's actions for rejoin links and changes.
    provideBoardActions();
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

  it("keeps the GM's join code and invite link above who is in the game, in a box behind the button", () => {
    const { button, box, open } = withCode();
    expect(box()).toBeNull();

    open();

    expect(button().getAttribute('aria-expanded')).toBe('true');
    const invite = box()!.querySelector('[aria-label="Invite players"]');
    expect(invite?.querySelector('code')?.textContent).toBe('ABCD2345');
    expect(invite?.textContent).toContain('Copy invite link');
    expect(invite?.textContent).toContain('New code');
    expect(box()!.querySelector('app-people-panel')?.textContent).toContain('Bob');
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
  it('says in words what each page button opens', () => {
    const words = [...render(true).root.querySelectorAll('.labelled .word')].map((b) =>
      b.textContent?.trim(),
    );
    expect(words).toEqual(['People', 'Tables', 'Campaign', 'Game sessions', 'Settings', 'Help']);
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
    expect(render(false).root.querySelector('button[aria-label="Campaign"]')).toBeNull();
  });
});

describe('BoardHeader leave', () => {
  it.each([true, false])('puts Leave last, apart from the pages (GM: %s)', (isGm) => {
    const { fixture, root } = render(isGm);
    let left = 0;
    fixture.componentInstance.leave.subscribe(() => left++);
    const last = root.lastElementChild as HTMLElement;
    expect(last.textContent?.trim()).toBe('Leave');
    expect(last.previousElementSibling?.classList).toContain('leave-separator');
    last.click();
    expect(left).toBe(1);
  });
});
