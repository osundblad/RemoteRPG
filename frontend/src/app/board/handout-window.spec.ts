import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { CampaignImages } from '../core/commands/campaign-images';
import { Handout, Participant } from '../core/models';
import { HandoutEdit, HandoutWindow } from './handout-window';

const players: Participant[] = [
  { id: 'p-cara', displayName: 'Cara', role: 'PLAYER', presence: 'CONNECTED' },
  { id: 'p-dan', displayName: 'Dan', role: 'PLAYER', presence: 'DISCONNECTED' },
];

describe('HandoutWindow', () => {
  function setup(handout: Partial<Handout>, isGm = true) {
    TestBed.configureTestingModule({ providers: [{ provide: CampaignImages, useValue: {} }] });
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
    const edits: HandoutEdit[] = [];
    const said: string[] = [];
    const w = fixture.componentInstance;
    w.changed.subscribe((e) => edits.push(e));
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
    return { fixture, el, edits, said, set, check, type, tick };
  }

  it('sends the whole handout as the GM types, with the title the players see', () => {
    const { el, edits, type } = setup({ gmText: 'Forged by the duke' });

    expect(el.querySelector('label.field span')?.textContent).toBe('Title (players see it)');
    type(el.querySelector('input[type=text]')!, 'Letter from the duke');
    type(el.querySelectorAll('textarea')[0], 'Meet me at **midnight**');

    expect(edits.at(-1)).toEqual({
      title: 'Letter from the duke',
      playerText: 'Meet me at **midnight**',
      gmText: 'Forged by the duke',
      imageId: null,
      revealed: false,
      toAll: true,
      players: [],
    });
    expect(el.querySelector('.preview .md strong')?.textContent).toBe('midnight');
  });

  it('keeps what the GM typed when an older copy of the handout comes back', () => {
    const { el, set, type } = setup({});
    const title = el.querySelector<HTMLInputElement>('input[type=text]')!;
    type(title, 'Letter from the duke');

    set({ title: 'Letter from' });

    expect(title.value).toBe('Letter from the duke');
  });

  it('reveals it, and tells the GM that the players then see the changes as they are typed', () => {
    const { el, edits, check, tick, set } = setup({});
    expect(el.textContent).not.toContain('Players see changes as you type');

    tick(check('Revealed to players'));
    expect(edits.at(-1)?.revealed).toBe(true);

    set({ revealed: true });
    expect(el.textContent).toContain('Players see changes as you type');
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
    expect(edits.at(-1)).toMatchObject({ toAll: false, players: ['p-dan'] });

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
