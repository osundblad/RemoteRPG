import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpErrorResponse } from '@angular/common/http';
import { OwnerOffer, Participant, TableSignals } from '../../core/models';
import { PeoplePanel } from './people-panel';
import { provideBoardActions, providedBoardActions } from '../../../testing/board-actions';

const people: Participant[] = [
  { id: 'g', displayName: 'Gwen', role: 'GM', presence: 'CONNECTED' },
  { id: 'a', displayName: 'Alice', role: 'PLAYER', presence: 'CONNECTED' },
  { id: 'b', displayName: 'Bob', role: 'PLAYER', presence: 'CONNECTED' },
  { id: 'c', displayName: 'Cara', role: 'PLAYER', presence: 'DISCONNECTED' },
];

describe('PeoplePanel', () => {
  beforeEach(() => provideBoardActions());

  function create(opts: {
    selfId: string | null;
    isGm: boolean;
    rejoinLink?: (p: Participant) => Promise<string>;
    signals?: TableSignals;
  }) {
    const fixture = TestBed.createComponent(PeoplePanel);
    if (opts.rejoinLink) {
      providedBoardActions().rejoinLink.mockImplementation(opts.rejoinLink);
    }
    fixture.componentRef.setInput('participants', people);
    fixture.componentRef.setInput('selfId', opts.selfId);
    fixture.componentRef.setInput('isGm', opts.isGm);
    if (opts.signals) {
      fixture.componentRef.setInput('signals', opts.signals);
    }
    fixture.detectChanges();
    return fixture;
  }

  const link = (p: Participant) => `link-for-${p.displayName}`;

  function linkButtons(root: HTMLElement): HTMLButtonElement[] {
    return [...root.querySelectorAll('button')].filter((b) =>
      b.getAttribute('aria-label')?.startsWith('Rejoin link for'),
    ) as HTMLButtonElement[];
  }

  it('shows a connection dot for everyone except self, green or gray only', () => {
    const fixture = create({ selfId: 'a', isGm: false, rejoinLink: async (p) => link(p) });
    const root = fixture.nativeElement as HTMLElement;

    // Self (Alice) has no dot; the other three do.
    expect(root.querySelectorAll('.dot')).toHaveLength(3);
    // Gwen and Bob connected (plain), Cara disconnected (gray).
    expect(root.querySelectorAll('.dot.offline')).toHaveLength(1);
    expect(root.querySelector('[aria-label="Bob is connected"]')).toBeTruthy();
    expect(root.querySelector('[aria-label="Cara is disconnected"]')).toBeTruthy();
    expect(root.querySelector('[aria-label="Gwen is connected"]')).toBeTruthy();
  });

  describe('at the table', () => {
    const rowOf = (root: HTMLElement, name: string) =>
      [...root.querySelectorAll('li')].find((li) => li.textContent?.includes(name))!;

    it('shows a moon by those who said they are away, the viewer too', () => {
      const fixture = create({
        selfId: 'a',
        isGm: false,
        signals: { away: ['a', 'b'], hands: [] },
      });
      const root = fixture.nativeElement as HTMLElement;
      expect(rowOf(root, 'Bob').querySelector('.moon[aria-label="away"]')).not.toBeNull();
      expect(rowOf(root, 'Alice').querySelector('.moon')).not.toBeNull();
      expect(rowOf(root, 'Gwen').querySelector('.moon')).toBeNull();
      // Away is no connection state: Bob's dot stays green.
      expect(rowOf(root, 'Bob').querySelector('.dot.offline')).toBeNull();
    });

    it('lets the viewer say they are away, and back, from their own row', () => {
      const fixture = create({ selfId: 'a', isGm: false });
      const root = fixture.nativeElement as HTMLElement;
      const toggle = () => rowOf(root, 'Alice').querySelector<HTMLButtonElement>('.away-toggle')!;
      expect(toggle().textContent?.trim()).toBe('Away');
      expect(toggle().getAttribute('aria-pressed')).toBe('false');
      expect(rowOf(root, 'Bob').querySelector('.away-toggle')).toBeNull();
      toggle().click();
      expect(providedBoardActions().setAway).toHaveBeenCalledWith(true);

      fixture.componentRef.setInput('signals', { away: ['a'], hands: [] });
      fixture.detectChanges();
      expect(toggle().textContent?.trim()).toBe('Back');
      expect(toggle().getAttribute('aria-pressed')).toBe('true');
      toggle().click();
      expect(providedBoardActions().setAway).toHaveBeenCalledWith(false);
    });

    it('shows each hand with its place in line; a player lowers only their own', () => {
      const fixture = create({
        selfId: 'a',
        isGm: false,
        signals: { away: [], hands: ['b', 'a'] },
      });
      const root = fixture.nativeElement as HTMLElement;
      const bobs = rowOf(root, 'Bob').querySelector('.hand')!;
      expect(bobs.tagName).toBe('SPAN');
      expect(bobs.getAttribute('aria-label')).toBe('Hand up, number 1 in line');
      expect(bobs.textContent?.trim()).toBe('1');
      const own = rowOf(root, 'Alice').querySelector<HTMLButtonElement>('button.hand')!;
      expect(own.getAttribute('aria-label')).toBe('Lower the hand of Alice, number 2 in line');
      own.click();
      expect(providedBoardActions().lowerHand).toHaveBeenCalledWith('a');
      expect(rowOf(root, 'Gwen').querySelector('.hand')).toBeNull();
      expect(root.querySelector('.lower-all')).toBeNull();
    });

    it("lets the GM lower anybody's hand, or all of them", () => {
      const fixture = create({ selfId: 'g', isGm: true, signals: { away: [], hands: ['b'] } });
      const root = fixture.nativeElement as HTMLElement;
      rowOf(root, 'Bob').querySelector<HTMLButtonElement>('button.hand')!.click();
      expect(providedBoardActions().lowerHand).toHaveBeenCalledWith('b');
      const all = root.querySelector<HTMLButtonElement>('.lower-all')!;
      expect(all.textContent?.trim()).toBe('Lower all hands');
      all.click();
      expect(providedBoardActions().lowerHand).toHaveBeenCalledWith(null);

      fixture.componentRef.setInput('signals', { away: [], hands: [] });
      fixture.detectChanges();
      expect(root.querySelector('.lower-all')).toBeNull();
    });
  });

  it("offers a guest's rejoin link to the owner only, not to a co-GM, in an owned campaign", () => {
    const owned: Participant[] = [
      {
        id: 'o',
        displayName: 'Olga',
        role: 'GM',
        presence: 'CONNECTED',
        owner: true,
        account: true,
      },
      { id: 'g', displayName: 'Gwen', role: 'GM', presence: 'CONNECTED', account: true },
      { id: 'a', displayName: 'Alice', role: 'PLAYER', presence: 'CONNECTED' },
    ];
    const guestLinks = (selfId: string) => {
      const fixture = TestBed.createComponent(PeoplePanel);
      fixture.componentRef.setInput('participants', owned);
      fixture.componentRef.setInput('selfId', selfId);
      fixture.componentRef.setInput('isGm', true);
      fixture.detectChanges();
      return linkButtons(fixture.nativeElement as HTMLElement)
        .map((b) => b.getAttribute('aria-label'))
        .filter((label) => label === 'Rejoin link for Alice');
    };

    expect(guestLinks('o')).toEqual(['Rejoin link for Alice']);
    expect(guestLinks('g')).toEqual([]);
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
    providedBoardActions().removeParticipant.mockImplementation((p) => removed.push(p.id));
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

    function createOwned(
      selfId: string,
      addMember = vi.fn(async () => undefined),
      offer: OwnerOffer | null = null,
    ) {
      const fixture = TestBed.createComponent(PeoplePanel);
      const actions = providedBoardActions();
      actions.addMember.mockImplementation(addMember);
      fixture.componentRef.setInput('participants', owned);
      fixture.componentRef.setInput('campaign', 'Kryptan');
      fixture.componentRef.setInput('offer', offer);
      fixture.componentRef.setInput('selfId', selfId);
      fixture.componentRef.setInput('isGm', true);
      fixture.detectChanges();
      const root = fixture.nativeElement as HTMLElement;
      const button = (label: string) =>
        root.querySelector(`[aria-label="${label}"]`) as HTMLButtonElement | null;
      return { fixture, root, actions, button };
    }

    it('lets an owner who waits for approval add nobody and offer the campaign to nobody', () => {
      const { fixture, root, button } = createOwned('o');
      const email = root.querySelector<HTMLInputElement>('[aria-label="Email of someone to add"]')!;
      const add = root.querySelector<HTMLButtonElement>('form.add button')!;
      const offer = button('Offer the campaign to Hedda')!;
      expect([email.disabled, add.disabled, offer.disabled]).toEqual([false, false, false]);
      expect(button('Make Alice a GM')!.disabled).toBe(false);

      fixture.componentRef.setInput('awaitingApproval', true);
      fixture.detectChanges();

      expect([email.disabled, add.disabled, offer.disabled]).toEqual([true, true, true]);
      expect(button('Make Alice a GM')!.disabled).toBe(true);
      expect(button('Make Hedda a player')!.disabled).toBe(false);
    });

    it('lets the owner make signed-in players GMs, GMs players, and offer the campaign to a GM', () => {
      const { root, actions, button, fixture } = createOwned('o');

      expect(root.querySelector('.badge.owner')?.getAttribute('aria-label')).toBe(
        'Game Master, owner of the campaign',
      );
      expect(button('Make Alice a GM')).not.toBeNull();
      expect(button('Make Gus a GM')).toBeNull(); // a guest cannot be a GM
      expect(button('Make Olle a player')).toBeNull(); // the owner stays GM
      expect(button('remove Hedda')).not.toBeNull(); // the owner removes GMs

      button('Make Alice a GM')!.click();
      expect(actions.setParticipantRole).toHaveBeenCalledWith('a', 'GM');
      button('Make Hedda a player')!.click();
      expect(actions.setParticipantRole).toHaveBeenCalledWith('h', 'PLAYER');

      button('Offer the campaign to Hedda')!.click();
      fixture.detectChanges();
      expect(root.querySelector('h2')?.textContent).toBe('Offer the campaign to Hedda?');
      expect(actions.offerOwnership).not.toHaveBeenCalled();
      labeled(root, 'Offer it')!.click();
      expect(actions.offerOwnership).toHaveBeenCalledWith('h');
      fixture.detectChanges();
      expect(root.querySelector('app-modal')).toBeNull();
    });

    const labeled = (root: HTMLElement, words: string) =>
      [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === words);
    const toHedda = { participantId: 'h', needsApproval: false };

    it('shows the owner whom the campaign is offered to, to take it back before offering it again', () => {
      const { root, actions, button } = createOwned('o', undefined, toHedda);

      expect(root.querySelector('.waiting')?.textContent).toBe('Offered the campaign');
      expect(button('Offer the campaign to Hedda')).toBeNull();
      expect(root.querySelector('.offered')).toBeNull();
      button('Take back the offer to Hedda')!.click();
      expect(actions.withdrawOffer).toHaveBeenCalledOnce();
    });

    it('asks the GM it is offered to, who accepts it once told what it means', async () => {
      const { root, actions, fixture, button } = createOwned('h', undefined, toHedda);

      expect(root.querySelector('.offered p')?.textContent?.trim()).toBe(
        'Olle offers you this campaign.',
      );
      expect(button('Take back the offer to Hedda')).toBeNull();
      labeled(root, 'Accept...')!.click();
      fixture.detectChanges();
      expect(root.querySelector('h2')?.textContent).toBe('Become the owner of Kryptan?');
      expect(actions.answerOffer).not.toHaveBeenCalled();
      labeled(root, 'Become owner')!.click();
      expect(actions.answerOffer).toHaveBeenCalledWith(true);
      await fixture.whenStable();
      fixture.detectChanges();
      expect(root.querySelector('app-modal')).toBeNull();
    });

    it('lets them say no at once, and says when the answer did not get through', async () => {
      const { root, actions, fixture } = createOwned('h', undefined, toHedda);
      actions.answerOffer.mockRejectedValueOnce(new Error('offline'));

      labeled(root, 'No thanks')!.click();
      expect(actions.answerOffer).toHaveBeenCalledWith(false);
      await fixture.whenStable();
      fixture.detectChanges();
      expect(root.querySelector('.offered [role="alert"]')?.textContent).toBe(
        'Could not send your answer. Try again.',
      );
    });

    it('closes the question when the offer is taken back meanwhile', () => {
      const { root, fixture } = createOwned('h', undefined, toHedda);
      labeled(root, 'Accept...')!.click();
      fixture.detectChanges();

      fixture.componentRef.setInput('offer', null);
      fixture.detectChanges();

      expect(root.querySelector('app-modal, .offered')).toBeNull();
    });

    it('tells one who waits for approval that they can accept after it', () => {
      const { root } = createOwned('h', undefined, { ...toHedda, needsApproval: true });

      expect(root.querySelector('.offered p')?.textContent).toContain(
        'once an admin has approved your account',
      );
      expect(labeled(root, 'Accept...')).toBeUndefined();
      expect(labeled(root, 'No thanks')).toBeDefined();
    });

    it('shows a crown for every GM, gold for the owner, a shield for admins and a mark for guests, each with its words', () => {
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
            .querySelectorAll('.badges [role="img"]'),
        ].map((b) => b.getAttribute('aria-label'));

      // Olle owns the campaign and is an admin: both icons.
      expect(badges('Olle')).toEqual([
        'Game Master, owner of the campaign',
        'Admin of this server',
      ]);
      expect(badges('Hedda')).toEqual(['Game Master']);
      expect(badges('Alice')).toEqual([]);
      expect(badges('Gus')).toEqual(['Guest: joined without signing in']);
      // Each takes keyboard focus, which shows its words, as the pointer resting on it does
      expect(
        [...root.querySelectorAll('.badges [role="img"]')].map((b) => b.getAttribute('tabindex')),
      ).toEqual(['0', '0', '0', '0']);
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
