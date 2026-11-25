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

  function setup(inputs: { joinCode?: string | null; invited?: boolean; hasPcs?: boolean } = {}) {
    const fixture = TestBed.createComponent(GettingStarted);
    fixture.componentRef.setInput(
      'joinCode',
      inputs.joinCode === undefined ? 'ABCD2345' : inputs.joinCode,
    );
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
  });

  it('lists the three steps to a game, ticking those done', () => {
    expect(setup().steps()).toEqual([
      { title: 'Put a map on the board', done: false },
      { title: 'Invite the players', done: false },
      { title: 'Add their PCs', done: false },
    ]);
    const done = setup({ invited: true, hasPcs: true }).steps();
    expect(done.map((s) => s.done)).toEqual([false, true, true]);
  });

  it('hands on a picture chosen for the map', () => {
    const { fixture, root } = setup();
    const chosen: File[] = [];
    fixture.componentInstance.pictureChosen.subscribe((f) => chosen.push(f));
    const input = root.querySelector(
      'input[aria-label="Upload a map picture"]',
    ) as HTMLInputElement;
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
    const input = root.querySelector('input[aria-label="Universal VTT file"]') as HTMLInputElement;
    const opened = vi.spyOn(input, 'click').mockImplementation(() => undefined);
    const file = new File(['{}'], 'cave.dd2vtt');
    Object.defineProperty(input, 'files', { value: [file] });

    button('Import dd2vtt...').click();
    expect(opened).toHaveBeenCalledOnce();
    input.dispatchEvent(new Event('change'));

    expect(chosen).toEqual([file]);
    expect(pictures).toEqual([]);
    expect(input.accept).toContain('.dd2vtt');
    expect(root.querySelector('li p')?.textContent).toContain('(dd2vtt)');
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
    /** The card with an area 600 by 400 (its corner at 100, 50), where it is 200 by 300, laid out as the CSS does. */
    function draggable() {
      const made = setup();
      const card = made.root.querySelector('.card') as HTMLElement;
      const above = made.root.querySelector('.above') as HTMLElement;
      const wanted = () => ({
        x: parseFloat(card.style.getPropertyValue('--x')),
        y: parseFloat(above.style.flexBasis),
      });
      vi.spyOn(made.root, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 50, 600, 400));
      vi.spyOn(card, 'getBoundingClientRect').mockImplementation(() => {
        const { x, y } = wanted();
        return new DOMRect(
          100 + Math.max(0, Math.min(x, 400)),
          50 + Math.max(0, Math.min(y, 100)),
          200,
          300,
        );
      });
      const pointer = (type: string, clientX: number, clientY: number, more = {}) => {
        made.root
          .querySelector('.titlebar')!
          .dispatchEvent(
            new PointerEvent(type, { bubbles: true, button: 0, clientX, clientY, ...more }),
          );
        made.fixture.detectChanges();
      };
      return { ...made, wanted, pointer };
    }

    it('follows the pointer until it is let go of', () => {
      const { wanted, pointer } = draggable();
      expect(wanted()).toEqual({ x: 0, y: 0 });
      pointer('pointermove', 300, 300); // not pressed
      expect(wanted()).toEqual({ x: 0, y: 0 });

      pointer('pointerdown', 150, 60);
      pointer('pointermove', 180, 100);
      expect(wanted()).toEqual({ x: 30, y: 40 });
      pointer('pointermove', 10, 10, { pointerId: 7 }); // another finger
      expect(wanted()).toEqual({ x: 30, y: 40 });

      pointer('pointerup', 180, 100);
      pointer('pointermove', 300, 300);
      expect(wanted()).toEqual({ x: 30, y: 40 });
    });

    it('is left where it stopped at the edge of the board, so the next drag starts from there', () => {
      const { wanted, pointer } = draggable();
      pointer('pointerdown', 150, 60);
      pointer('pointermove', 2000, 2000);
      pointer('pointerup', 2000, 2000);
      expect(wanted()).toEqual({ x: 400, y: 100 });

      pointer('pointerdown', 550, 160);
      pointer('pointermove', 540, 150);
      expect(wanted()).toEqual({ x: 390, y: 90 });
      pointer('pointercancel', 540, 150);

      pointer('pointerdown', 540, 150);
      pointer('pointermove', -500, -500);
      pointer('pointerup', -500, -500);
      expect(wanted()).toEqual({ x: 0, y: 0 });
    });

    it('is not moved with another button, or by pressing the X', () => {
      const { root, fixture, wanted, pointer } = draggable();
      pointer('pointerdown', 150, 60, { button: 2 });
      pointer('pointermove', 180, 100);
      expect(wanted()).toEqual({ x: 0, y: 0 });

      root
        .querySelector('.close')!
        .dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
      pointer('pointermove', 180, 100);
      fixture.detectChanges();
      expect(wanted()).toEqual({ x: 0, y: 0 });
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
