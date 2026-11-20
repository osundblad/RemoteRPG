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
