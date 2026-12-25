import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SignInProvider, SignInWay } from '../../core/models';
import { signInWay } from '../../../testing/sign-in-ways';
import { KNOWN_SIGN_INS_KEY, NewSignIns } from './new-sign-ins';

const DAY = 24 * 60 * 60 * 1000;
/** At noon, so that it is the same day in every time zone near. */
const daysAgo = (days: number) =>
  `${new Date(Date.now() - days * DAY).toISOString().slice(0, 10)}T12:00:00Z`;

const google = signInWay('GOOGLE', { email: 'olle@example.com', current: true });
const discord = signInWay('DISCORD', { name: 'Mallory', addedAt: daysAgo(1) });

function render(ways: SignInWay[], offered: SignInProvider[] = ['GOOGLE', 'DISCORD', 'TELEGRAM']) {
  const fixture = TestBed.createComponent(NewSignIns);
  const told = { show: vi.fn(), signIn: vi.fn(), answered: vi.fn() };
  fixture.componentRef.setInput('ways', ways);
  fixture.componentRef.setInput('offered', offered);
  fixture.componentInstance.show.subscribe(told.show);
  fixture.componentInstance.signIn.subscribe(told.signIn);
  fixture.componentInstance.answered.subscribe(told.answered);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  return {
    el,
    told,
    text: () => el.querySelector('[role="status"]')!.textContent!.replace(/\s+/g, ' ').trim(),
    buttons: () => [...el.querySelectorAll('button')].map((b) => b.textContent!.trim()),
    press: (label: string) => {
      [...el.querySelectorAll('button')].find((b) => b.textContent!.trim() === label)!.click();
      fixture.detectChanges();
    },
  };
}

describe('NewSignIns', () => {
  afterEach(() => localStorage.clear());

  it('tells of one added lately, with its name said to be one, and leads to the list', () => {
    const { text, buttons, press, told } = render([google, discord]);

    expect(text()).toBe(
      `Discord (named "Mallory") has been able to sign in to your account since ${discord.addedAt.slice(0, 10)}. ` +
        'Not you? Remove it.',
    );
    expect(buttons()).toEqual(['Ways to sign in...', 'It was me']);
    press('Ways to sign in...');
    expect(told.show).toHaveBeenCalledOnce();
  });

  it.each([
    ['the only one', [{ ...google, addedAt: daysAgo(1) }]],
    ['one added long ago', [google, { ...discord, addedAt: daysAgo(31) }]],
    ['none known', []],
  ])('tells nothing of %s, and keeps the place where it would be read out', (_, ways) => {
    const { el, text, buttons } = render(ways);

    expect(text()).toBe('');
    expect(buttons()).toEqual([]);
    expect(el.classList).toContain('none');
    expect(el.classList).not.toContain('card');
  });

  it('offers signing in with the first where the browser is signed in with the new one', () => {
    const first = { ...google, current: false, removal: 'WAIT' as const };
    const { buttons, press, told } = render([first, { ...discord, current: true }]);

    expect(buttons()[0]).toBe('Sign in with Google to remove it');
    press('Sign in with Google to remove it');
    expect(told.signIn).toHaveBeenCalledExactlyOnceWith(first);
  });

  it('leads to the list when the first is not offered any more', () => {
    const { buttons } = render(
      [
        { ...google, current: false },
        { ...discord, current: true },
      ],
      ['DISCORD'],
    );

    expect(buttons()[0]).toBe('Ways to sign in...');
  });

  it('is quiet in this browser about those said to be the own ones, and tells of the next', () => {
    const { text, press, told, el } = render([google, discord]);
    expect(el.querySelector('.mine')!.getAttribute('aria-label')).toBe(
      `It was me: Discord (named "Mallory"), added ${discord.addedAt.slice(0, 10)}`,
    );

    press('It was me');

    expect(text()).toBe('');
    expect(told.answered).toHaveBeenCalledOnce();
    const telegram = signInWay('TELEGRAM', { addedAt: daysAgo(0) });
    const next = render([google, discord, telegram]);
    expect(next.text()).toContain('Telegram');
    expect(next.text()).not.toContain('Discord');
  });

  it('tells of several at once', () => {
    const { text, buttons } = render([
      google,
      discord,
      signInWay('TELEGRAM', { addedAt: daysAgo(2) }),
    ]);

    expect(text()).toContain('Not you? Remove them.');
    expect(buttons()).toEqual(['Ways to sign in...', 'They were me']);
  });

  it('tells of all when what the browser kept is no list', () => {
    localStorage.setItem(KNOWN_SIGN_INS_KEY, '{"a":1}');

    expect(render([google, discord]).text()).toContain('Discord');
  });
});
