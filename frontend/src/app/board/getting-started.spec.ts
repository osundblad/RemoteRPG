import { SettingsService } from '../core/settings.service';
import { TestBed } from '@angular/core/testing';
import { HELP_TAB } from '../core/help-tab';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MapState } from '../core/models';
import { ICONS } from '../ui/icons';
import {
  dismissGettingStarted,
  GettingStarted,
  gettingStartedDismissed,
  mapIsEmpty,
} from './getting-started';

describe('mapIsEmpty', () => {
  const empty = {
    mapImageId: null,
    walls: [],
    strokes: [],
    objects: [],
    notes: [],
    tokens: [],
  } as unknown as MapState;

  it('holds for a map with nothing drawn on it, PCs and NPCs or not', () => {
    expect(mapIsEmpty(empty)).toBe(true);
    expect(mapIsEmpty({ ...empty, tokens: [{}] } as unknown as MapState)).toBe(true);
  });

  it.each([
    ['a picture', { mapImageId: 'img' }],
    ['walls', { walls: [{}] }],
    ['drawings', { strokes: [{}] }],
    ['objects', { objects: [{}] }],
    ['notes', { notes: [{}] }],
  ])('does not hold for a map with %s', (_, change) => {
    expect(mapIsEmpty({ ...empty, ...change } as unknown as MapState)).toBe(false);
  });
});

describe('gettingStartedDismissed', () => {
  afterEach(() => localStorage.clear());

  it('is remembered in the browser once put away', () => {
    expect(gettingStartedDismissed()).toBe(false);
    dismissGettingStarted();
    expect(gettingStartedDismissed()).toBe(true);
  });
});

describe('GettingStarted', () => {
  afterEach(() => vi.restoreAllMocks());

  function setup(
    inputs: {
      mapReady?: boolean;
      invited?: boolean;
      hasPcs?: boolean;
      hasNpcs?: boolean;
      waitingForPc?: string[];
    } = {},
  ) {
    const fixture = TestBed.createComponent(GettingStarted);
    fixture.componentRef.setInput('mapReady', inputs.mapReady ?? false);
    fixture.componentRef.setInput('invited', inputs.invited ?? false);
    fixture.componentRef.setInput('hasPcs', inputs.hasPcs ?? false);
    fixture.componentRef.setInput('hasNpcs', inputs.hasNpcs ?? false);
    fixture.componentRef.setInput('waitingForPc', inputs.waitingForPc ?? []);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const button = (label: string) =>
      [...root.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === label,
      ) as HTMLButtonElement;
    const steps = () =>
      [...root.querySelectorAll('li')].map((li) => ({
        title: li.querySelector('strong')?.textContent?.trim(),
        done: li.classList.contains('done'),
      }));
    return { fixture, root, button, steps };
  }

  it('says how to zoom, pan and undo, under the steps', () => {
    const text = setup().root.querySelector('.more')?.textContent?.replace(/\s+/g, ' ');
    expect(text).toContain('Scroll to zoom, drag the background to pan, and Ctrl+Z');
    expect(text).toContain(
      'More tools (walls, notes, handouts, sheets ...) turn on with the + below the icons on either side.',
    );
    expect(text).toContain(
      'Double-click a PC/NPC or object in its list, or select it and press C, to centre the map on it.',
    );
  });

  it('links to the step-by-step guides in the help tab, so the game stays open', () => {
    const link = setup().root.querySelector<HTMLAnchorElement>('.more a')!;
    expect(link.textContent?.trim()).toBe('step-by-step guides');
    expect(link.getAttribute('href')).toBe('#/guide');
    expect(link.target).toBe(HELP_TAB);
  });

  it('names the centre key set on the settings page, and only the double-click when it is unset', () => {
    const { fixture, root } = setup();
    const text = () => root.querySelector('.more')?.textContent?.replace(/\s+/g, ' ');
    const settings = TestBed.inject(SettingsService);
    settings.setShortcut('center', 'x');
    fixture.detectChanges();
    expect(text()).toContain('or select it and press X, to centre the map on it.');
    settings.setShortcut('center', '');
    fixture.detectChanges();
    expect(text()).toContain(
      'Double-click a PC/NPC or object in its list to centre the map on it.',
    );
    settings.setShortcut('center', 'c'); // kept in the browser's storage: back to the default for the tests after
  });

  it('lists the five steps to a game, PCs and NPCs before the invite, ticking those done', () => {
    expect(setup().steps()).toEqual([
      { title: 'Put a map on the board', done: false },
      { title: 'Add the PCs', done: false },
      { title: 'Add the NPCs', done: false },
      { title: 'Invite the players', done: false },
      { title: 'Give each PC to its player', done: false },
    ]);
    const done = (inputs: Parameters<typeof setup>[0]) => {
      TestBed.resetTestingModule();
      return setup(inputs)
        .steps()
        .map((s) => s.done);
    };
    expect(done({ mapReady: true })).toEqual([true, false, false, false, false]);
    expect(done({ hasPcs: true })).toEqual([false, true, false, false, false]);
    expect(done({ hasNpcs: true })).toEqual([false, false, true, false, false]);
    expect(done({ invited: true, waitingForPc: ['Anna'] })).toEqual([
      false,
      false,
      false,
      true,
      false,
    ]);
    expect(done({ invited: true, hasPcs: true })).toEqual([false, true, false, true, true]);
  });

  it('keeps only the title of a done step, its text and buttons gone', () => {
    const { root } = setup({ mapReady: true, hasPcs: true, hasNpcs: true, invited: true });
    for (const li of [...root.querySelectorAll('li.done')]) {
      expect(li.querySelector('p'), li.textContent ?? '').toBeNull();
      expect(li.querySelector('button:not(.step-toggle)')).toBeNull();
      expect(li.querySelector('.step app-icon')).not.toBeNull(); // the tick
    }
    expect(root.querySelectorAll('li.done').length).toBe(5);
  });

  it('sends the GM to Map › Background for the map, saying what is there, until the map is under way', () => {
    const { fixture, root, button } = setup();
    const first = root.querySelector('li')!;
    expect(first.textContent?.replace(/\s+/g, ' ')).toContain(
      'Map pictures go under Background in the Map section: Upload... (a picture, or a DD2VTT or RemoteRPG map file), Library... or Generate....',
    );
    expect(first.querySelectorAll('button').length).toBe(1); // no upload of its own: it shows where
    const asked: string[] = [];
    fixture.componentInstance.mapSection.subscribe(() => asked.push('map'));
    button('Open the Map section').click();
    expect(asked).toEqual(['map']);

    TestBed.resetTestingModule();
    expect(setup({ mapReady: true }).button('Open the Map section')).toBeUndefined();
  });

  it('asks for PCs before anyone has joined', () => {
    const { root } = setup();
    expect(root.querySelectorAll('li')[1].textContent).toContain(
      'One for each player; make them before or after the players join.',
    );
  });

  it('asks for the NPCs, if any, saying they start hidden and showing the eye that reveals them', () => {
    const { fixture, root, button } = setup();
    const third = root.querySelectorAll('li')[2];
    expect(third.textContent?.replace(/\s+/g, ' ')).toContain(
      "The monsters and other characters the players meet, if the game starts with any. New NPCs are hidden from the players (dimmed for you): click the crossed-out eye on the NPC's row to show it, and again to hide it.",
    );
    const drawn = [...third.querySelectorAll('p app-icon path')].map((d) => d.getAttribute('d'));
    expect(drawn).toEqual(ICONS['eye-off'].paths); // the eye drawn in the sentence
    const asked: string[] = [];
    fixture.componentInstance.addNpc.subscribe(() => asked.push('npc'));
    button('+ NPC').click();
    expect(asked).toEqual(['npc']);

    TestBed.resetTestingModule();
    expect(setup({ hasNpcs: true }).button('+ NPC')).toBeUndefined();
  });

  it('sends the GM to People in the top bar for the invite, the button opening and closing the box', () => {
    const { fixture, root, button } = setup();
    const third = root.querySelectorAll('li')[3];
    expect(third.textContent?.replace(/\s+/g, ' ')).toContain(
      'The invite link and the invitation code are under People in the top bar.',
    );
    expect(third.querySelectorAll('button').length).toBe(1); // no copy of its own: it shows where
    const asked: string[] = [];
    fixture.componentInstance.people.subscribe(() => asked.push('people'));
    expect(button('Open People').getAttribute('aria-expanded')).toBe('false');
    button('Open People').click();
    expect(asked).toEqual(['people']);

    fixture.componentRef.setInput('peopleOpen', true);
    fixture.detectChanges();
    expect(button('Open People').getAttribute('aria-expanded')).toBe('true');
  });

  it('asks the GM to give each PC its player once players have joined, naming those still without one', () => {
    const before = setup().root.querySelectorAll('li')[4];
    expect(before.textContent).toContain('When players have joined, give each one a PC.');
    expect(before.querySelector('button')).toBeNull();

    TestBed.resetTestingModule();
    const { fixture, root, button } = setup({ invited: true, waitingForPc: ['Anna', 'Bo'] });
    const fourth = root.querySelectorAll('li')[4];
    expect(fourth.textContent?.replace(/\s+/g, ' ')).toContain(
      'Select a PC, then pick its player under Controlled by.',
    );
    expect(fourth.querySelector('.waiting')?.textContent).toBe('Still without a PC: Anna, Bo.');
    const asked: string[] = [];
    fixture.componentInstance.pcsSection.subscribe(() => asked.push('pcs'));
    button('Open PCs/NPCs').click();
    expect(asked).toEqual(['pcs']);
  });

  describe('a done step', () => {
    const toggle = (root: HTMLElement, n: number) =>
      root.querySelector<HTMLButtonElement>(`li[data-step="${n}"] .step-toggle`);
    const text = (root: HTMLElement, n: number) =>
      root.querySelector(`li[data-step="${n}"]`)?.textContent?.replace(/\s+/g, ' ').trim();

    it('folds out its text and button again from its title, still ticked, and folds them away again', () => {
      const { fixture, root, button } = setup({ hasNpcs: true });
      expect(toggle(root, 2)).toBeNull(); // a step still to do has a plain title, its text always shown
      const title = toggle(root, 3)!;
      expect(title.getAttribute('aria-expanded')).toBe('false');
      expect(title.getAttribute('aria-controls')).toBe('getting-started-step-3');
      expect(title.textContent?.replace(/\s+/g, ' ').trim()).toBe('Add the NPCs, done');
      expect(button('+ NPC')).toBeUndefined();

      title.click();
      fixture.detectChanges();
      expect(title.getAttribute('aria-expanded')).toBe('true');
      expect(root.querySelector('#getting-started-step-3')?.textContent).toContain(
        'New NPCs are hidden from the players',
      );
      expect(root.querySelector('li[data-step="3"]')!.classList).toContain('done');
      const asked: string[] = [];
      fixture.componentInstance.addNpc.subscribe(() => asked.push('npc'));
      button('+ NPC').click();
      expect(asked).toEqual(['npc']);

      title.click();
      fixture.detectChanges();
      expect(title.getAttribute('aria-expanded')).toBe('false');
      expect(button('+ NPC')).toBeUndefined();
    });

    it('unfolds each step on its own, the map button no longer the one to press first', () => {
      const { fixture, root, button } = setup({ mapReady: true, hasPcs: true });
      toggle(root, 1)!.click();
      toggle(root, 2)!.click();
      fixture.detectChanges();
      expect(button('Open the Map section').classList).not.toContain('primary');
      expect(button('+ PC')).toBeDefined();
      expect(toggle(root, 1)!.getAttribute('aria-expanded')).toBe('true');
    });

    it('says, unfolded, that every player has a PC and where to change who controls one', () => {
      const { fixture, root, button } = setup({ invited: true, hasPcs: true });
      expect(text(root, 5)).toBe('Give each PC to its player, done');
      toggle(root, 5)!.click();
      fixture.detectChanges();
      expect(text(root, 5)).toContain(
        'Every player who has joined has a PC. To change who controls one, select the PC and pick its player under Controlled by.',
      );
      expect(root.querySelector('.waiting')).toBeNull();
      expect(button('Open PCs/NPCs')).toBeDefined();
    });

    it('stays unfolded while it stays done, and is folded again once done again after it was not', () => {
      const { fixture, root } = setup({ hasNpcs: true });
      toggle(root, 3)!.click();
      fixture.detectChanges();
      fixture.componentRef.setInput('hasPcs', true); // something else changing
      fixture.detectChanges();
      expect(toggle(root, 3)!.getAttribute('aria-expanded')).toBe('true');

      fixture.componentRef.setInput('hasNpcs', false); // the last NPC deleted
      fixture.detectChanges();
      expect(toggle(root, 3)).toBeNull();
      expect(text(root, 3)).toContain('New NPCs are hidden from the players');
      fixture.componentRef.setInput('hasNpcs', true);
      fixture.detectChanges();
      expect(toggle(root, 3)!.getAttribute('aria-expanded')).toBe('false');
      expect(text(root, 3)).toBe('Add the NPCs, done');
    });

    it('takes the focus to its title when it is done while its own button has it', async () => {
      const { fixture, root, button } = setup();
      document.body.appendChild(root);
      button('Open People').focus();
      expect(document.activeElement).toBe(button('Open People'));

      fixture.componentRef.setInput('invited', true); // a player joins: the step and its button go
      fixture.detectChanges();
      await fixture.whenStable();

      expect(document.activeElement).toBe(toggle(root, 4));
      root.remove();
    });
  });

  it('asks for the new PC form and to be put away', () => {
    const { fixture, button } = setup();
    const asked: string[] = [];
    fixture.componentInstance.addPc.subscribe(() => asked.push('pc'));
    fixture.componentInstance.dismissed.subscribe(() => asked.push('dismissed'));

    button('+ PC').click();
    button("Got it, don't show this again").click();

    expect(asked).toEqual(['pc', 'dismissed']);
  });

  it('starts lower in its corner when asked to clear the notices at the top of the board, not once dragged', () => {
    const { fixture } = setup();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.style.top).toBe('');
    fixture.componentRef.setInput('clearTop', 114);
    fixture.detectChanges();
    expect(host.style.top).toBe('114px');

    (fixture.componentInstance as unknown as { moved: { set(v: boolean): void } }).moved.set(true);
    fixture.detectChanges();
    expect(host.style.top).not.toBe('114px'); // dragged: where it was dragged, over the whole window
  });

  it('closes with its X, which is not the same as putting it away for good', () => {
    const { fixture, root } = setup();
    const asked: string[] = [];
    fixture.componentInstance.closed.subscribe(() => asked.push('closed'));
    fixture.componentInstance.dismissed.subscribe(() => asked.push('dismissed'));

    (root.querySelector('button[aria-label="Close getting started"]') as HTMLButtonElement).click();

    expect(asked).toEqual(['closed']);
  });

  describe('dragged by its title bar', () => {
    /**
     * The card, 200 by 300, laid out as the CSS does: at first in the corner of the board at 350, 60, then within 8
     * pixels of the edges of a window 1000 by 700.
     */
    function draggable() {
      const made = setup();
      const card = made.root.querySelector('.card') as HTMLElement;
      const above = made.root.querySelector('.above') as HTMLElement;
      const moved = () => made.root.classList.contains('moved');
      const wanted = () => ({
        x: parseFloat(card.style.getPropertyValue('--x')),
        y: parseFloat(above.style.flexBasis),
      });
      vi.spyOn(card, 'getBoundingClientRect').mockImplementation(() => {
        const { x, y } = wanted();
        const left = moved() ? 8 + Math.max(0, Math.min(x, 1000 - 16 - 200)) : 350;
        const top = moved() ? 8 + Math.max(0, Math.min(y, 700 - 16 - 300)) : 60;
        return new DOMRect(left, top, 200, 300);
      });
      const at = () => {
        const { left, top } = card.getBoundingClientRect();
        return { left, top };
      };
      const pointer = (type: string, clientX: number, clientY: number, more = {}) => {
        made.root
          .querySelector('.titlebar')!
          .dispatchEvent(
            new PointerEvent(type, { bubbles: true, button: 0, clientX, clientY, ...more }),
          );
        made.fixture.detectChanges();
      };
      return { ...made, at, moved, wanted, pointer };
    }

    it('follows the pointer out of its corner of the board until it is let go of', () => {
      const { root, at, moved, pointer } = draggable();
      pointer('pointermove', 300, 300); // not pressed
      expect(moved()).toBe(false);
      expect(root.style.inset).toBe('');

      pointer('pointerdown', 400, 70);
      pointer('pointermove', 430, 110);
      expect(at()).toEqual({ left: 380, top: 100 });
      expect(moved()).toBe(true);
      expect(root.style.inset).toBe('8px');
      pointer('pointermove', 10, 10, { pointerId: 7 }); // another finger
      expect(at()).toEqual({ left: 380, top: 100 });

      pointer('pointerup', 430, 110);
      pointer('pointermove', 600, 600);
      expect(at()).toEqual({ left: 380, top: 100 });
    });

    it("goes back to its corner when it sends the GM to the Map section, out of the panel's way", () => {
      const { root, at, moved, pointer, fixture } = draggable();
      pointer('pointerdown', 400, 70);
      pointer('pointermove', 60, 70);
      pointer('pointerup', 60, 70);
      expect(moved()).toBe(true);

      [...root.querySelectorAll('button')]
        .find((b) => b.textContent?.trim() === 'Open the Map section')!
        .click();
      fixture.detectChanges();

      expect(moved()).toBe(false);
      expect(root.style.inset).toBe('');
      expect(at()).toEqual({ left: 350, top: 60 });
    });

    it('goes over the side panels, to the edges of the window', () => {
      const { at, wanted, pointer } = draggable();
      pointer('pointerdown', 400, 70);
      pointer('pointermove', 60, 70); // over the panel to the left of the board
      expect(at()).toEqual({ left: 10, top: 60 });
      pointer('pointermove', 2000, 2000);
      pointer('pointerup', 2000, 2000);
      expect(at()).toEqual({ left: 792, top: 392 });
      expect(wanted()).toEqual({ x: 784, y: 384 }); // so the next drag starts from there

      pointer('pointerdown', 800, 400);
      pointer('pointermove', 790, 390);
      expect(at()).toEqual({ left: 782, top: 382 });
      pointer('pointercancel', 790, 390);

      pointer('pointerdown', 790, 390);
      pointer('pointermove', -500, -500);
      pointer('pointerup', -500, -500);
      expect(at()).toEqual({ left: 8, top: 8 });
    });

    it('stays in its corner of the board when pressed only, with another button, or on the X', () => {
      const { root, fixture, moved, pointer } = draggable();
      pointer('pointerdown', 400, 70);
      pointer('pointerup', 400, 70);
      expect(moved()).toBe(false);

      pointer('pointerdown', 400, 70, { button: 2 });
      pointer('pointermove', 430, 110);
      expect(moved()).toBe(false);

      root
        .querySelector('.close')!
        .dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
      pointer('pointermove', 430, 110);
      fixture.detectChanges();
      expect(moved()).toBe(false);
    });
  });
});
