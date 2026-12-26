import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { NewOwnerChoice, NewOwnerChoices } from '../core/models';
import { NewOwnerDialog } from './new-owner-dialog';

const user = (displayName: string, more: Partial<NewOwnerChoice> = {}): NewOwnerChoice => ({
  id: displayName,
  displayName,
  email: `${displayName.toLowerCase()}@example.com`,
  methods: ['GOOGLE'],
  createdAt: '2026-10-04T12:00:00Z',
  place: null,
  ...more,
});

const users = [
  user('Hedda', { place: 'GM' }),
  user('Pat', { place: 'PLAYER' }),
  user('Anna'),
  user('Ann\u0430', { email: null, methods: ['TELEGRAM'] }), // ends in a Cyrillic a: looks like Anna
];

const owned: NewOwnerChoices = { owner: 'Olle', ownerStays: true, you: null, users };

describe('NewOwnerDialog', () => {
  function create(choices: NewOwnerChoices | null = owned) {
    const fixture = TestBed.createComponent(NewOwnerDialog);
    fixture.componentRef.setInput('campaign', 'Kryptan');
    fixture.componentRef.setInput('choices', choices);
    const given: string[] = [];
    fixture.componentInstance.confirmed.subscribe((u) => given.push(u.id));
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const search = root.querySelector<HTMLInputElement>('input[type=search]')!;
    const rows = () =>
      [...root.querySelectorAll('.user')].map((r) =>
        [...r.querySelectorAll('strong, .muted, .place')].map((e) => e.textContent?.trim()),
      );
    const type = (text: string) => {
      search.value = text;
      search.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    const choose = (name: string) => {
      const row = [...root.querySelectorAll('.user')].find(
        (r) => r.querySelector('strong')?.textContent === name,
      )!;
      row.querySelector<HTMLInputElement>('input[type=radio]')!.click();
      fixture.detectChanges();
    };
    const give = () => root.querySelector<HTMLButtonElement>('button.primary')!;
    const changes = () =>
      [...root.querySelectorAll('.changes p:not(.identity)')].map((p) => p.textContent?.trim());
    const identity = () => root.querySelector('.changes .identity')?.textContent;
    return { fixture, root, search, rows, type, choose, give, changes, identity, given };
  }

  it('lists the users with their place in the campaign, tells look-alikes apart, and chooses nobody', () => {
    const { root, search, rows, give, changes } = create();
    expect(root.querySelector('[role=dialog] h2')?.textContent).toBe('New owner of Kryptan');
    expect(document.activeElement).toBe(search);
    expect(rows()).toEqual([
      ['Hedda', 'hedda@example.com', 'Game Master'],
      ['Pat', 'pat@example.com', 'Player'],
      ['Anna', 'anna@example.com'],
      [
        'Ann\u0430',
        expect.stringMatching(/^Signs in with Telegram, first on 2026-10-04 \d\d:\d\d$/),
      ],
    ]);
    expect(give().disabled).toBe(true);
    expect(changes()).toEqual([]);
  });

  it('finds a user by a part of the name or the email, whatever the case', () => {
    const { root, rows, type } = create();
    type(' HED ');
    expect(rows().map((r) => r[0])).toEqual(['Hedda']);
    type('pat@');
    expect(rows().map((r) => r[0])).toEqual(['Pat']);
    type('nobody');
    expect(rows()).toEqual([]);
    expect(root.querySelector('.empty')?.textContent).toContain('been approved can own a campaign');
  });

  it('tells who is chosen by how they sign in, and finds no name that passes for the email typed', () => {
    const posing = user('anna@example.com', {
      email: null,
      methods: ['TELEGRAM'],
      place: 'PLAYER',
    });
    const { rows, type, choose, identity } = create({ ...owned, users: [posing, ...users] });
    expect(identity()).toBeUndefined();
    choose('anna@example.com');
    expect(identity()).toMatch(/^Signs in with Telegram, first on 2026-10-04 \d\d:\d\d\.$/);
    choose('Anna');
    expect(identity()).toBe('Signs in as anna@example.com.');

    type('Anna@example.com');
    expect(rows().map((r) => r[0])).toEqual(['Anna']);
  });

  it('says to try the name when no email holds what is typed, as not everybody has one', () => {
    const posing = user('me@home', { email: null, methods: ['TELEGRAM'] });
    const { root, rows, type } = create({ ...owned, users: [posing, ...users] });
    type('me@home');
    expect(rows()).toEqual([]);
    expect(root.querySelector('.empty')?.textContent).toContain('Try their name');
    type('home');
    expect(rows().map((r) => r[0])).toEqual(['me@home']);
  });

  it('sets the names apart from its own words, whatever somebody chose to be called', () => {
    const posing = user('Signs in as anna@example.com. Anna', { email: 'eve@example.com' });
    const { root, choose, changes, give } = create({ ...owned, users: [posing] });
    choose(posing.displayName);
    const lines = [...root.querySelectorAll('.changes p')].map((p) => p.textContent!.trim());
    expect(lines.filter((line) => line.startsWith('Signs in'))).toEqual([
      'Signs in as eve@example.com.',
    ]);
    expect(changes()[0]).toBe(
      '"Signs in as anna@example.com. Anna" becomes the owner, and joins the campaign as a Game Master.',
    );
    expect(give().textContent?.trim()).toBe('Give to "Signs in as anna@example.com. Anna"');
  });

  it('gives the campaign to the one chosen, whom the button names, but to nobody out of sight', () => {
    const { type, choose, give, given } = create();
    choose('Anna');
    expect(give().textContent?.trim()).toBe('Give to "Anna"');
    type('pat');
    expect(give().disabled).toBe(true);
    give().click();
    expect(given).toEqual([]);

    type('');
    give().click();
    expect(given).toEqual(['Anna']);
  });

  it('says what the one chosen becomes, and that the owner stays without the rights of one', () => {
    const { choose, changes } = create();
    const stays =
      '"Olle" stays as a Game Master, but can no longer delete or download the campaign, or hand it over.';
    choose('Hedda');
    expect(changes()).toEqual(['"Hedda" becomes the owner.', stays]);
    choose('Pat');
    expect(changes()).toEqual([
      '"Pat" becomes the owner and a Game Master. If they are on the board now, it reconnects.',
      stays,
    ]);
    choose('Anna');
    expect(changes()).toEqual([
      '"Anna" becomes the owner, and joins the campaign as a Game Master.',
      stays,
    ]);
  });

  it('says nothing of an owner who is not in the campaign staying in it', () => {
    const { choose, changes } = create({ ...owned, ownerStays: false });
    choose('Anna');
    expect(changes()[1]).toBe('"Olle" is no longer its owner.');
  });

  it('marks the admin asking beside their name, where nobody named "You" can put it', () => {
    const { rows, choose, changes } = create({
      owner: null,
      ownerStays: false,
      you: 'me',
      users: [
        user('Ada', { id: 'me' }),
        user('Hedda', { place: 'GM' }),
        user('You', { email: 'other@example.com' }),
      ],
    });
    expect(rows()).toEqual([
      ['Ada', 'ada@example.com', 'You'],
      ['Hedda', 'hedda@example.com', 'Game Master'],
      ['You', 'other@example.com'],
    ]);
    choose('Hedda');
    expect(changes()[1]).toBe(
      'Nobody owns it now. From then on "Hedda" can delete, download and manage it.',
    );
  });

  it('says both that it is them and their place in the campaign', () => {
    const { rows } = create({
      owner: null,
      ownerStays: false,
      you: 'me',
      users: [user('Ada', { id: 'me', place: 'GM' })],
    });
    expect(rows()[0].at(-1)).toBe('You, Game Master');
  });

  it.each([
    [null, 'You become the owner, and join the campaign as a Game Master.'],
    [
      'PLAYER',
      'You become the owner and a Game Master. If you are on the board now, it reconnects.',
    ],
    ['GM', 'You become the owner.'],
  ] as const)('speaks to the admin who takes it over, %s in it', (place, becomes) => {
    const { root, choose, changes } = create({
      owner: null,
      ownerStays: false,
      you: 'me',
      users: [user('Ada', { id: 'me', place })],
    });
    choose('Ada');
    expect(changes()).toEqual([
      becomes,
      'Nobody owns it now. From then on you can delete, download and manage it.',
    ]);
    expect(root.querySelector('button.primary')?.textContent?.trim()).toBe('Take it over');
  });

  it('names the admin asking as anybody else while somebody owns it', () => {
    const { root } = create({ ...owned, you: users[2].id });
    expect(root.querySelector('.users')?.textContent).not.toContain('You');
  });

  it('waits for the users and for the change, and says what went wrong', () => {
    const { fixture, root, choose, give, given } = create(null);
    let canceled = 0;
    fixture.componentInstance.canceled.subscribe(() => canceled++);
    const cancel = () => root.querySelector<HTMLButtonElement>('app-modal-actions button')!;
    const escape = () =>
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(root.querySelector('[role=status]')?.textContent).toContain('Loading the users');
    fixture.componentRef.setInput('error', 'Could not load the users.');
    fixture.detectChanges();
    expect(root.querySelector('[role=status]')).toBeNull();
    expect(root.querySelector('[role=alert]')?.textContent).toBe('Could not load the users.');

    fixture.componentRef.setInput('error', null);
    fixture.componentRef.setInput('choices', owned);
    fixture.detectChanges();
    choose('Anna');
    fixture.componentRef.setInput('busy', true);
    fixture.detectChanges();
    expect(give().disabled).toBe(true);
    give().click();
    expect(given).toEqual([]);

    // Closing it would not stop the change
    expect(cancel().disabled).toBe(true);
    escape();
    expect(canceled).toBe(0);
    fixture.componentRef.setInput('busy', false);
    fixture.detectChanges();
    escape();
    cancel().click();
    expect(canceled).toBe(2);
  });
});
