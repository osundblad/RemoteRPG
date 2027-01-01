import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { CampaignImages } from '../core/commands/campaign-images';
import { DiscordChannel } from '../core/discord-channel.service';
import { DiscordSettings, Handout, Participant } from '../core/models';
import { HandoutEdit, HandoutWindow } from './handout-window';

const players: Participant[] = [
  { id: 'p-cara', displayName: 'Cara', role: 'PLAYER', presence: 'CONNECTED' },
  { id: 'p-dan', displayName: 'Dan', role: 'PLAYER', presence: 'DISCONNECTED' },
];

describe('HandoutWindow', () => {
  function setup(handout: Partial<Handout>, isGm = true, discord: DiscordSettings | null = null) {
    TestBed.configureTestingModule({
      providers: [
        { provide: CampaignImages, useValue: {} },
        { provide: DiscordChannel, useValue: { settings: signal(discord) } },
      ],
    });
    const fixture = TestBed.createComponent(HandoutWindow);
    const set = (changed: Partial<Handout>) => {
      fixture.componentRef.setInput('handout', {
        id: 'h1',
        title: 'Letter',
        playerText: '',
        gmText: '',
        imageId: null,
        revealed: false,
        toAll: true,
        players: [],
        shownAt: null,
        ...changed,
      });
      fixture.detectChanges();
    };
    fixture.componentRef.setInput('isGm', isGm);
    fixture.componentRef.setInput('players', players);
    fixture.componentRef.setInput('imageUrl', (id: string) => `/img/${id}`);
    set(handout);
    const edits: Partial<HandoutEdit>[] = [];
    const typed: object[] = [];
    const said: string[] = [];
    const w = fixture.componentInstance;
    w.changed.subscribe((e) => edits.push(e));
    w.typed.subscribe((texts) => typed.push(texts));
    w.openForPlayers.subscribe(() => said.push('open for players'));
    w.deleteRequested.subscribe(() => said.push('delete'));
    const el = fixture.nativeElement as HTMLElement;
    const check = (label: string) =>
      [...el.querySelectorAll<HTMLLabelElement>('label.check')]
        .find((l) => l.textContent?.trim() === label)!
        .querySelector('input')!;
    const type = (field: HTMLInputElement | HTMLTextAreaElement, text: string) => {
      field.value = text;
      field.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    const tick = (box: HTMLInputElement) => {
      box.checked = !box.checked;
      box.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    };
    return { fixture, el, edits, typed, said, set, check, type, tick };
  }

  it('shows it to more players as the window has it, and not while a text is not saved', () => {
    const { fixture, edits, set, check, type, tick, el } = setup({ playerText: 'Dear Sir' });
    const audience = ['Revealed to players', 'All players (also those who join later)'];
    type(el.querySelector('textarea')!, 'The duke lies');
    tick(check(audience[0]));
    const shown = { title: 'Letter', playerText: 'The duke lies', gmText: '' };
    expect(edits).toEqual([{ revealed: true, ...shown }]);

    set({ toAll: false, players: ['p-cara'] });
    fixture.componentRef.setInput('unsaved', { playerText: 'The duke lies' });
    fixture.detectChanges();
    expect(audience.map((label) => check(label).disabled)).toEqual([true, true]);
    expect([check('Cara').disabled, check('Dan').disabled]).toEqual([false, true]);
    tick(check('Cara'));
    expect(edits.at(-1)).toEqual({ players: [] });

    set({ revealed: true });
    expect(check(audience[0]).disabled).toBe(false); // to hide it
  });

  describe('a recap', () => {
    const connected = {
      available: true,
      connected: true,
      stoppedAt: null,
      options: { handouts: true },
    } as unknown as DiscordSettings;
    const tickLabel = 'Post in Discord when revealed';
    const has = (el: HTMLElement) =>
      [...el.querySelectorAll('label.check')].some((l) => l.textContent?.trim() === tickLabel);

    it('can be posted in Discord when first revealed, unless the GM unticks it', () => {
      const { check, tick, edits } = setup(
        { recapOf: '2026-12-20T18:00:00Z', discordPost: true },
        true,
        connected,
      );

      expect(check(tickLabel).checked).toBe(true);
      tick(check(tickLabel));

      expect(edits.at(-1)).toEqual({ discordPost: false });
    });

    it('cannot be posted again once the players have seen it', () => {
      const { check } = setup(
        { recapOf: '2026-12-20T18:00:00Z', shownAt: '2026-12-21T10:00:00Z', discordPost: true },
        true,
        connected,
      );

      expect(check(tickLabel).disabled).toBe(true);
      expect(check(tickLabel).closest('label')?.title).toContain('posted only the first time');
    });

    it('has no tick without a Discord channel that takes messages, nor any other handout', () => {
      expect(has(setup({ recapOf: '2026-12-20T18:00:00Z' }).el)).toBe(false);
      TestBed.resetTestingModule();
      const stopped = { ...connected, stoppedAt: '2026-12-01T10:00:00Z' } as DiscordSettings;
      expect(has(setup({ recapOf: '2026-12-20T18:00:00Z' }, true, stopped).el)).toBe(false);
      TestBed.resetTestingModule();
      const letter = setup({}, true, connected);
      expect(has(letter.el)).toBe(false);
      letter.tick(letter.check('Revealed to players'));
      expect(letter.edits.at(-1)).not.toHaveProperty('discordPost');
    });
  });

  it('tells each text the GM types on its own, with the title the players see', () => {
    const { el, edits, typed, type } = setup({});

    expect(el.querySelector('label.field span')?.textContent).toBe('Title (players see it)');
    type(el.querySelector('input[type=text]')!, 'Letter from the duke');
    type(el.querySelectorAll('textarea')[0], 'Meet me at **midnight**');

    type(el.querySelectorAll('textarea')[1], 'Forged by the duke');

    expect(typed).toEqual([
      { title: 'Letter from the duke' },
      { playerText: 'Meet me at **midnight**' },
      { gmText: 'Forged by the duke' },
    ]);
    expect(edits).toEqual([]);
    expect(el.querySelector('.preview .md strong')?.textContent).toBe('midnight');
  });

  it('keeps what the GM typed when an older copy of the handout comes back', () => {
    const { fixture, el, set, type } = setup({});
    const title = el.querySelector<HTMLInputElement>('input[type=text]')!;
    type(title, 'Letter from the duke');
    fixture.componentRef.setInput('held', { title: 'Letter from the duke' });

    set({ title: 'Letter from' });

    expect(title.value).toBe('Letter from the duke');
  });

  it('hints at the title it was made with, which it keeps when none is typed', () => {
    const { fixture, el, edits, typed, type, set, check, tick } = setup({ title: 'Handout 2' });
    const title = el.querySelector<HTMLInputElement>('input[type=text]')!;
    expect([title.value, title.placeholder]).toEqual(['', 'Handout 2']);
    type(title, 'L');
    type(title, '');
    expect(typed.at(-1)).toEqual({ title: 'Handout 2' });
    fixture.componentRef.setInput('held', { title: 'Handout 2' });
    set({ title: 'Handout 2', gmText: 'x' });
    expect(title.value).toBe('');
    tick(check('Revealed to players'));
    expect(edits.at(-1)).toMatchObject({ title: 'Handout 2', revealed: true });
    fixture.componentRef.setInput('held', null);
    set({ title: 'Letter' });
    expect([title.value, title.placeholder]).toEqual(['Letter', 'Handout']);
  });

  it('hints at the title that Save saves', () => {
    const { fixture, el } = setup({ title: 'Letter' });
    fixture.componentRef.setInput('unsaved', { title: 'Handout 3' });
    fixture.detectChanges();
    const title = el.querySelector<HTMLInputElement>('input[type=text]')!;
    expect([title.value, title.placeholder]).toEqual(['', 'Handout 3']);
  });

  it('reveals it, and tells the GM that the players see the changes when a field is left', () => {
    const { el, edits, check, tick, set } = setup({});
    expect(el.textContent).not.toContain('Players see changes when you leave the field');

    tick(check('Revealed to players'));
    expect(edits.at(-1)?.revealed).toBe(true);

    set({ revealed: true });
    expect(el.textContent).toContain('Players see changes when you leave the field');
  });

  it('is for every player until the GM chooses some, then for those ticked', () => {
    const { el, edits, check, tick, set } = setup({});
    expect(el.textContent).not.toContain('Cara');

    tick(check('All players (also those who join later)'));
    expect(edits.at(-1)?.toAll).toBe(false);

    set({ toAll: false, players: [] });
    const open = [...el.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Open for players'),
    )!;
    expect(open.disabled).toBe(true);
    tick(check('Dan'));
    expect(edits.at(-1)).toMatchObject({ players: ['p-dan'], title: 'Letter' });

    set({ toAll: false, players: ['p-dan'] });
    expect(open.disabled).toBe(false);
    tick(check('Cara'));
    expect(edits.at(-1)?.players).toEqual(['p-dan', 'p-cara']);
  });

  it('opens it for the players and deletes it from its buttons', () => {
    const { el, said } = setup({});
    const open = [...el.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Open for players'),
    )!;
    expect(open.title).toBe("Opens it on the players' screens now; reveals it first if hidden");

    open.click();
    el.querySelector<HTMLButtonElement>('button[aria-label="Delete handout"]')!.click();

    expect(said).toEqual(['open for players', 'delete']);
  });

  it('shows the GM the picture in the player preview, also with no text yet', () => {
    const { el, set } = setup({});
    expect(el.querySelector('.preview')).toBeNull();

    set({ imageId: 'img1' });

    expect(el.querySelector('.preview .preview-picture')?.getAttribute('src')).toBe('/img/img1');
    expect(el.querySelector('.preview .md')).toBeNull();
  });

  it('shows a player the picture and the text, without the GM’s fields', () => {
    const { el } = setup(
      { imageId: 'img1', playerText: 'Meet me at *midnight*', gmText: null },
      false,
    );

    expect(el.querySelector('input, textarea')).toBeNull();
    expect(el.querySelector<HTMLImageElement>('.picture img')?.getAttribute('src')).toBe(
      '/img/img1',
    );
    expect(el.querySelector('.md em')?.textContent).toBe('midnight');
    expect(el.querySelector('app-floating-window .name')?.textContent?.trim()).toBe('Letter');
  });

  it('shows the picture whole on a click, until it is clicked or Esc is pressed', () => {
    const { el, fixture } = setup({ imageId: 'img1' }, false);
    const zoom = () => el.querySelector<HTMLElement>('.zoom');

    el.querySelector<HTMLButtonElement>('.picture')!.click();
    fixture.detectChanges();
    expect(zoom()?.querySelector('img')?.getAttribute('src')).toBe('/img/img1');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(zoom()).toBeNull();

    el.querySelector<HTMLButtonElement>('.picture')!.click();
    fixture.detectChanges();
    zoom()!.click();
    fixture.detectChanges();
    expect(zoom()).toBeNull();
  });

  it('flashes each time it is opened again, a new animation each time, and stops after a moment', () => {
    vi.useFakeTimers();
    try {
      const { el, fixture } = setup({}, false);
      const flashes = () =>
        [...el.querySelector('app-floating-window')!.classList].filter((c) =>
          c.startsWith('flash'),
        );
      const openedAgain = (times: number) => {
        fixture.componentRef.setInput('flash', times);
        fixture.detectChanges();
      };
      expect(flashes()).toEqual([]);

      openedAgain(1);
      expect(flashes()).toEqual(['flash-a']);
      openedAgain(2);
      expect(flashes()).toEqual(['flash-b']);

      vi.advanceTimersByTime(900);
      fixture.detectChanges();
      expect(flashes()).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
});
