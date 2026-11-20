import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { HttpErrorResponse } from '@angular/common/http';
import { BoardStore } from '../../core/board.store';
import { Participant } from '../../core/models';
import { PeoplePanel } from './people-panel';

const people: Participant[] = [
  { id: 'g', displayName: 'Gwen', role: 'GM', presence: 'CONNECTED' },
  { id: 'a', displayName: 'Alice', role: 'PLAYER', presence: 'CONNECTED' },
  { id: 'b', displayName: 'Bob', role: 'PLAYER', presence: 'AWAY' },
  { id: 'c', displayName: 'Cara', role: 'PLAYER', presence: 'DISCONNECTED' },
];

describe('PeoplePanel', () => {
  function create(opts: {
    selfId: string | null;
    isGm: boolean;
    rejoinLink?: ((p: Participant) => Promise<string>) | null;
  }) {
    const fixture = TestBed.createComponent(PeoplePanel);
    fixture.componentRef.setInput('participants', people);
    fixture.componentRef.setInput('selfId', opts.selfId);
    fixture.componentRef.setInput('isGm', opts.isGm);
    fixture.componentRef.setInput('rejoinLink', opts.rejoinLink ?? null);
    fixture.detectChanges();
    return fixture;
  }

  const link = (p: Participant) => `link-for-${p.displayName}`;

  function linkButtons(root: HTMLElement): HTMLButtonElement[] {
    return [...root.querySelectorAll('button')].filter((b) =>
      b.getAttribute('aria-label')?.startsWith('Rejoin link for'),
    ) as HTMLButtonElement[];
  }

  it('shows a connection dot for everyone except self, coloured by presence', () => {
    const fixture = create({ selfId: 'a', isGm: false, rejoinLink: async (p) => link(p) });
    const root = fixture.nativeElement as HTMLElement;

    // Self (Alice) has no dot; the other three do.
    expect(root.querySelectorAll('.dot')).toHaveLength(3);
    // Gwen connected (plain), Bob away (yellow), Cara disconnected (grey).
    expect(root.querySelectorAll('.dot.away')).toHaveLength(1);
    expect(root.querySelectorAll('.dot.offline')).toHaveLength(1);
    expect(root.querySelector('[aria-label="Bob is away"]')).toBeTruthy();
    expect(root.querySelector('[aria-label="Cara is disconnected"]')).toBeTruthy();
    expect(root.querySelector('[aria-label="Gwen is connected"]')).toBeTruthy();
  });

  it('offers a self rejoin link to a player, and no controls for others', async () => {
    const written: string[] = [];
    vi.stubGlobal('navigator', { clipboard: { writeText: async (t: string) => written.push(t) } });
    const asked: string[] = [];
    const fixture = create({
      selfId: 'a',
      isGm: false,
      rejoinLink: async (p) => {
        asked.push(p.id);
        return link(p);
      },
    });
    const root = fixture.nativeElement as HTMLElement;

    // Only the self (Alice) row has a link button; no remove buttons for a player.
    const buttons = linkButtons(root);
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(['Rejoin link for Alice']);
    expect(root.querySelector('[aria-label^="remove"]')).toBeNull();
    expect(buttons[0].textContent?.trim()).toBe('Rejoin link');
    // A small button: the global button.link would make it look like a link in a sentence.
    expect(buttons[0].classList).toContain('small');
    expect(buttons[0].classList).not.toContain('link');

    buttons[0].click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(asked).toEqual(['a']);
    expect(written).toEqual(['link-for-Alice']);
    expect(buttons[0].textContent?.trim()).toBe('Copied');
    vi.unstubAllGlobals();
  });

  it("copies a link the server makes within the click, as Safari wants, and says so when it can't be made", async () => {
    class FakeClipboardItem {
      constructor(readonly items: Record<string, Promise<Blob>>) {}
    }
    const write = vi.fn(async (items: FakeClipboardItem[]) => {
      await items[0].items['text/plain'];
    });
    vi.stubGlobal('ClipboardItem', FakeClipboardItem);
    vi.stubGlobal('navigator', { clipboard: { write, writeText: vi.fn() } });
    let answer!: (link: string) => void;
    const fixture = create({
      selfId: 'g',
      isGm: true,
      rejoinLink: (p) =>
        p.id === 'g'
          ? new Promise<string>((resolve) => (answer = resolve))
          : Promise.reject(new Error('Server down')),
    });
    const root = fixture.nativeElement as HTMLElement;
    const [gwen, alice] = linkButtons(root);

    gwen.click();
    expect(write).toHaveBeenCalledTimes(1); // before the server has answered
    answer('link-for-Gwen');
    await fixture.whenStable();
    fixture.detectChanges();
    const [[items]] = write.mock.calls as unknown as [[FakeClipboardItem[]]];
    expect(await (await items[0].items['text/plain']).text()).toBe('link-for-Gwen');
    expect(gwen.textContent?.trim()).toBe('Copied');

    alice.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(root.querySelector('[role=alert]')?.textContent?.trim()).toBe(
      'Could not make the link.',
    );
    expect(alice.textContent?.trim()).toBe('Rejoin link');
    vi.unstubAllGlobals();
  });

  it('marks nobody a guest where nobody is signed in', () => {
    const fixture = create({ selfId: 'a', isGm: false });
    const root = fixture.nativeElement as HTMLElement;

    expect(root.querySelector('.badge.guest')).toBeNull();
    expect(root.querySelectorAll('.badge')).toHaveLength(1); // Gwen's GM crown
  });

  it('lets the GM copy a link for themselves and every player, and remove disconnected players', () => {
    const removed: string[] = [];
    const fixture = create({ selfId: 'g', isGm: true, rejoinLink: async (p) => link(p) });
    fixture.componentInstance.remove.subscribe((p) => removed.push(p.id));
    const root = fixture.nativeElement as HTMLElement;

    // A link button for the GM (self) and for each player.
    expect(linkButtons(root).map((b) => b.getAttribute('aria-label'))).toEqual([
      'Rejoin link for Gwen',
      'Rejoin link for Alice',
      'Rejoin link for Bob',
      'Rejoin link for Cara',
    ]);
    // Dots for the three others (not the GM's own row).
    expect(root.querySelectorAll('.dot')).toHaveLength(3);
    // Only the disconnected player (Cara) can be removed.
    expect(root.querySelector('[aria-label="remove Alice"]')).toBeNull();
    expect(root.querySelector('[aria-label="remove Bob"]')).toBeNull();
    const trash = root.querySelector('[aria-label="remove Cara"]') as HTMLButtonElement;
    expect(trash).toBeTruthy();

    trash.click();
    expect(removed).toEqual(['c']);
  });

  it('offers the GM no link for a player with an account, who comes back by signing in', () => {
    const withAccount: Participant[] = [
      { id: 'g', displayName: 'Gwen', role: 'GM', presence: 'CONNECTED' },
      { id: 'a', displayName: 'Alice', role: 'PLAYER', presence: 'CONNECTED', account: true },
      { id: 'b', displayName: 'Bob', role: 'PLAYER', presence: 'CONNECTED' },
    ];
    const fixture = create({ selfId: 'g', isGm: true, rejoinLink: async (p) => link(p) });
    fixture.componentRef.setInput('participants', withAccount);
    fixture.detectChanges();

    expect(linkButtons(fixture.nativeElement).map((b) => b.getAttribute('aria-label'))).toEqual([
      'Rejoin link for Gwen',
      'Rejoin link for Bob',
    ]);
    // Where people sign in, the GM adds them by their email.
    const email = (fixture.nativeElement as HTMLElement).querySelector('input[type=email]');
    expect(email?.getAttribute('placeholder')).toBe('Add by email');
  });

  describe('in a campaign with an owner', () => {
    const owned: Participant[] = [
      {
        id: 'o',
        displayName: 'Olle',
        role: 'GM',
        presence: 'CONNECTED',
        account: true,
        owner: true,
      },
      { id: 'h', displayName: 'Hedda', role: 'GM', presence: 'DISCONNECTED', account: true },
      { id: 'a', displayName: 'Alice', role: 'PLAYER', presence: 'CONNECTED', account: true },
      { id: 'g', displayName: 'Gus', role: 'PLAYER', presence: 'CONNECTED' },
    ];

    function createOwned(selfId: string, addMember = vi.fn(async () => undefined)) {
      const store = { setParticipantRole: vi.fn(), transferOwnership: vi.fn(), addMember };
      TestBed.configureTestingModule({ providers: [{ provide: BoardStore, useValue: store }] });
      const fixture = TestBed.createComponent(PeoplePanel);
      fixture.componentRef.setInput('participants', owned);
      fixture.componentRef.setInput('selfId', selfId);
      fixture.componentRef.setInput('isGm', true);
      fixture.detectChanges();
      const root = fixture.nativeElement as HTMLElement;
      const button = (label: string) =>
        root.querySelector(`[aria-label="${label}"]`) as HTMLButtonElement | null;
      return { fixture, root, store, button };
    }

    it('lets the owner make signed-in players GMs, GMs players, and give the campaign to a GM', () => {
      const { root, store, button, fixture } = createOwned('o');

      expect(root.querySelector('.badge.owner')?.getAttribute('title')).toBe(
        'Game Master, owner of the campaign',
      );
      expect(button('Make Alice a GM')).not.toBeNull();
      expect(button('Make Gus a GM')).toBeNull(); // a guest cannot be a GM
      expect(button('Make Olle a player')).toBeNull(); // the owner stays GM
      expect(button('remove Hedda')).not.toBeNull(); // the owner removes GMs

      button('Make Alice a GM')!.click();
      expect(store.setParticipantRole).toHaveBeenCalledWith('a', 'GM');
      button('Make Hedda a player')!.click();
      expect(store.setParticipantRole).toHaveBeenCalledWith('h', 'PLAYER');

      button('Give the campaign to Hedda')!.click();
      fixture.detectChanges();
      (
        [...root.querySelectorAll('button')].find(
          (b) => b.textContent?.trim() === 'Give it away',
        ) as HTMLButtonElement
      ).click();
      expect(store.transferOwnership).toHaveBeenCalledWith('h');
    });

    it('shows a crown for every GM, gold for the owner, a shield for admins and a mark for guests', () => {
      const store = { setParticipantRole: vi.fn(), transferOwnership: vi.fn(), addMember: vi.fn() };
      TestBed.configureTestingModule({ providers: [{ provide: BoardStore, useValue: store }] });
      const fixture = TestBed.createComponent(PeoplePanel);
      fixture.componentRef.setInput('participants', [
        { ...owned[0], admin: true },
        ...owned.slice(1),
      ] satisfies Participant[]);
      fixture.componentRef.setInput('selfId', 'a');
      fixture.componentRef.setInput('isGm', false);
      fixture.detectChanges();
      const root = fixture.nativeElement as HTMLElement;
      const badges = (name: string) =>
        [
          ...[...root.querySelectorAll('li')]
            .find((li) => li.querySelector('.name')?.textContent?.includes(name))!
            .querySelectorAll('.badge'),
        ].map((b) => b.getAttribute('title'));

      // Olle owns the campaign and is an admin: both icons.
      expect(badges('Olle')).toEqual(['Game Master, owner of the campaign', 'Admin of the server']);
      expect(badges('Hedda')).toEqual(['Game Master']);
      expect(badges('Alice')).toEqual([]);
      expect(badges('Gus')).toEqual(['Guest: joined without signing in']);
      expect(root.textContent).toContain('(Game Master, owner)');
    });

    it('gives another GM no say over roles or GMs', () => {
      const { button } = createOwned('h');

      expect(button('Make Alice a GM')).toBeNull();
      expect(button('Make Hedda a player')).toBeNull();
      expect(button('remove Olle')).toBeNull();
    });

    it('lets a GM add someone who signed in, by email, and says why not', async () => {
      const addMember = vi
        .fn()
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(
          new HttpErrorResponse({
            status: 404,
            error: { message: 'Nobody with that email has signed in here' },
          }),
        );
      const { root, fixture } = createOwned('h', addMember);
      const input = root.querySelector('input[type=email]') as HTMLInputElement;
      const form = input.closest('form') as HTMLFormElement;

      input.value = ' new@example.com ';
      form.requestSubmit();
      await fixture.whenStable();
      expect(addMember).toHaveBeenCalledWith('new@example.com');

      input.value = 'nobody@example.com';
      form.requestSubmit();
      await new Promise((resolve) => setTimeout(resolve));
      fixture.detectChanges();
      expect(root.querySelector('.problem')?.textContent).toContain('Nobody with that email');
    });
  });
});
