import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { DEFAULT_TESTS, TestRules } from '../core/models';
import { TEST_PRESETS } from '../core/test-presets';
import {
  DifficultyRing,
  DifficultyRings,
  MODS_HOVER_MS,
  PLAIN_ROLL,
  readsMod,
  RING_MODS,
  RingChoice,
  ringPoint,
  signedMod,
} from './difficulty-ring';

const expert = TEST_PRESETS.find((p) => p.id === 'dod1985')!.rules;

describe('DifficultyRing', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function create(difficulties: string[], takesMod: boolean) {
    const fixture = TestBed.createComponent(DifficultyRing);
    fixture.componentRef.setInput('difficulties', difficulties);
    fixture.componentRef.setInput('takesMod', takesMod);
    fixture.componentRef.setInput('label', 'Lyssna');
    fixture.componentRef.setInput('x', 400);
    fixture.componentRef.setInput('y', 300);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const chosen: RingChoice[] = [];
    let closed = 0;
    fixture.componentInstance.chosen.subscribe((c) => chosen.push(c));
    fixture.componentInstance.closed.subscribe(() => closed++);
    const slices = () => [...root.querySelectorAll<SVGPathElement>('path.slice')];
    const slice = (name: string) =>
      slices().find((s) => s.getAttribute('aria-label') === `Roll Lyssna, ${name}`)!;
    const mods = () => [...root.querySelectorAll<HTMLButtonElement>('.mod')];
    const rest = (name: string, ms: number) => {
      slice(name).dispatchEvent(new PointerEvent('pointerenter'));
      vi.advanceTimersByTime(ms);
      fixture.detectChanges();
    };
    const key = (key: string, repeat = false) => {
      (document.activeElement ?? root).dispatchEvent(
        new KeyboardEvent('keydown', { key, repeat, bubbles: true }),
      );
      fixture.detectChanges();
    };
    return { fixture, root, chosen, closed: () => closed, slices, slice, mods, rest, key };
  }

  it('has a slice per difficulty, named in it, around the pointer and inside the window', () => {
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1000);
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(600);
    const { fixture, root, slices } = create(['Normal', 'Lätt', 'Svår', 'Kritisk'], true);

    expect(slices()).toHaveLength(4);
    expect([...root.querySelectorAll('.name')].map((n) => n.textContent)).toEqual([
      'Normal',
      'Lätt',
      'Svår',
      'Kritisk',
    ]);
    expect(root.querySelector('[role=menu]')?.getAttribute('aria-label')).toBe(
      'How hard to roll Lyssna',
    );
    const menu = root.querySelector('[role=menu]') as HTMLElement;
    const half = parseFloat(menu.style.width) / 2;
    expect([menu.style.left, menu.style.top]).toEqual([`${400 - half}px`, `${300 - half}px`]);
    // By the right edge of the window, as the side panels are.
    fixture.componentRef.setInput('x', 995);
    fixture.detectChanges();
    expect(menu.style.left).toBe(`${1000 - 2 * half}px`);
  });

  it('rolls as hard as the difficulty clicked: the first is the default, sent as none', () => {
    const { slice, chosen } = create(['Normal', 'Svår'], false);

    slice('Svår').dispatchEvent(new MouseEvent('click'));
    slice('Normal').dispatchEvent(new MouseEvent('click'));

    expect(chosen).toEqual([
      { difficulty: 'Svår', mod: 0 },
      { difficulty: null, mod: 0 },
    ]);
  });

  it('shows the modifiers outside a difficulty rested on, which roll it with that modifier', () => {
    const { fixture, rest, mods, chosen } = create(['Normal', 'Svår'], true);

    rest('Svår', MODS_HOVER_MS - 1);
    expect(mods()).toHaveLength(0);
    vi.advanceTimersByTime(1);
    fixture.detectChanges();
    expect(mods().map((m) => m.textContent?.trim())).toEqual(RING_MODS.map(signedMod));
    expect(mods()[0].getAttribute('aria-label')).toBe('Roll Lyssna, Svår −5');
    mods()[7].click();

    expect(chosen).toEqual([{ difficulty: 'Svår', mod: 3 }]);
  });

  it('offers no modifiers when the tests read none', () => {
    const { rest, mods } = create(['Normal', 'Svår'], false);

    rest('Svår', MODS_HOVER_MS);

    expect(mods()).toHaveLength(0);
  });

  it('is one slice that rolls, with its modifiers, for tests without difficulties', () => {
    const { slices, rest, mods, chosen } = create([], true);

    expect(slices()).toHaveLength(1);
    rest(PLAIN_ROLL, MODS_HOVER_MS);
    mods()[0].click();

    expect(chosen).toEqual([{ difficulty: null, mod: -5 }]);
  });

  it('goes round with the arrows, rolls with Enter and closes with Escape', async () => {
    const { fixture, key, chosen, closed } = create(['Normal', 'Lätt', 'Svår'], false);
    await fixture.whenStable();

    key('ArrowRight');
    key('ArrowRight');
    key('Enter');
    key('ArrowLeft');
    key('ArrowLeft');
    key('ArrowLeft');
    key('Enter');
    key('Escape');

    expect(chosen).toEqual([
      { difficulty: 'Svår', mod: 0 },
      { difficulty: 'Svår', mod: 0 },
    ]);
    expect(closed()).toBe(1);
  });

  it('rolls nothing for the key still held from opening it, on a slice or a modifier', async () => {
    const { fixture, key, chosen, mods, rest } = create(['Normal', 'Svår'], true);
    await fixture.whenStable();

    key('Enter', true);
    key(' ', true);
    rest('Svår', MODS_HOVER_MS);
    const held = new KeyboardEvent('keydown', {
      key: 'Enter',
      repeat: true,
      bubbles: true,
      cancelable: true,
    });
    expect(mods()[0].dispatchEvent(held)).toBe(false);
    expect(chosen).toEqual([]);

    key('Enter');
    expect(chosen).toEqual([{ difficulty: null, mod: 0 }]);
  });

  it('goes round from the focused slice, not from the one the pointer rests on', async () => {
    const { fixture, slice, key, chosen } = create(['Normal', 'Lätt', 'Svår', 'Kritisk'], false);
    await fixture.whenStable();

    // Moved into the window by its edge, the ring may open with the pointer on a slice.
    slice('Kritisk').dispatchEvent(new PointerEvent('pointerenter'));
    key('ArrowRight');
    key('ArrowRight');
    expect(document.activeElement).toBe(slice('Svår'));
    slice('Normal').dispatchEvent(new PointerEvent('pointerenter'));
    key('Enter');

    expect(chosen).toEqual([{ difficulty: 'Svår', mod: 0 }]);
  });

  it('closes on a press beside it', () => {
    const { root, closed } = create(['Normal', 'Svår'], false);

    root.querySelector('.menu-backdrop')!.dispatchEvent(new PointerEvent('pointerdown'));

    expect(closed()).toBe(1);
  });
});

describe('DifficultyRings', () => {
  function create(tests: TestRules | undefined) {
    const board = signal({ settings: { tests } });
    TestBed.configureTestingModule({ providers: [...provideBoardStore({ board })] });
    return { board, rings: TestBed.inject(DifficultyRings) };
  }
  const request = {
    tokenId: 't',
    kind: 'SKILL' as const,
    name: 'Lyssna',
    label: 'Lyssna',
    x: 1,
    y: 2,
  };

  it('opens only when the campaign offers a choice: difficulties, or a modifier', () => {
    const { board, rings } = create(undefined);

    expect(rings.offered()).toBe(false);
    expect(rings.openFor(request)).toBe(false);
    expect(rings.open()).toBeNull();

    board.set({ settings: { tests: expert } });
    expect(rings.difficulties()).toEqual(['Normal', 'Lätt', 'Svår', 'Kritisk']);
    expect(rings.openFor(request)).toBe(true);
    expect(rings.open()).toEqual(request);
    rings.close();
    expect(rings.open()).toBeNull();

    board.set({
      settings: { tests: { ...DEFAULT_TESTS, skillTarget: '$value + $mod' } },
    });
    expect(rings.takesMod()).toBe(true);
    expect(rings.offered()).toBe(true);
    // One difficulty is no choice.
    board.set({
      settings: { tests: { ...DEFAULT_TESTS, difficulties: [{ name: 'Normal', target: '' }] } },
    });
    expect(rings.offered()).toBe(false);
  });
});

describe('the ring helpers', () => {
  it('tell whether any formula reads the modifier', () => {
    expect(readsMod(DEFAULT_TESTS)).toBe(false);
    expect(readsMod({ ...DEFAULT_TESTS, statRoll: 'd100 + $model' })).toBe(false);
    expect(readsMod(expert)).toBe(true);
    expect(
      readsMod({
        ...DEFAULT_TESTS,
        difficulties: [{ name: 'Hard', target: '', first: { roll: 'd20', target: '$mod' } }],
      }),
    ).toBe(true);
  });

  it('write a modifier as the dice log does', () => {
    expect([signedMod(2), signedMod(-2), signedMod(0)]).toEqual(['+2', '−2', '±0']);
  });

  it('open the ring at the pointer, or in the middle of the button from the keyboard', () => {
    expect(ringPoint(new MouseEvent('contextmenu', { clientX: 10, clientY: 20 }))).toEqual({
      x: 10,
      y: 20,
    });
    const button = document.createElement('button');
    vi.spyOn(button, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 50, 40, 20));
    const fromKeyboard = new MouseEvent('contextmenu');
    Object.defineProperty(fromKeyboard, 'target', { value: button });
    expect(ringPoint(fromKeyboard)).toEqual({ x: 120, y: 60 });
  });
});
