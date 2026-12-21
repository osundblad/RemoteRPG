import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CampaignState, TokenState } from '../core/models';
import { MENU_TURNS, StateChange, StateMenu, TURNS_HOVER_MS, TurnOf } from './state-menu';

const states: CampaignState[] = [
  { id: 's1', name: 'Stunned', icon: 'stunned', hasDuration: true, mayAct: false },
  { id: 's2', name: 'Prone', icon: 'prone', hasDuration: true, mayAct: true },
  { id: 's3', name: 'Dead', icon: 'dead', hasDuration: false, mayAct: false },
];

describe('StateMenu', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function create(
    tokenStates: TokenState[] = [],
    turnsAvailable = true,
    turnOf: TurnOf | null = null,
  ) {
    const fixture = TestBed.createComponent(StateMenu);
    fixture.componentRef.setInput('turnOf', turnOf);
    fixture.componentRef.setInput('states', states);
    fixture.componentRef.setInput('tokenStates', tokenStates);
    fixture.componentRef.setInput('tokenLabel', 'Pip');
    fixture.componentRef.setInput('x', 400);
    fixture.componentRef.setInput('y', 300);
    fixture.componentRef.setInput('turnsAvailable', turnsAvailable);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const changes: StateChange[] = [];
    let closed = 0;
    fixture.componentInstance.changed.subscribe((c) => changes.push(c));
    fixture.componentInstance.closed.subscribe(() => closed++);
    const slice = (name: string) =>
      [...root.querySelectorAll<SVGPathElement>('[role=menuitemcheckbox]')].find((s) =>
        s.getAttribute('aria-label')?.startsWith(name),
      )!;
    const turns = () => [...root.querySelectorAll<HTMLButtonElement>('.turn')];
    const rest = (name: string, ms: number) => {
      slice(name).dispatchEvent(new PointerEvent('pointerenter'));
      vi.advanceTimersByTime(ms);
      fixture.detectChanges();
    };
    return { fixture, root, changes, closed: () => closed, slice, turns, rest };
  }

  it('is centered on the token, and moved so that all of it is in the window near its edges', () => {
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1000);
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(600);
    const { fixture, root } = create();
    const menu = root.querySelector('[role=menu]') as HTMLElement;
    const half = parseFloat(menu.style.width) / 2;
    expect([menu.style.left, menu.style.top]).toEqual([`${400 - half}px`, `${300 - half}px`]);
    fixture.componentRef.setInput('x', 990);
    fixture.componentRef.setInput('y', 10);
    fixture.detectChanges();
    expect([menu.style.left, menu.style.top]).toEqual([`${1000 - 2 * half}px`, '0px']);
  });

  it('has a slice per state, checked for the states the token is in', () => {
    const { slice } = create([{ stateId: 's2', turnsLeft: 3 }]);
    expect(slice('Stunned').getAttribute('aria-checked')).toBe('false');
    expect(slice('Prone').getAttribute('aria-checked')).toBe('true');
    expect(slice('Prone').getAttribute('aria-label')).toBe('Prone, 3 turns left');
  });

  it('toggles a state, until cleared, on a click', () => {
    const { slice, changes } = create([{ stateId: 's2', turnsLeft: null }]);
    slice('Stunned').dispatchEvent(new MouseEvent('click'));
    slice('Prone').dispatchEvent(new MouseEvent('click'));
    expect(changes).toEqual([
      { stateId: 's1', on: true, turns: null, turnOf: null },
      { stateId: 's2', on: false, turns: null, turnOf: null },
    ]);
  });

  it('offers turn numbers after resting half a second on a state that can last turns', () => {
    const { fixture, rest, turns, changes } = create();
    rest('Stunned', TURNS_HOVER_MS - 1);
    expect(turns()).toHaveLength(0);
    vi.advanceTimersByTime(1);
    fixture.detectChanges();
    expect(turns().map((b) => b.textContent?.trim())).toEqual(MENU_TURNS.map(String));

    turns()[2].click();
    expect(changes).toEqual([{ stateId: 's1', on: true, turns: 3, turnOf: null }]);
  });

  it('hides the turn numbers when another state is entered', () => {
    const { rest, turns } = create();
    rest('Stunned', TURNS_HOVER_MS);
    expect(turns()).toHaveLength(10);
    rest('Prone', 100);
    expect(turns()).toHaveLength(0);
  });

  it('offers no turn numbers for a state without them', () => {
    const { rest, turns } = create();
    rest('Dead', TURNS_HOVER_MS);
    expect(turns()).toHaveLength(0);
  });

  it('offers no turn numbers on a map that does not track turns', () => {
    const { rest, turns } = create([], false);
    rest('Stunned', TURNS_HOVER_MS);
    expect(turns()).toHaveLength(0);
  });

  it('works from the keyboard: arrows move, Enter toggles, a digit sets turns, Escape closes', () => {
    const { fixture, root, slice, changes, closed } = create();
    const menu = root.querySelector('[role=menu]')!;
    const key = (k: string, target: Element) => {
      target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
      fixture.detectChanges();
    };
    key('ArrowRight', slice('Stunned'));
    key('Enter', slice('Prone'));
    key('4', slice('Prone'));
    key('ArrowRight', slice('Prone'));
    key('4', slice('Dead'));
    key('Escape', menu);
    expect(changes).toEqual([
      { stateId: 's2', on: true, turns: null, turnOf: null },
      { stateId: 's2', on: true, turns: 4, turnOf: null },
    ]);
    expect(closed()).toBe(1);
  });

  describe("during another's turn in a fight", () => {
    const orc: TurnOf = { entryId: 'e-orc', name: 'Orc 1' };

    it("sets turns counting on that one's turns once its toggle is pressed", () => {
      const { fixture, root, rest, turns, changes } = create([], true, orc);
      const toggle = root.querySelector<HTMLButtonElement>('.turn-of')!;
      expect(toggle.textContent?.trim()).toBe("On Orc 1's turns");
      expect(toggle.getAttribute('aria-pressed')).toBe('false');
      expect(toggle.title).toContain("at Orc 1's turns, not its own");

      rest('Stunned', TURNS_HOVER_MS);
      turns()[0].click();
      toggle.click();
      fixture.detectChanges();
      expect(toggle.getAttribute('aria-pressed')).toBe('true');
      expect(turns()[1].getAttribute('aria-label')).toBe('Stunned for 2 turns of Orc 1');
      turns()[1].click();
      expect(changes).toEqual([
        { stateId: 's1', on: true, turns: 1, turnOf: null },
        { stateId: 's1', on: true, turns: 2, turnOf: 'e-orc' },
      ]);
    });

    it('keeps a state set until cleared its own, and the digits follow the toggle', () => {
      const { fixture, root, slice, changes } = create([], true, orc);
      root.querySelector<HTMLButtonElement>('.turn-of')!.click();
      fixture.detectChanges();
      slice('Stunned').dispatchEvent(new MouseEvent('click'));
      slice('Stunned').dispatchEvent(new KeyboardEvent('keydown', { key: '3', bubbles: true }));
      expect(changes).toEqual([
        { stateId: 's1', on: true, turns: null, turnOf: null },
        { stateId: 's1', on: true, turns: 3, turnOf: 'e-orc' },
      ]);
    });

    it('offers no toggle on a map that does not track turns, nor outside a fight', () => {
      expect(create([], false, orc).root.querySelector('.turn-of')).toBeNull();
      expect(create([], true, null).root.querySelector('.turn-of')).toBeNull();
    });
  });

  it('closes on a press outside it', () => {
    const { root, closed } = create();
    root.querySelector('.menu-backdrop')!.dispatchEvent(new PointerEvent('pointerdown'));
    expect(closed()).toBe(1);
  });
});
