import { SettingsService } from '../core/settings.service';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MapState } from '../core/models';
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
      joinCode?: string | null;
      mapReady?: boolean;
      invited?: boolean;
      hasPcs?: boolean;
    } = {},
  ) {
    const fixture = TestBed.createComponent(GettingStarted);
    fixture.componentRef.setInput(
      'joinCode',
      inputs.joinCode === undefined ? 'ABCD2345' : inputs.joinCode,
    );
    fixture.componentRef.setInput('mapReady', inputs.mapReady ?? false);
    fixture.componentRef.setInput('invited', inputs.invited ?? false);
    fixture.componentRef.setInput('hasPcs', inputs.hasPcs ?? false);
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

  it('links to the step-by-step guides, in a new tab so the game stays open', () => {
    const link = setup().root.querySelector<HTMLAnchorElement>('.more a')!;
    expect(link.textContent?.trim()).toBe('step-by-step guides');
    expect(link.getAttribute('href')).toBe('#/guide');
    expect(link.target).toBe('_blank');
    expect(link.rel).toBe('noopener');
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

  it('lists the three steps to a game, ticking those done', () => {
    expect(setup().steps()).toEqual([
      { title: 'Put a map on the board', done: false },
      { title: 'Invite the players', done: false },
      { title: 'Add their PCs', done: false },
    ]);
    const done = setup({ invited: true, hasPcs: true }).steps();
    expect(done.map((s) => s.done)).toEqual([false, true, true]);
    TestBed.resetTestingModule();
    expect(
      setup({ mapReady: true })
        .steps()
        .map((s) => s.done),
    ).toEqual([true, false, false]);
  });

  it('offers the map buttons until the map is under way, then says how to add another', () => {
    const { root, button } = setup({ mapReady: true });
    const first = root.querySelector('li')!;
    expect(first.textContent).toContain(
      'This map is under way; add another with + beside the map tabs.',
    );
    expect(button('Upload a picture...')).toBeUndefined();
    expect(first.querySelector('app-icon')).not.toBeNull(); // the tick
  });

  it('hands on a picture chosen for the map', () => {
    const { fixture, root } = setup();
    const chosen: File[] = [];
    fixture.componentInstance.pictureChosen.subscribe((f) => chosen.push(f));
    const input = root.querySelector('input[name="mapPicture"]') as HTMLInputElement;
    const file = new File(['x'], 'cave.png', { type: 'image/png' });
    Object.defineProperty(input, 'files', { value: [file] });

    input.dispatchEvent(new Event('change'));

    expect(chosen).toEqual([file]);
  });

  it('asks for the Map panel, the new PC form and to be put away', () => {
    const { fixture, button } = setup();
    const asked: string[] = [];
    fixture.componentInstance.mapPanel.subscribe(() => asked.push('map'));
    fixture.componentInstance.addPc.subscribe(() => asked.push('pc'));
    fixture.componentInstance.dismissed.subscribe(() => asked.push('dismissed'));

    button('Library or generate...').click();
    button('+ PC').click();
    button("Got it, don't show this again").click();

    expect(asked).toEqual(['map', 'pc', 'dismissed']);
  });

  it('hands on a Universal VTT file chosen to import, and mentions the format', () => {
    const { fixture, root, button } = setup();
    const chosen: File[] = [];
    const pictures: File[] = [];
    fixture.componentInstance.vttChosen.subscribe((f) => chosen.push(f));
    fixture.componentInstance.pictureChosen.subscribe((f) => pictures.push(f));
    const input = root.querySelector('input[name="vttFile"]') as HTMLInputElement;
    const opened = vi.spyOn(input, 'click').mockImplementation(() => undefined);
    const file = new File(['{}'], 'cave.dd2vtt');
    Object.defineProperty(input, 'files', { value: [file] });

    button('Import DD2VTT as a new map...').click();
    expect(opened).toHaveBeenCalledOnce();
    input.dispatchEvent(new Event('change'));

    expect(chosen).toEqual([file]);
    expect(pictures).toEqual([]);
    expect(input.accept).toContain('.dd2vtt');
    // The button names the format, and its title the files it takes; the step's words send new maps to the +.
    expect(button('Import DD2VTT as a new map...').title).toContain('.dd2vtt');
    expect(root.querySelector('li p')?.textContent).toContain('Add a new map with +');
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

  it('copies the invite link and says so', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const { fixture, button } = setup({ joinCode: 'ABCD2345' });

    button('Copy invite link').click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(writeText).toHaveBeenCalledWith(`${location.origin}/#/join/ABCD2345`);
    expect(button('Copied')).toBeDefined();
    vi.unstubAllGlobals();
  });

  it('offers no invite link without a join code', () => {
    expect(setup({ joinCode: null }).button('Copy invite link')).toBeUndefined();
  });
});
