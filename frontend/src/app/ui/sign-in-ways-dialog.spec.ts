import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { SignInProvider, SignInWay } from '../core/models';
import { signInWay } from '../../testing/sign-in-ways';
import { SignInWaysDialog } from './sign-in-ways-dialog';

const google = signInWay('GOOGLE', { email: 'olle@example.com', current: true });
const telegram = signInWay('TELEGRAM', { name: 'Olle', addedAt: '2026-12-12T10:00:00Z' });

function render(
  ways: SignInWay[] | null,
  inputs: {
    user?: string;
    offered?: SignInProvider[];
    message?: string;
    error?: string;
    busy?: boolean;
  } = {},
) {
  const fixture = TestBed.createComponent(SignInWaysDialog);
  document.body.append(fixture.nativeElement);
  const told = {
    remove: vi.fn(),
    signInAgain: vi.fn(),
    add: vi.fn(),
    retry: vi.fn(),
    closed: vi.fn(),
  };
  fixture.componentRef.setInput('ways', ways);
  for (const [name, value] of Object.entries(inputs)) {
    fixture.componentRef.setInput(name, value);
  }
  for (const name of Object.keys(told) as (keyof typeof told)[]) {
    fixture.componentInstance[name].subscribe(told[name] as (value: unknown) => void);
  }
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const button = (label: string) =>
    [...el.querySelectorAll('button')].find(
      (b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === label,
    );
  const press = (label: string) => {
    button(label)!.click();
    fixture.detectChanges();
  };
  const question = () =>
    el.querySelector('[role="group"]')?.textContent?.replace(/\s+/g, ' ') ?? null;
  return { fixture, el, button, press, question, ...told };
}

describe('SignInWaysDialog', () => {
  describe("for one's own", () => {
    it('lists them, says which is in use here, and offers those the user has none of', () => {
      const { el, press, add } = render([{ ...google, removal: 'SIGN_IN_AGAIN' }, telegram], {
        offered: ['GOOGLE', 'DISCORD', 'TELEGRAM'],
      });

      const rows = [...el.querySelectorAll('li')].map((li) => li.textContent);
      expect(rows[0]).toContain('olle@example.com');
      expect(rows[0]).toContain('Signed in with this here');
      expect(rows[1]).toContain('Added 2026-12-12');
      expect(rows[1]).not.toContain('Signed in with this here');
      expect([...el.querySelectorAll('.add button')].map((b) => b.textContent?.trim())).toEqual([
        'Add Discord',
      ]);
      press('Add Discord');
      expect(add).toHaveBeenCalledWith('DISCORD');
    });

    it('asks in the row before it removes one, saying what goes and what stays', () => {
      const { press, question, remove } = render([google, { ...telegram, boardOpen: true }]);

      press('Remove Telegram, named "Olle"');

      expect(remove).not.toHaveBeenCalled();
      expect(question()).toContain('Remove Telegram (named "Olle")?');
      expect(question()).toContain('Your account, campaigns and characters stay.');
      expect(question()).toContain('A board is open right now');
      expect(question()).toContain('you get a new, empty account');
      press('Remove Telegram');
      expect(remove).toHaveBeenCalledWith(expect.objectContaining({ id: telegram.id }));
    });

    it('says that the one in use signs this browser out too, and which to use from then on', () => {
      const { press, question, button } = render([google, telegram]);

      press('Remove Google, olle@example.com');

      expect(question()).toContain('You are signed out on this browser too');
      expect(question()).toContain(
        'From then on, sign in with Telegram (named "Olle"): make sure you can.',
      );
      expect(button('Remove Google and sign out')).toBeDefined();
    });

    it('says when the account loses its email, or the one removed comes back by its email', () => {
      const { press, question } = render([
        { ...google, emailChanges: true, emailAfter: null },
        { ...telegram, sameEmailAs: 'GOOGLE', emailChanges: true, emailAfter: 'b@example.com' },
      ]);

      press('Remove Google, olle@example.com');
      expect(question()).toContain('Your account will have no email.');
      press('Cancel');
      press('Remove Telegram, named "Olle"');
      expect(question()).toContain('It has the same email as Google');
      expect(question()).toContain("Your account's email becomes b@example.com.");
      expect(question()).not.toContain('empty account');
    });

    it('offers to sign in again with one that can only be removed then, and says who else can', () => {
      const old = signInWay('GOOGLE', { email: 'old@example.com', removal: 'SIGN_IN_AGAIN' });
      const { el, press, signInAgain, button } = render([old, { ...telegram, current: true }], {
        offered: ['GOOGLE', 'TELEGRAM'],
      });

      expect(button('Remove Google, old@example.com')).toBeUndefined();
      press('Sign in again with Google, old@example.com to remove it');
      expect(signInAgain).toHaveBeenCalledWith(old);
      expect(el.textContent).toContain(
        "Can't sign in with Google any more? Ask an admin of this server to remove it.",
      );
    });

    it('offers no removal of the only one, nor of the one a superadmin is known by', () => {
      const only = render([{ ...google, removal: 'LAST' }]);
      expect(only.el.querySelector('li button')).toBeNull();
      expect(only.el.textContent).toContain('Add another, and you can still get in');

      const chief = render([{ ...google, removal: 'SUPERADMIN' }, telegram]);
      expect(chief.el.querySelector('li button')?.getAttribute('aria-label')).toBe(
        'Remove Telegram, named "Olle"',
      );
      expect(chief.el.textContent).toContain('you would lose your superadmin role');
    });
  });

  describe('with as many as there may be', () => {
    const ways = (count: number, provider: SignInProvider = 'GOOGLE') =>
      Array.from({ length: count }, (_, n) => signInWay(provider, { id: `way-${n}` }));
    const most = (el: HTMLElement) => el.querySelector('.most')?.textContent ?? null;
    const offered: SignInProvider[] = ['GOOGLE', 'DISCORD'];

    it('says nothing of a most below it', () => {
      const { el, button } = render(ways(4), { offered });

      expect(most(el)).toBeNull();
      expect(button('Add Discord')).toBeDefined();
    });

    it.each([5, 7])('offers no other with %i, and says how to add one', (count) => {
      const { el, button } = render(ways(count), { offered });

      expect(button('Add Discord')).toBeUndefined();
      expect(most(el)).toBe(
        'An account can have at most 5 ways to sign in. ' +
          "To add another, first remove one you no longer use or don't recognize.",
      );
    });

    it('promises no other where a removal would bring none to add', () => {
      const { el } = render(ways(5), { offered: ['GOOGLE'] });

      expect(most(el)).toBe('An account can have at most 5 ways to sign in.');
    });

    it('tells an admin why the user can add no other', () => {
      const { el } = render(ways(5), { user: 'Ulla' });

      expect(most(el)).toContain('Ulla can add another once fewer than 5 are left.');
    });

    it.each([
      [5, 'later adds it back'],
      [6, 'later does not work while there are 5 or more'],
    ])('says whether one of %i comes back by its email', (count, said) => {
      const [first, ...others] = ways(count);
      const { press, question } = render([
        { ...first, email: 'a@example.com', sameEmailAs: 'GOOGLE' },
        ...others,
      ]);

      press('Remove Google, a@example.com');

      expect(question()).toContain(said);
    });
  });

  it('has the place where what was done is read out before anything is', () => {
    const { fixture, el } = render([google, telegram]);
    const status = el.querySelector('[role="status"]')!;
    expect(status.textContent?.trim()).toBe('');

    fixture.componentRef.setInput('message', 'Discord removed.');
    fixture.detectChanges();

    expect(el.querySelector('[role="status"]')).toBe(status);
    expect(status.textContent).toContain('Discord removed.');
  });

  it('tells an email the provider has not verified from one it has', () => {
    const typed = { name: 'Mallory', email: 'olle@example.com', emailVerified: false };
    const { el, button } = render([
      google,
      signInWay('DISCORD', typed),
      signInWay('TELEGRAM', { ...typed, name: null }),
    ]);

    const rows = [...el.querySelectorAll('li')].map((li) => li.textContent);
    expect(rows[0]).not.toContain('not verified');
    expect(rows[1]).toContain('(not verified)');
    expect(button('Remove Discord, named "Mallory"')).toBeDefined();
    expect(button('Remove Telegram, olle@example.com, not verified')).toBeDefined();
  });

  it('tells a name that looks like an email from an email', () => {
    const { el, press, question } = render([
      google,
      signInWay('TELEGRAM', { name: 'olle@example.com', emailVerified: false }),
    ]);

    expect(el.querySelectorAll('li')[1].textContent).toContain('named "olle@example.com"');
    press('Remove Telegram, named "olle@example.com"');
    expect(question()).toContain('Remove Telegram (named "olle@example.com")?');
  });

  it('tells an admin what is left, offering neither to add nor to sign in', () => {
    const { el, press, question } = render(
      [{ ...google, current: false, endsSignUpMessages: true }, telegram],
      { user: 'Olle' },
    );

    expect(el.querySelector('h2')?.textContent).toContain('How Olle signs in');
    expect(el.querySelector('.add')).toBeNull();
    press('Remove Google, olle@example.com');
    expect(question()).toContain(
      `Remove Google (olle@example.com) from Olle's account? After this, only Telegram (named "Olle") opens it.`,
    );
    expect(question()).toContain("You can't put it back for them.");
    expect(question()).toContain(
      'They will no longer get Telegram messages about new accounts or the database.',
    );
  });

  it('says to an admin that the last one stays', () => {
    const { el } = render([{ ...google, removal: 'LAST' }], { user: 'Olle' });

    expect(el.textContent).toContain('At least one way to sign in always stays.');
    expect(el.querySelector('li button')).toBeNull();
  });

  it('puts the focus on Cancel as it asks, and back on the button; Escape answers no first', async () => {
    const { fixture, press, question, closed, button } = render([google, telegram]);
    press('Remove Telegram, named "Olle"');
    await fixture.whenStable();
    expect(document.activeElement?.textContent?.trim()).toBe('Cancel');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    await fixture.whenStable();

    expect(question()).toBeNull();
    expect(closed).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(button('Remove Telegram, named "Olle"'));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(closed).toHaveBeenCalledOnce();
  });

  it('puts the focus on what is next once one is removed', async () => {
    const { fixture, press } = render([google, telegram]);
    press('Remove Telegram, named "Olle"');

    fixture.componentRef.setInput('ways', [{ ...google, removal: 'LAST' }]);
    fixture.componentRef.setInput('message', 'Telegram (named "Olle") removed.');
    fixture.componentInstance.removed();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(document.activeElement?.textContent?.trim()).toBe('Close');
    expect(fixture.nativeElement.querySelector('[role="status"]')?.textContent).toContain(
      'Telegram (named "Olle") removed.',
    );
  });

  it('says that it loads, and why it could not, to try again', () => {
    expect(render(null).el.querySelector('[role="status"]')?.textContent).toContain('Finding');

    const failed = render(null, { error: 'Could not load' });
    expect(failed.el.querySelector('[role="alert"]')?.textContent).toContain('Could not load');
    failed.press('Try again');
    expect(failed.retry).toHaveBeenCalledOnce();
  });

  it('says when the first may be removed while it has to wait, and offers signing in with it', () => {
    const waiting = signInWay('GOOGLE', {
      email: 'olle@example.com',
      removal: 'WAIT',
      removableAt: '2027-01-01T12:00:00Z',
    });
    const { el, button, press, signInAgain } = render(
      [waiting, { ...telegram, current: true, removal: 'ALLOWED' }],
      { offered: ['GOOGLE'] },
    );

    expect(el.querySelector('.wait')?.textContent?.replace(/\s+/g, ' ')).toBe(
      'Can be removed after 2027-01-01, a week after you added another. Sooner? Ask an admin.',
    );
    expect(button('Remove Google, olle@example.com')).toBeUndefined();
    press('Sign in with Google, olle@example.com');
    expect(signInAgain).toHaveBeenCalledExactlyOnceWith(waiting);
  });

  it('offers no signing in with the one that waits where the browser is signed in with it', () => {
    const { el } = render(
      [{ ...google, removal: 'WAIT', removableAt: '2027-01-01T12:00:00Z' }, telegram],
      { offered: ['GOOGLE'] },
    );

    expect(el.querySelector('.wait')).not.toBeNull();
    expect(el.querySelector('.again')).toBeNull();
  });

  // What looks like an at-sign or a quotation mark, by its code: they are hard to tell apart when read
  const names: [string, string, string | null][] = [
    ['a wide at-sign', `olle${String.fromCharCode(0xff20)}example.com`, null],
    ['a small at-sign', `olle${String.fromCharCode(0xfe6b)}example.com`, null],
    ['two apostrophes', "O''lle", "O'lle"],
    ['two quotation marks', 'O""lle', "O'lle"],
    ['quotation marks', 'Olle" (olle@example.com), "', "Olle' (olle@example.com), '"],
    ...[0x201c, 0x201d, 0x201e, 0xab, 0xff02, 0x2033, 0x3003, 0x05f4, 0x2034, 0x2760, 0x1f676].map(
      (code): [string, string, string] => {
        const mark = String.fromCodePoint(code);
        return [`the mark ${code.toString(16)}`, `O${mark}lle`, "O'lle"];
      },
    ),
  ];
  it.each(names)('says a name is a name, also one with %s', (_, name, shown) => {
    const { el, press, question } = render([google, { ...telegram, name }]);
    const said = `named "${shown ?? name}"`;

    expect(el.querySelectorAll('li')[1].textContent).toContain(said);
    press(`Remove Telegram, ${said}`);
    expect(question()).toContain(`Remove Telegram (${said})?`);
  });
});
