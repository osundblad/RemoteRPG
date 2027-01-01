import { clicksWhileHeld } from '../../../testing/held-enter';
import { NO_TIME } from '../../core/game-time';
import { DifficultyRings } from '../difficulty-ring';
import { signal } from '@angular/core';
import { SettingsService } from '../../core/settings.service';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CampaignStat,
  CharacterSheet,
  NewTokenMode,
  Participant,
  Resource,
  Token,
  TokenType,
  Wound,
} from '../../core/models';
import { provideBoardActions, providedBoardActions } from '../../../testing/board-actions';
import { StatesTip } from '../states-tip';
import { TokenList } from './token-list';
import { CombatCommands } from '../../core/commands/combat-commands';
import { SheetCommands } from '../../core/commands/sheet-commands';
import { ResourceChanges } from '../resource-changes';

const alice: Participant = {
  id: 'alice',
  displayName: 'Alice',
  role: 'PLAYER',
  presence: 'CONNECTED',
};

function token(id: string, label: string, type: TokenType, extra: Partial<Token> = {}): Token {
  return {
    id,
    type,
    label,
    description: null,
    x: 0,
    y: 0,
    color: '#ff0000',
    ownerParticipantId: null,
    imageId: null,
    visionRadius: 6,
    revealed: true,
    characterId: id,
    rotation: 0,
    acted: false,
    states: [],
    wounds: [],
    ...extra,
  };
}

function setup(tokens: Token[], inputs: Record<string, unknown> = {}) {
  const fixture = TestBed.createComponent(TokenList);
  fixture.componentRef.setInput('tokens', tokens);
  fixture.componentRef.setInput('participants', [alice]);
  for (const [name, value] of Object.entries(inputs)) {
    fixture.componentRef.setInput(name, value);
  }
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const picked: (Token | null)[] = [];
  const started: NewTokenMode[] = [];
  const centered: Token[] = [];
  const removed: string[] = [];
  const reveals: { tokenId: string; revealed: boolean }[] = [];
  const actions = providedBoardActions();
  actions.pickToken.mockImplementation((t) => picked.push(t));
  fixture.componentInstance.newToken.subscribe((t) => started.push(t));
  actions.centerToken.mockImplementation((t) => centered.push(t));
  actions.removeToken.mockImplementation((id) => removed.push(id));
  actions.setTokenRevealed.mockImplementation((tokenId, revealed) =>
    reveals.push({ tokenId, revealed }),
  );
  const button = (label: string) =>
    root.querySelector(`[aria-label="${label}"]`) as HTMLButtonElement | null;
  const groups = () =>
    [...root.querySelectorAll('[role=list]')].map((g) => ({
      label: g.getAttribute('aria-label'),
      names: [...g.querySelectorAll('.name')].map((n) => n.textContent?.trim()),
    }));
  return { fixture, root, picked, started, centered, removed, reveals, button, groups };
}

describe('TokenList', () => {
  beforeEach(() => provideBoardActions());

  it('lists PCs first, then NPCs, each sorted by name with numbers in order', () => {
    const { groups } = setup([
      token('1', 'Orc 10', 'NPC'),
      token('2', 'Pip', 'PC'),
      token('3', 'Orc 2', 'NPC'),
      token('4', 'Ada', 'PC'),
    ]);
    expect(groups()).toEqual([
      { label: 'PCs', names: ['Ada', 'Pip'] },
      { label: 'NPCs', names: ['Orc 2', 'Orc 10'] },
    ]);
  });

  it('folds a group like a sheet section: with the arrow after its heading or a click on it, remembered', () => {
    localStorage.removeItem('rrpg.tokenListCollapsed');
    const { fixture, root, button, groups } = setup(
      [token('1', 'Orc', 'NPC'), token('2', 'Pip', 'PC')],
      { isGm: true },
    );
    const headings = () =>
      [...root.querySelectorAll('app-sheet-section .heading')].map((h) => h.textContent?.trim());
    button('Fold PCs')!.click();
    fixture.detectChanges();
    expect(groups()).toEqual([{ label: 'NPCs', names: ['Orc'] }]);
    expect(headings()).toEqual(['PCs (1)', 'NPCs (1)']);
    expect(JSON.parse(localStorage.getItem('rrpg.tokenListCollapsed')!)).toEqual(['PC']);
    // Folded where it was folded before, also on the next page load.
    expect(setup([token('2', 'Pip', 'PC')]).button('Unfold PCs')).not.toBeNull();

    button('Unfold PCs')!.click();
    fixture.detectChanges();
    expect(groups()[0].names).toEqual(['Pip']);
    const click = (target: Element) => {
      target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
      fixture.detectChanges();
    };
    const heading = root.querySelector('app-sheet-section .heading') as HTMLElement;
    click(heading);
    expect(groups()).toEqual([{ label: 'NPCs', names: ['Orc'] }]);
    click(heading);
    expect(groups()[0].names).toEqual(['Pip']);

    // A click on the NPCs' filter, on their heading's line, only works the filter.
    click(root.querySelector('.reveal-label app-icon')!);
    expect(groups()[1].names).toEqual(['Orc']);
    localStorage.removeItem('rrpg.tokenListCollapsed');
  });

  it('tells a player without a PC on the map how they get one', () => {
    const hint = (root: HTMLElement) => root.querySelector('.no-pc')?.textContent?.trim() ?? null;
    expect(hint(setup([token('3', 'Orc', 'NPC')], { selfId: 'alice' }).root)).toBe(
      'You have no PC on this map yet: the GM gives you one.',
    );
    expect(hint(setup([], { selfId: 'alice', newTypes: ['PC'] }).root)).toBe(
      'You have no PC on this map yet: the GM gives you one, or add your own with + PC.',
    );
    const own = token('1', 'Pip', 'PC', { ownerParticipantId: 'alice' });
    expect(hint(setup([own], { selfId: 'alice' }).root)).toBeNull();
    expect(hint(setup([], { isGm: true }).root)).toBeNull();
    // The GM in Player view is not a player without a PC.
    expect(hint(setup([], { selfId: 'gm', previewing: true }).root)).toBeNull();
  });

  it('lets the GM list only the NPCs shown to the players, then only those hidden, then all again', () => {
    const { fixture, root, button, groups } = setup(
      [token('1', 'Orc', 'NPC'), token('2', 'Spy', 'NPC', { revealed: false })],
      { isGm: true },
    );
    const box = button('Only NPCs visible to players') as unknown as HTMLInputElement;
    const label = box.closest('label')!;
    // An eye before the box says what it filters by, as the eye buttons under it do.
    const eye = () => label.querySelector('app-icon.reveal-icon')!.innerHTML;
    const state = () => [box.checked, box.getAttribute('aria-label'), groups()[0].names];
    const all = [false, 'Only NPCs visible to players', ['Orc', 'Spy']];
    const press = () => {
      box.click();
      fixture.detectChanges();
    };
    expect(state()).toEqual(all);
    const openEye = eye();

    press();
    expect(state()).toEqual([true, 'Only NPCs visible to players', ['Orc']]);
    expect(eye()).toBe(openEye);
    expect(root.querySelector('app-sheet-section .heading')?.textContent).toContain(
      'NPCs (1 of 2)',
    );

    press();
    expect(state()).toEqual([true, 'Only NPCs hidden from players', ['Spy']]);
    expect(eye()).not.toBe(openEye);
    expect(label.title).toContain('hidden from the players');

    press();
    expect(state()).toEqual(all);
    expect(eye()).toBe(openEye);
    expect(root.querySelector('app-sheet-section .heading')?.textContent).toContain('NPCs (2)');
  });

  it('says how many NPCs there are only while the filter leaves some out', () => {
    const { fixture, root, button } = setup(
      [token('1', 'Orc', 'NPC'), token('2', 'Rat', 'NPC'), token('3', 'Pip', 'PC')],
      { isGm: true },
    );
    const headings = () =>
      [...root.querySelectorAll('app-sheet-section .heading')].map((h) => h.textContent?.trim());
    const box = button('Only NPCs visible to players')!;
    box.click();
    fixture.detectChanges();
    expect(headings()).toEqual(['PCs (1)', 'NPCs (2)']);

    box.click();
    fixture.detectChanges();
    expect(headings()).toEqual(['PCs (1)', 'NPCs (0 of 2)']);
  });

  it('lists every NPC while the GM looks at the board as a player, and filters again after', () => {
    const { fixture, button, groups } = setup(
      [token('1', 'Orc', 'NPC'), token('2', 'Spy', 'NPC', { revealed: false })],
      { isGm: true, selfId: 'gm' },
    );
    const box = button('Only NPCs visible to players')!;
    box.click();
    box.click();
    fixture.detectChanges();
    expect(groups()[0].names).toEqual(['Spy']);

    fixture.componentRef.setInput('isGm', false);
    fixture.detectChanges();
    expect(groups()[0].names).toEqual(['Orc', 'Spy']);

    fixture.componentRef.setInput('isGm', true);
    fixture.detectChanges();
    expect(groups()[0].names).toEqual(['Spy']);
  });

  it('keeps the filter of NPCs for a list made later, but not in another campaign or after a reload', () => {
    const npcs = [token('1', 'Orc', 'NPC'), token('2', 'Spy', 'NPC', { revealed: false })];
    const inputs = { isGm: true, selfId: 'gm' };
    const first = setup(npcs, inputs);
    first.button('Only NPCs visible to players')!.click();
    first.fixture.destroy();

    const again = setup(npcs, inputs);
    expect(again.groups()[0].names).toEqual(['Orc']);
    const box = again.button('Only NPCs visible to players') as unknown as HTMLInputElement;
    expect(box.checked).toBe(true);
    expect(setup(npcs, { isGm: true, selfId: 'gm elsewhere' }).groups()[0].names).toEqual([
      'Orc',
      'Spy',
    ]);

    TestBed.resetTestingModule(); // as a reload does
    provideBoardActions();
    expect(setup(npcs, inputs).groups()[0].names).toEqual(['Orc', 'Spy']);
  });

  it('gives players no filter for NPCs visible to players', () => {
    const { button } = setup([token('1', 'Orc', 'NPC')]);
    expect(button('Only NPCs visible to players')).toBeNull();
  });

  it('tells on the row how to center the map on the token, with the key set on the settings page', () => {
    const { fixture, root } = setup([token('2', 'Pip', 'PC')]);
    const pick = root.querySelector('.pick') as HTMLButtonElement;
    expect(pick.title).toBe('Select Pip; double-click or press C to center the map on it');
    expect(pick.getAttribute('aria-keyshortcuts')).toBe('C');

    TestBed.inject(SettingsService).setShortcut('center', 'x');
    fixture.detectChanges();
    expect(pick.title).toBe('Select Pip; double-click or press X to center the map on it');
    expect(pick.getAttribute('aria-keyshortcuts')).toBe('X');
  });

  it('picks a token on click and marks the selected one', () => {
    const pip = token('2', 'Pip', 'PC', { ownerParticipantId: 'alice' });
    const { root, picked, centered } = setup([pip], { selectedId: '2' });
    const row = root.querySelector('.row') as HTMLElement;
    expect(row.classList.contains('selected')).toBe(true);
    expect(row.textContent).not.toContain('Alice');
    (row.querySelector('.pick') as HTMLButtonElement).click();
    expect(picked).toEqual([pip]);
    expect(centered).toEqual([]);
  });

  it("shows the formatted description in the token's card while a row is focused, and none without one", () => {
    const tokens = [
      token('1', 'Pip', 'PC', { ownerParticipantId: 'alice', description: 'A *brave* halfling' }),
      token('3', 'Orc', 'NPC'),
    ];
    const { fixture, root } = setup(tokens, { participants: [alice] });
    const tipOf = (name: string) => {
      const row = [...root.querySelectorAll<HTMLElement>('[role=listitem]')].find((r) =>
        r.textContent?.includes(name),
      )!;
      row.dispatchEvent(new FocusEvent('focusin'));
      fixture.detectChanges();
      const tip = root.querySelector('app-states-tip .description');
      const shown = tip ? tip.textContent?.trim() : null;
      row.dispatchEvent(new FocusEvent('focusout'));
      fixture.detectChanges();
      return shown;
    };
    expect(tipOf('Pip')).toBe('A brave halfling');
    expect(tipOf('Orc')).toBeNull();
  });

  it('shows the name and who controls the token while the pointer is on its row', () => {
    const tokens = [
      token('1', 'Pip', 'PC', { ownerParticipantId: 'alice' }),
      token('2', 'Bo', 'PC', { ownerParticipantId: 'gone' }),
      token('3', 'Orc', 'NPC'),
    ];
    const { fixture, root } = setup(tokens, { selfId: 'alice', participants: [alice] });
    const heading = (name: string) => {
      const row = [...root.querySelectorAll<HTMLElement>('[role=listitem]')].find((r) =>
        r.textContent?.includes(name),
      )!;
      row.dispatchEvent(new MouseEvent('mouseenter'));
      fixture.detectChanges();
      const shown = [...root.querySelectorAll('app-states-tip .label, app-states-tip .owner')].map(
        (s) => s.textContent?.trim(),
      );
      row.dispatchEvent(new MouseEvent('mouseleave'));
      fixture.detectChanges();
      return shown;
    };
    expect(heading('Pip')).toEqual(['Pip', 'Controlled by Alice']);
    expect(heading('Bo')).toEqual(['Bo', 'Controlled by Player who left']);
    expect(heading('Orc')).toEqual(['Orc', 'Controlled by GM']);
    expect(root.querySelector('app-states-tip')).toBeNull();
  });

  it('tells in the tip how high a PC/NPC is, when off the ground', () => {
    const tokens = [token('1', 'Harpy', 'NPC', { elevation: 6 }), token('2', 'Orc', 'NPC')];
    const { fixture, root } = setup(tokens);
    const height = (name: string) => {
      const row = [...root.querySelectorAll<HTMLElement>('[role=listitem]')].find((r) =>
        r.textContent?.includes(name),
      )!;
      row.dispatchEvent(new MouseEvent('mouseenter'));
      fixture.detectChanges();
      const shown = root.querySelector('app-states-tip .height')?.textContent?.trim() ?? null;
      row.dispatchEvent(new MouseEvent('mouseleave'));
      fixture.detectChanges();
      return shown;
    };
    expect(height('Harpy')).toBe('9 m above the ground (6 squares)');
    expect(height('Orc')).toBeNull();
  });

  it('tells in the tip what a light that burns down has left, on a dark map while the time is kept', () => {
    const light = { range: 4, color: '#ffcc88', intensity: 1, shadows: true, lit: true };
    const tokens = [
      token('1', 'Pip', 'PC', { light: { ...light, burnsFor: 3600, outAt: 1000 + 2400 } }),
      token('2', 'Bo', 'PC', { light }),
    ];
    const time = { ...NO_TIME, kept: true, now: 1000 };
    const { fixture, root } = setup(tokens, { time, dark: true });
    const lightOf = (name: string) => {
      const row = [...root.querySelectorAll<HTMLElement>('[role=listitem]')].find((r) =>
        r.textContent?.includes(name),
      )!;
      row.dispatchEvent(new MouseEvent('mouseenter'));
      fixture.detectChanges();
      const shown = root.querySelector('app-states-tip .light')?.textContent?.trim() ?? null;
      row.dispatchEvent(new MouseEvent('mouseleave'));
      fixture.detectChanges();
      return shown;
    };
    expect(lightOf('Pip')).toBe('Light: 40 min left');
    expect(lightOf('Bo')).toBeNull();
    fixture.componentRef.setInput('dark', false);
    expect(lightOf('Pip')).toBeNull();
  });

  it("puts the token's card beside the whole row, clear of the other rows", () => {
    const { fixture, root } = setup([token('1', 'Orc', 'NPC'), token('2', 'Elf', 'NPC')], {
      isGm: true,
    });
    const row = root.querySelector('[role=listitem]') as HTMLElement;
    row.getBoundingClientRect = () =>
      ({ left: 900, right: 1140, top: 10, bottom: 30, width: 240, height: 20 }) as DOMRect;

    row.dispatchEvent(new MouseEvent('mouseenter'));
    fixture.detectChanges();

    const tip = fixture.debugElement.query(By.directive(StatesTip)).componentInstance as StatesTip;
    expect(tip.anchor()).toMatchObject({ left: 900, right: 1140 });
    expect(tip.placement()).toBe('side');
  });

  it('offers the edit button to the GM on every token, and to a player on the PCs they control', () => {
    const tokens = [
      token('1', 'Pip', 'PC', { ownerParticipantId: 'alice' }),
      token('2', 'Spare', 'PC'),
      token('3', 'Orc', 'NPC'),
    ];
    const gm = setup(tokens, { isGm: true });
    expect(['Pip', 'Spare', 'Orc'].map((n) => !!gm.button('Edit ' + n))).toEqual([
      true,
      true,
      true,
    ]);

    const player = setup(tokens, { selfId: 'alice', editingId: '1' });
    expect(['Pip', 'Spare', 'Orc'].map((n) => !!player.button('Edit ' + n))).toEqual([
      true,
      false,
      false,
    ]);
    expect(player.button('Edit Pip')!.getAttribute('aria-pressed')).toBe('true');
    const requested: Token[] = [];
    player.fixture.componentInstance.editRequested.subscribe((t) => requested.push(t));
    player.button('Edit Pip')!.click();
    expect(requested).toEqual([tokens[0]]);
  });

  it('centers the map on a token double-clicked in the list', () => {
    const orc = token('1', 'Orc', 'NPC');
    const { button, centered } = setup([orc]);
    button('Select Orc')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(centered).toEqual([orc]);
  });

  it('only picks a token clicked once, and has no button for centering the map on it', () => {
    const orc = token('1', 'Orc', 'NPC');
    const { button, centered } = setup([orc], { isGm: true });
    button('Select Orc')!.click();
    expect(centered).toEqual([]);
    expect(button('Center map on Orc')).toBeNull();
  });

  it('lets the GM reveal and hide NPCs, and dims the hidden ones', () => {
    const tokens = [
      token('1', 'Orc', 'NPC', { revealed: false }),
      token('2', 'Rat', 'NPC'),
      token('3', 'Pip', 'PC'),
    ];
    const gm = setup(tokens, { isGm: true });
    gm.button('Reveal Orc')!.click();
    gm.button('Hide Rat')!.click();
    expect(gm.reveals).toEqual([
      { tokenId: '1', revealed: true },
      { tokenId: '2', revealed: false },
    ]);
    expect(gm.button('Hide Pip')).toBeNull();
    expect(gm.root.querySelectorAll('.row.unrevealed').length).toBe(1);

    const player = setup(tokens, { isGm: false });
    expect(player.button('Hide Rat')).toBeNull();
    expect(player.root.querySelector('.row.unrevealed')).toBeNull();
  });

  it('keeps edit and delete in the group that shows on a hovered row, and the rest always in view', () => {
    const gm = setup([token('1', 'Orc', 'NPC')], { isGm: true, canRemove: () => true });
    expect(gm.button('Edit Orc')!.closest('.extra')).not.toBeNull();
    expect(gm.button('Delete Orc')!.closest('.extra')).not.toBeNull();
    expect(gm.button('Hide Orc')!.closest('.extra')).toBeNull();

    // A row with neither has no such group.
    expect(
      setup([token('1', 'Orc', 'NPC')], { isGm: false }).root.querySelector('.extra'),
    ).toBeNull();
  });

  it('offers delete for the tokens the viewer may remove', () => {
    const pip = token('1', 'Pip', 'PC', { ownerParticipantId: 'alice' });
    const orc = token('2', 'Orc', 'NPC');
    const { button, removed } = setup([pip, orc], {
      canRemove: (t: Token) => t.ownerParticipantId === 'alice',
    });
    expect(button('Delete Orc')).toBeNull();
    button('Delete Pip')!.click();
    expect(removed).toEqual([pip.id]);
  });

  it('offers the new token buttons it is given', () => {
    const { root, started } = setup([], { newTypes: ['PC', 'NPC'] });
    expect(root.textContent).toContain('No tokens on this map.');
    (root.querySelector('[aria-label="New NPC"]') as HTMLButtonElement).click();
    expect(started).toEqual(['NPC']);
    expect(setup([], { newTypes: [] }).root.querySelector('[aria-label="New PC"]')).toBeNull();
  });

  it('offers Copy from map after the new token buttons, grayed out when there is nothing to copy', () => {
    const offered = setup([], { newTypes: ['PC', 'NPC'], offerCopy: true, canCopy: true });
    const labels = [...offered.root.querySelectorAll('app-add-buttons button')].map((b) =>
      b.getAttribute('aria-label'),
    );
    expect(labels).toEqual(['New PC', 'New NPC', 'Copy from map', 'Import from sheet file']);
    // Their text says where the new tokens come from, beside the icons.
    expect(
      [...offered.root.querySelectorAll('app-add-buttons button')].map((b) =>
        b.textContent?.replace(/\s+/g, ' ').trim(),
      ),
    ).toEqual(['+ PC', '+ NPC', '+ From map', '+ From file']);
    const copy = offered.root.querySelector('[aria-label="Copy from map"]') as HTMLButtonElement;
    expect(copy.disabled).toBe(false);
    copy.click();
    expect(offered.started).toEqual(['COPY']);

    const empty = setup([], { newTypes: ['PC', 'NPC'], offerCopy: true, canCopy: false });
    expect(
      (empty.root.querySelector('[aria-label="Copy from map"]') as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      setup([], { newTypes: ['PC'] }).root.querySelector('[aria-label="Copy from map"]'),
    ).toBeNull();
  });

  it('shows the GM which PCs have no vision, under fog of war', () => {
    const tokens = [token('1', 'Blind', 'PC', { visionRadius: 0 })];
    expect(
      setup(tokens, { isGm: true, fogEnabled: true }).root.querySelector('.no-vision'),
    ).not.toBeNull();
    expect(
      setup(tokens, { isGm: false, fogEnabled: true }).root.querySelector('.no-vision'),
    ).toBeNull();
    expect(
      setup(tokens, { isGm: true, fogEnabled: false }).root.querySelector('.no-vision'),
    ).toBeNull();
    // Its eye is not the struck-through one of an NPC hidden from the players.
    const both = setup([...tokens, token('2', 'Spy', 'NPC', { revealed: false })], {
      isGm: true,
      fogEnabled: true,
    }).root;
    expect(both.querySelector('.no-vision svg')?.innerHTML).not.toBe(
      both.querySelector('[aria-label="Reveal Spy"] svg')?.innerHTML,
    );
  });

  it('lets the GM activate vision with the default range from the list', () => {
    const tokens = [token('1', 'Blind', 'PC', { visionRadius: 0 }), token('2', 'Pip', 'PC')];
    const { button, picked } = setup(tokens, { isGm: true, fogEnabled: true });
    expect(button('Activate vision for Pip')).toBeNull();
    button('Activate vision for Blind')!.click();
    expect(providedBoardActions().activateVision).toHaveBeenCalledExactlyOnceWith(['1']);
    expect(picked).toEqual([]);
  });

  it("activates vision with the map's own default range", () => {
    const tokens = [token('1', 'Blind', 'PC', { visionRadius: 0 })];
    const { button } = setup(tokens, { isGm: true, fogEnabled: true, defaultVision: 12 });
    expect(button('Activate vision for Blind')!.title).toContain('12 squares');
    button('Activate vision for Blind')!.click();
    expect(providedBoardActions().activateVision).toHaveBeenCalledExactlyOnceWith(['1']);
  });

  it.each([
    ['PARTY', 'Click to bring Blind to the party and activate it (6 squares).'],
    ['CORNER', 'Drag Blind to the start first, or click to activate it here (6 squares)'],
  ] as const)('says what activating vision means for a PC in the corner (%s)', (place, words) => {
    const tokens = [token('1', 'Blind', 'PC', { visionRadius: 0 })];
    const { fixture, button } = setup(tokens, { isGm: true, fogEnabled: true });
    providedBoardActions().visionPlace.mockReturnValue(place);
    fixture.componentRef.setInput('tokens', [...tokens]);
    fixture.detectChanges();
    expect(button('Activate vision for Blind')!.title).toContain(words);
  });

  it('offers a filter once the list is long', () => {
    const many = Array.from({ length: 11 }, (_, i) => token(String(i), `Goblin ${i}`, 'NPC'));
    const { fixture, root, groups } = setup([...many, token('pc', 'Pip', 'PC')]);
    const filter = root.querySelector('input[aria-label="Filter tokens"]') as HTMLInputElement;
    filter.value = 'pi';
    filter.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(groups()).toEqual([{ label: 'PCs', names: ['Pip'] }]);
    expect(
      setup(many.slice(0, 3)).root.querySelector('input[aria-label="Filter tokens"]'),
    ).toBeNull();
  });

  describe('the selected PC/NPC', () => {
    afterEach(() => {
      vi.restoreAllMocks();
      localStorage.removeItem('rrpg.tokenListCollapsed');
    });

    /** The list's visible part is the first 100 pixels; the selected row is far below them, the others at the top. */
    function farDown() {
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: HTMLElement,
      ) {
        if (this.classList.contains('list')) {
          return { top: 0, bottom: 100 } as DOMRect;
        }
        return (
          this.getAttribute('aria-current') === 'true'
            ? { top: 300, bottom: 330 }
            : { top: 0, bottom: 30 }
        ) as DOMRect;
      });
    }
    const many = Array.from({ length: 11 }, (_, i) => token(`n${i}`, `Goblin ${i}`, 'NPC'));
    const tokens = [...many, token('pc', 'Pip', 'PC')];

    it('is scrolled into view when it is selected, and when the list shows with it selected', async () => {
      farDown();
      const { fixture, root } = setup(tokens);
      const list = root.querySelector('.list') as HTMLElement;
      expect(list.scrollTop).toBe(0); // nothing selected

      fixture.componentRef.setInput('selectedId', 'n9');
      fixture.detectChanges();
      await fixture.whenStable();
      expect(list.scrollTop).toBe(234);

      // The same selection drawn again does not scroll back after the GM scrolled away.
      list.scrollTop = 0;
      fixture.componentRef.setInput('tokens', [...tokens]);
      fixture.detectChanges();
      await fixture.whenStable();
      expect(list.scrollTop).toBe(0);

      const opened = setup(tokens, { selectedId: 'n9' });
      await opened.fixture.whenStable();
      expect((opened.root.querySelector('.list') as HTMLElement).scrollTop).toBe(234);
    });

    it('scrolls nothing when its group is folded or the filter hides it', async () => {
      farDown();
      const { fixture, root, button } = setup(tokens, { isGm: true });
      const list = root.querySelector('.list') as HTMLElement;
      button('Fold NPCs')!.click();
      fixture.detectChanges();
      fixture.componentRef.setInput('selectedId', 'n9');
      fixture.detectChanges();
      await fixture.whenStable();
      expect(list.scrollTop).toBe(0);

      button('Unfold NPCs')!.click();
      const filter = root.querySelector('input[aria-label="Filter tokens"]') as HTMLInputElement;
      filter.value = 'pip';
      filter.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      fixture.componentRef.setInput('selectedId', 'n8');
      fixture.detectChanges();
      await fixture.whenStable();
      expect(list.scrollTop).toBe(0);
    });
  });

  describe('fights', () => {
    const rules = {
      value: 'ROLL',
      formula: 'd20',
      withoutSheet: 'd20',
      when: 'ONCE',
      order: 'HIGHEST_FIRST',
      ties: [],
      lastTie: 'AS_PLACED',
      npcsAlike: 'BY_NAME',
      playersRoll: true,
      npcValuesGmOnly: true,
      surprise: 'NOTHING',
      surprisedFormula: null,
      roundStartsItself: false,
    } as const;
    const tokens = () => [
      token('1', 'Pip', 'PC', { ownerParticipantId: 'alice' }),
      token('2', 'Orc', 'NPC'),
    ];
    const combat = {
      stage: 'RUNNING',
      cardsLeft: null,
      current: 'e1',
      entries: [
        {
          id: 'e1',
          tokenIds: ['2'],
          label: null,
          value: 12,
          valueHidden: false,
          card: null,
          extraOf: null,
          waited: false,
          keepCard: false,
          acted: false,
          passed: false,
          held: false,
          surprised: false,
          hidden: false,
          problem: null,
        },
      ],
    } as const;

    beforeEach(() =>
      TestBed.overrideProvider(CombatCommands, { useValue: { start: vi.fn(), add: vi.fn() } }),
    );

    it('offers the GM Start fight once the campaign uses initiative, with turns on or off', () => {
      const off = setup(tokens(), { isGm: true });
      expect(off.root.querySelector('.start-fight')).toBeNull();

      for (const turnsEnabled of [false, true]) {
        const { root, fixture } = setup(tokens(), { isGm: true, initiative: rules, turnsEnabled });
        (root.querySelector('.start-fight') as HTMLButtonElement).click();
        fixture.detectChanges();
        expect(root.querySelector('app-combat-start h3')?.textContent).toBe('Start a fight');
      }
      const player = setup(tokens(), { initiative: rules, turnsEnabled: true });
      expect(player.root.querySelector('.start-fight')).toBeNull();
    });

    it('shows the fight in place of the turn bar, and lets the GM add to it', () => {
      const { root, fixture } = setup(tokens(), {
        isGm: true,
        initiative: rules,
        turnsEnabled: true,
        turn: 2,
        combat,
      });

      expect(root.querySelector('.turn-bar')).toBeNull();
      expect(root.querySelector('app-combat-tracker .round')?.textContent?.trim()).toBe('Round 2');
      (
        [...root.querySelectorAll('button')].find((b) =>
          b.textContent?.includes('Add to fight'),
        ) as HTMLButtonElement
      ).click();
      fixture.detectChanges();
      expect(root.querySelector('app-combat-start h3')?.textContent).toBe('Add to the fight');
      expect(root.querySelector('app-combat-start .choice')?.textContent?.trim()).toBe('Pip');
    });
  });

  describe('turns', () => {
    const tokens = () => [
      token('1', 'Pip', 'PC', { ownerParticipantId: 'alice', acted: true }),
      token('2', 'Orc', 'NPC'),
    ];

    it('shows nothing about turns while the map does not track them', () => {
      const { root, button } = setup(tokens(), { isGm: true });
      expect(root.querySelector('.turn-bar')).toBeNull();
      expect(root.querySelector('.acted-badge')).toBeNull();
      expect(button('Acted: Orc')).toBeNull();
    });

    it('gives the GM the counter, its arrows and New turn, and a toggle on every row', () => {
      const { root, button } = setup(tokens(), {
        isGm: true,
        turnsEnabled: true,
        turn: 3,
      });
      const actions = providedBoardActions();
      const turns: number[] = [];
      const acted: { tokenId: string; acted: boolean }[] = [];
      let newTurns = 0;
      actions.setTurn.mockImplementation((t) => turns.push(t));
      actions.setActed.mockImplementation((tokenId, done) => acted.push({ tokenId, acted: done }));
      actions.nextTurn.mockImplementation(() => newTurns++);

      expect(root.querySelector('.turn')?.textContent?.trim()).toBe('Turn 3');
      button('Next turn number')!.click();
      button('Previous turn number')!.click();
      (root.querySelector('.new-turn') as HTMLButtonElement).click();
      button('Acted: Orc')!.click();
      button('Not acted: Pip')!.click();

      expect(turns).toEqual([4, 2]);
      expect(newTurns).toBe(1);
      expect(acted).toEqual([
        { tokenId: '2', acted: true },
        { tokenId: '1', acted: false },
      ]);
      const rows = [...root.querySelectorAll('.row')];
      expect(rows.map((r) => r.classList.contains('acted'))).toEqual([true, false]);
      expect(rows[0].querySelector('.acted-badge')).not.toBeNull();
    });

    it('keeps the counter from going below 1', () => {
      const { button } = setup(tokens(), { isGm: true, turnsEnabled: true, turn: 1 });
      expect(button('Previous turn number')!.disabled).toBe(true);
    });

    it('lets a player see the turn and who acted, and mark only their own PCs', () => {
      const { root, button } = setup(tokens(), {
        selfId: 'alice',
        turnsEnabled: true,
        turn: 2,
      });
      expect(root.querySelector('.turn')?.textContent?.trim()).toBe('Turn 2');
      expect(button('Next turn number')).toBeNull();
      expect(root.querySelector('.new-turn')).toBeNull();
      expect(button('Not acted: Pip')).not.toBeNull();
      expect(button('Acted: Orc')).toBeNull();
      expect(root.querySelectorAll('.acted-badge')).toHaveLength(1);
    });
  });

  describe('states', () => {
    const campaignStates = [
      { id: 's1', name: 'Stunned', icon: 'stunned', hasDuration: true, mayAct: false },
      { id: 's2', name: 'Prone', icon: 'prone', hasDuration: true, mayAct: true },
    ];
    const tokens = () => [
      token('1', 'Pip', 'PC', {
        states: [
          { stateId: 's2', turnsLeft: null },
          { stateId: 's1', turnsLeft: 1 },
        ],
      }),
      token('2', 'Orc', 'NPC'),
    ];

    it('shows the states a token is in after its name, in the campaign order', () => {
      const { root } = setup(tokens(), { statesEnabled: true, campaignStates });
      const shown = root.querySelectorAll('.states');
      expect(shown).toHaveLength(1);
      expect(shown[0].getAttribute('aria-label')).toBe('Stunned (1 turn left), Prone');
      expect(shown[0].querySelectorAll('app-icon')).toHaveLength(2);
    });

    it('lists the states when the pointer is on the row', () => {
      const { fixture, root } = setup(tokens(), { statesEnabled: true, campaignStates });
      const icons = root.querySelector('.states')!.closest('[role=listitem]')!;
      icons.dispatchEvent(new MouseEvent('mouseenter'));
      fixture.detectChanges();
      const tip = root.querySelector('app-states-tip [role=tooltip]')!;
      expect(tip.querySelector('.label')?.textContent?.trim()).toBe('Pip');
      const rows = [...tip.querySelectorAll('li')].map((li) => [
        li.querySelector('.name')?.textContent?.trim(),
        li.querySelector('.left')?.textContent?.trim() ?? null,
      ]);
      expect(rows).toEqual([
        ['Stunned', '1 turn left'],
        ['Prone', null],
      ]);

      icons.dispatchEvent(new MouseEvent('mouseleave'));
      fixture.detectChanges();
      expect(root.querySelector('app-states-tip')).toBeNull();
    });

    it('leaves out the turns left when the viewer is not told them', () => {
      const { fixture, root } = setup(tokens(), {
        statesEnabled: true,
        campaignStates,
        showStateTurns: false,
      });
      const icons = root.querySelector('.states')!;
      expect(icons.getAttribute('aria-label')).toBe('Stunned, Prone');
      icons.closest('[role=listitem]')!.dispatchEvent(new MouseEvent('mouseenter'));
      fixture.detectChanges();
      expect(root.querySelector('app-states-tip .left')).toBeNull();
    });

    it('shows no states while the map does not track them', () => {
      const { root } = setup(tokens(), { campaignStates });
      expect(root.querySelector('.states')).toBeNull();
    });
  });

  describe('wounds', () => {
    const wounded = () => [
      token('1', 'Pip', 'PC', {
        wounds: [
          { name: 'Total HP', down: false, currentHp: null, maxHp: null },
          { name: 'Left arm', down: true, currentHp: null, maxHp: null },
        ],
      }),
      token('2', 'Orc', 'NPC', {
        wounds: [{ name: 'Head', down: false, currentHp: 2, maxHp: 5 }],
      }),
      token('3', 'Ada', 'PC'),
    ];

    it('marks wounded tokens, with a full blood drop when a location is disabled', () => {
      const { root } = setup(wounded(), { woundsShown: true });
      const marks = [...root.querySelectorAll('.wounds')];
      expect(marks.map((m) => m.getAttribute('aria-label'))).toEqual([
        'Wounds: Total HP, Left arm (disabled)',
        'Wounds: Head',
      ]);
      expect(marks.map((m) => m.classList.contains('down'))).toEqual([true, false]);
      const filled = (el: Element) =>
        el.querySelector('path')?.getAttribute('fill') === 'currentColor';
      expect(marks.map(filled)).toEqual([true, false]);
    });

    it('lists the wounds when the pointer is on the row, with HP when the viewer is told them', () => {
      const { fixture, root } = setup(wounded(), { woundsShown: true });
      const rows = (mark: Element) => {
        mark.closest('[role=listitem]')!.dispatchEvent(new MouseEvent('mouseenter'));
        fixture.detectChanges();
        return [...root.querySelectorAll('app-states-tip li')].map((li) => [
          li.querySelector('.name')?.textContent?.trim(),
          li.querySelector('.left')?.textContent?.trim(),
        ]);
      };
      const [pip, orc] = [...root.querySelectorAll('.wounds')];
      expect(rows(pip)).toEqual([
        ['Total HP', 'Wounded'],
        ['Left arm', 'Disabled'],
      ]);
      const icons = [...root.querySelectorAll('app-states-tip li path')];
      expect(icons.map((p) => p.getAttribute('fill'))).toEqual([null, 'currentColor']);
      expect(rows(orc)).toEqual([['Head', '2/5 HP']]);
    });

    it('fills the blood drop in the popover by how much HP each location has lost', () => {
      const wound = (name: string, level: Wound['level']) => ({
        name,
        down: level === 'DOWN',
        currentHp: null,
        maxHp: null,
        level,
      });
      const { fixture, root } = setup(
        [
          token('1', 'Pip', 'PC', {
            wounds: [
              wound('Total HP', 'LIGHT'),
              wound('Chest', 'WOUNDED'),
              wound('Head', 'HEAVY'),
              wound('Left arm', 'DOWN'),
            ],
          }),
        ],
        { woundsShown: true },
      );
      root
        .querySelector('.wounds')!
        .closest('[role=listitem]')!
        .dispatchEvent(new MouseEvent('mouseenter'));
      fixture.detectChanges();
      const rows = [...root.querySelectorAll('app-states-tip .wounds li')];
      expect(rows.map((li) => li.querySelector('.left')?.textContent?.trim())).toEqual([
        'Wounded',
        'Wounded',
        'Heavily wounded',
        'Disabled',
      ]);
      expect(rows.map((li) => li.querySelectorAll('path[fill=currentColor]').length)).toEqual([
        0, 1, 1, 1,
      ]);
      const fills = rows.map(
        (li) => li.querySelector('path[fill=currentColor]')?.getAttribute('d') ?? null,
      );
      expect(new Set(fills.slice(1)).size).toBe(3);
    });

    it('shows no wounds while the campaign does not track hit points', () => {
      const { root } = setup(wounded());
      expect(root.querySelector('.wounds')).toBeNull();
    });

    it('lists the weapons on under the name, set off from the wounds by a line', () => {
      const { fixture, root } = setup(
        [
          token('1', 'Pip', 'PC', {
            weapons: [
              { name: 'Sword', damage: '1D8', durability: 9, durabilityMax: 12 },
              { name: 'Bow', damage: null, durability: null, durabilityMax: null },
            ],
            wounds: [{ name: 'Head', down: false, currentHp: null, maxHp: null }],
          }),
        ],
        { woundsShown: true },
      );
      root.querySelector('[role=listitem]')!.dispatchEvent(new MouseEvent('mouseenter'));
      fixture.detectChanges();
      const tip = root.querySelector('app-states-tip [role=tooltip]')!;
      expect(
        [...tip.children].map((c) => c.className.replace('plain-list ', '').split(' ')[0]),
      ).toEqual(['label', 'owner', 'weapons', 'wounds']);
      expect(
        [...tip.querySelectorAll('.weapons li')].map((li) => [
          li.querySelector('.name')?.textContent?.trim(),
          li.querySelector('.left')?.textContent?.trim() ?? null,
        ]),
      ).toEqual([
        ['Sword', '1D8 (9/12)'],
        ['Bow', null],
      ]);
      expect(tip.querySelector('.wounds')!.classList.contains('after')).toBe(true);
    });
  });

  describe('stat/skill search', () => {
    const stats: CampaignStat[] = [
      { id: 'sty', name: 'Styrka', abbreviation: 'STY' },
      { id: 'smi', name: 'Smidighet', abbreviation: 'SMI' },
    ];
    const sheet = (
      characterId: string,
      values: Record<string, number>,
      skills: Record<string, number> = {},
    ): CharacterSheet => ({
      characterId,
      tokenIds: [characterId],
      stats: Object.entries(values).map(([statId, value]) => ({ statId, value })),
      skills: Object.entries(skills).map(([name, value]) => ({ name, value })),
      total: null,
      locations: [],
    });
    const tokens = () => [
      token('pip', 'Pip', 'PC', { ownerParticipantId: 'alice' }),
      token('orc', 'Orc', 'NPC'),
      token('rat', 'Rat', 'NPC'),
    ];
    const sheets = [
      sheet('pip', { sty: 12, smi: 15 }, { Svärd: 60, Svärdsmästare: 30 }),
      sheet('orc', { sty: 0 }),
    ];
    const search = (root: HTMLElement) =>
      root.querySelector(
        '[aria-label="Show a stat, skill or resource"]',
      ) as HTMLInputElement | null;
    const type = (fixture: ReturnType<typeof setup>['fixture'], text: string) => {
      const input = search(fixture.nativeElement)!;
      input.value = text;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    const values = (root: HTMLElement) =>
      [...root.querySelectorAll('.row')].map(
        (r) => r.querySelector('.stat-value')?.textContent?.trim() ?? null,
      );

    it('is offered to the GM once the map has PCs/NPCs, saying what it does', () => {
      expect(search(setup([], { isGm: true, campaignStats: stats, sheets }).root)).toBeNull();
      const field = search(setup(tokens(), { isGm: true, campaignStats: stats, sheets }).root);
      expect(field?.getAttribute('placeholder')).toBe('Show a stat, skill or resource');
    });

    it('completes stat and skill names', () => {
      const { root } = setup(tokens(), { isGm: true, campaignStats: stats, sheets });
      expect(
        [...root.querySelectorAll('datalist option')].map((o) => o.getAttribute('value')),
      ).toEqual(['Styrka (STY)', 'Smidighet (SMI)', 'Svärd', 'Svärdsmästare']);
    });

    it('shows the value instead of the swatch once one stat matches, keeping it where there is none', () => {
      const { fixture, root } = setup(tokens(), { isGm: true, campaignStats: stats, sheets });
      type(fixture, 's');
      expect(values(root)).toEqual([null, null, null]);
      expect(root.querySelector('.search-hint')?.textContent).toContain('4 matches');
      type(fixture, 'sty');
      // Pip (PC) first, then Orc and Rat
      expect(values(root)).toEqual(['12', '0', null]);
      expect(root.querySelectorAll('.swatch').length).toBe(1);
      type(fixture, 'Styrka (STY)');
      expect(values(root)).toEqual(['12', '0', null]);
    });

    it('prefers a skill named exactly over longer ones', () => {
      const { fixture, root } = setup(tokens(), { isGm: true, campaignStats: stats, sheets });
      type(fixture, 'svärd');
      expect(values(root)).toEqual(['60', null, null]);
      type(fixture, 'mäst');
      expect(values(root)).toEqual(['30', null, null]);
    });

    it('rolls a shown skill or stat from the sheet of the PC/NPC whose value is clicked', () => {
      const { fixture, root } = setup(tokens(), { isGm: true, campaignStats: stats, sheets });
      const actions = providedBoardActions();
      const value = (name: string) =>
        [...root.querySelectorAll('.row')]
          .find((r) => r.querySelector('.name')?.textContent === name)!
          .querySelector('button.stat-value') as HTMLButtonElement;
      type(fixture, 'svärd');
      expect(value('Pip').getAttribute('aria-label')).toBe('Roll Svärd for Pip');
      expect(value('Pip').title).toBe('Roll Svärd (60)');
      value('Pip').click();
      expect(actions.sheetRoll).toHaveBeenLastCalledWith('pip', 'SKILL', 'Svärd');
      // Rolling is not selecting: the value stands outside the row's pick button.
      expect(value('Pip').closest('.pick')).toBeNull();
      expect(actions.pickToken).not.toHaveBeenCalled();

      type(fixture, 'sty');
      expect(value('Orc').title).toBe('Roll Styrka (0)');
      value('Orc').click();
      expect(actions.sheetRoll).toHaveBeenLastCalledWith('orc', 'STAT', 'sty');
    });

    it('lets a player roll the shown value of their own PC', () => {
      const { fixture, root } = setup(tokens(), { selfId: 'alice', campaignStats: stats, sheets });
      type(fixture, 'Svärd');
      const value = root.querySelector('button.stat-value') as HTMLButtonElement;
      value.click();
      expect(providedBoardActions().sheetRoll).toHaveBeenLastCalledWith('pip', 'SKILL', 'Svärd');
      expect(clicksWhileHeld(value)).toBe(false);
    });

    it('opens the ring of difficulties on a right-click (or Shift+click) on a shown value', () => {
      const rings = {
        offered: signal(true),
        openFor: vi.fn((_request: unknown) => rings.offered()),
      };
      TestBed.overrideProvider(DifficultyRings, { useValue: rings });
      const { fixture, root } = setup(tokens(), { isGm: true, campaignStats: stats, sheets });
      const value = () => root.querySelector<HTMLButtonElement>('button.stat-value')!;
      type(fixture, 'sty');
      expect(value().title).toBe('Roll Styrka (12); right-click to choose how hard');

      const menu = new MouseEvent('contextmenu', { cancelable: true, clientX: 5, clientY: 6 });
      value().dispatchEvent(menu);
      expect(menu.defaultPrevented).toBe(true);
      type(fixture, 'svärd');
      value().dispatchEvent(new MouseEvent('click', { shiftKey: true, clientX: 7, clientY: 8 }));

      expect(rings.openFor.mock.calls.map(([r]) => r)).toEqual([
        { tokenId: 'pip', kind: 'STAT', name: 'sty', label: 'Styrka', x: 5, y: 6 },
        { tokenId: 'pip', kind: 'SKILL', name: 'Svärd', label: 'Svärd', x: 7, y: 8 },
      ]);
      expect(providedBoardActions().sheetRoll).not.toHaveBeenCalled();

      // Without a choice to make, a Shift+click or a right-click rolls, and the browser's menu stays shut.
      rings.offered.set(false);
      fixture.detectChanges();
      expect(value().title).toBe('Roll Svärd (60)');
      value().dispatchEvent(new MouseEvent('click', { shiftKey: true }));
      expect(providedBoardActions().sheetRoll).toHaveBeenLastCalledWith('pip', 'SKILL', 'Svärd');
      const plain = new MouseEvent('contextmenu', { cancelable: true });
      value().dispatchEvent(plain);
      expect(plain.defaultPrevented).toBe(true);
      expect(providedBoardActions().sheetRoll).toHaveBeenCalledTimes(2);
    });

    it('shows a player only the values of their own PCs', () => {
      const { fixture, root } = setup(tokens(), {
        selfId: 'alice',
        campaignStats: stats,
        sheets,
      });
      type(fixture, 'STY');
      expect(values(root)).toEqual(['12', null, null]);
      expect([...root.querySelectorAll('datalist option')].length).toBe(4);
    });

    it('is not offered to a player without a PC on the map', () => {
      const { root } = setup(tokens(), { selfId: 'bob', campaignStats: stats, sheets });
      expect(search(root)).toBeNull();
    });

    it('asks for the sheets when focused and while searching', () => {
      const { fixture, root } = setup(tokens(), { isGm: true, campaignStats: stats });
      const wanted: (readonly string[])[] = [];
      providedBoardActions().ensureSheets.mockImplementation(async (ids) => void wanted.push(ids));
      search(root)!.dispatchEvent(new Event('focus'));
      expect(wanted).toEqual([['pip', 'orc', 'rat']]);
      type(fixture, 'sty');
      fixture.componentRef.setInput('tokens', [...tokens(), token('new', 'New', 'NPC')]);
      fixture.detectChanges();
      expect(wanted.at(-1)).toEqual(['pip', 'orc', 'rat', 'new']);
    });

    describe('experience', () => {
      const xpSheets = () => [
        sheet('pip', { sty: 12 }, { Svärd: 60 }),
        sheet('orc', { sty: 0 }, { Svärd: 40 }),
        sheet('rat', { sty: 3 }),
      ];
      const steppers = (root: HTMLElement) =>
        [...root.querySelectorAll('.row')].map(
          (r) => r.querySelector('app-stepper.xp .count')?.textContent?.trim() ?? null,
        );
      const more = (root: HTMLElement, label: string) =>
        root.querySelector(
          `[aria-label="More held experience in Svärd for ${label}"]`,
        ) as HTMLButtonElement;
      const less = (root: HTMLElement, label: string) =>
        root.querySelector(
          `[aria-label="Less held experience in Svärd for ${label}"]`,
        ) as HTMLButtonElement;

      it('is not offered without tracking, or for a stat', () => {
        const { fixture, root } = setup(tokens(), {
          isGm: true,
          campaignStats: stats,
          sheets: xpSheets(),
        });
        type(fixture, 'Svärd');
        expect(steppers(root)).toEqual([null, null, null]);
        fixture.componentRef.setInput('trackExperience', true);
        type(fixture, 'sty');
        expect(steppers(root)).toEqual([null, null, null]);
      });

      it('counts what was added since the skill was chosen, on the rows with it, never below 0', () => {
        const { fixture, root } = setup(tokens(), {
          isGm: true,
          campaignStats: stats,
          sheets: xpSheets(),
          trackExperience: true,
        });
        const added: { tokenId: string; skill: string; add: number }[] = [];
        providedBoardActions().addExperience.mockImplementation(
          async (tokenId, skill, add) => void added.push({ tokenId, skill, add }),
        );
        type(fixture, 'svärd');
        expect(steppers(root)).toEqual(['0', '0', null]);
        expect(root.querySelector('.row app-stepper')?.textContent).not.toContain('Svärd');
        expect(less(root, 'Pip').disabled).toBe(true);

        more(root, 'Pip').click();
        fixture.detectChanges();
        more(root, 'Pip').click();
        fixture.detectChanges();
        less(root, 'Pip').click();
        fixture.detectChanges();
        expect(steppers(root)).toEqual(['1', '0', null]);
        expect(added).toEqual([
          { tokenId: 'pip', skill: 'Svärd', add: 1 },
          { tokenId: 'pip', skill: 'Svärd', add: 1 },
          { tokenId: 'pip', skill: 'Svärd', add: -1 },
        ]);

        type(fixture, '');
        expect(steppers(root)).toEqual([null, null, null]);
        type(fixture, 'Svärd');
        expect(steppers(root)).toEqual(['0', '0', null]);
      });

      it('keeps the skill shown and what was added in it for a list made later', () => {
        const inputs = {
          isGm: true,
          selfId: 'gm',
          campaignStats: stats,
          sheets: xpSheets(),
          trackExperience: true,
        };
        const first = setup(tokens(), inputs);
        type(first.fixture, 'svärd');
        more(first.root, 'Pip').click();
        first.fixture.destroy();

        const again = setup(tokens(), inputs);
        expect(search(again.root)!.value).toBe('svärd');
        expect(steppers(again.root)).toEqual(['1', '0', null]);
        expect(less(again.root, 'Pip').disabled).toBe(false);
        // The sheets are asked for without a press in the field.
        expect(providedBoardActions().ensureSheets).toHaveBeenLastCalledWith(['pip', 'orc', 'rat']);

        type(again.fixture, 'sty');
        type(again.fixture, 'svärd');
        expect(steppers(again.root)).toEqual(['0', '0', null]);
      });

      it('counts from 0 in another skill that comes to match when the sheets change', () => {
        const { fixture, root } = setup(tokens(), {
          isGm: true,
          campaignStats: stats,
          sheets: xpSheets(),
          trackExperience: true,
        });
        type(fixture, 'sv');
        more(root, 'Pip').click();
        fixture.detectChanges();
        expect(steppers(root)).toEqual(['1', '0', null]);

        fixture.componentRef.setInput('sheets', [sheet('pip', { sty: 12 }, { Svep: 20 })]);
        fixture.detectChanges();
        expect(steppers(root)).toEqual(['0', null, null]);
      });

      it('gives a player plain experience on their own PCs, the GM held experience', () => {
        const player = setup(tokens(), {
          selfId: 'alice',
          campaignStats: stats,
          sheets: xpSheets(),
          trackExperience: true,
        });
        type(player.fixture, 'Svärd');
        expect(steppers(player.root)).toEqual(['0', null, null]);
        expect(
          player.root.querySelector('[aria-label="More experience in Svärd for Pip"]'),
        ).not.toBeNull();
        expect(player.root.querySelector('.xp.accent')).toBeNull();
        TestBed.resetTestingModule();
        provideBoardActions();
        const gm = setup(tokens(), {
          isGm: true,
          campaignStats: stats,
          sheets: xpSheets(),
          trackExperience: true,
        });
        type(gm.fixture, 'Svärd');
        expect(gm.root.querySelectorAll('.xp.accent').length).toBe(2);
      });
    });
  });

  describe('resources', () => {
    const resource = (id: string, name: string, extra: Partial<Resource> = {}): Resource => ({
      id,
      name,
      max: 3,
      formula: null,
      ownMax: false,
      pcsOnly: false,
      rest: null,
      restEmpties: false,
      everyone: false,
      ...extra,
    });
    const resources = [
      resource('mp', 'Magic points', { max: 12, rest: 'Rest' }),
      resource('b', 'Bennies', { everyone: true }),
    ];
    const pip = (current = 2) =>
      token('pip', 'Pip', 'PC', {
        ownerParticipantId: 'alice',
        resources: [{ id: 'b', name: 'Bennies', current, max: 3 }],
      });
    const brom = token('brom', 'Brom', 'PC', {
      ownerParticipantId: 'bob',
      resources: [{ id: 'b', name: 'Bennies', current: 4, max: 3 }],
    });
    const sheets: CharacterSheet[] = [
      {
        characterId: 'pip',
        tokenIds: ['pip'],
        stats: [],
        skills: [],
        total: null,
        locations: [],
        resources: [
          { id: 'mp', name: 'Magic points', current: 5, max: 12 },
          { id: 'b', name: 'Bennies', current: 2, max: 3 },
        ],
      },
    ];
    let change: ReturnType<typeof vi.fn>;
    beforeEach(() => {
      change = vi.fn(async () => undefined);
      TestBed.overrideProvider(ResourceChanges, { useValue: { change } });
      TestBed.overrideProvider(SheetCommands, {
        useValue: { rest: vi.fn(), undoRest: vi.fn() },
      });
    });
    const pills = (root: HTMLElement) =>
      [...root.querySelectorAll('.row')].map((r) =>
        [...r.querySelectorAll('.shared .pill-text')].map((p) => p.textContent?.trim()),
      );
    const type = (fixture: ReturnType<typeof setup>['fixture'], text: string) => {
      const input = fixture.nativeElement.querySelector(
        '[aria-label="Show a stat, skill or resource"]',
      ) as HTMLInputElement;
      input.value = text;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };

    it('shows the resources everyone sees under each PC, with − and + for its player and the GM only', () => {
      const { root } = setup([pip(), brom], { selfId: 'alice', resources });
      // Brom first, by name; his Bennies are more than the maximum the GM gave
      expect(pills(root)).toEqual([['Bennies 4/3'], ['Bennies 2/3']]);
      expect(root.querySelector('.row .pill.over')).not.toBeNull();
      expect(root.querySelector('[aria-label="More Bennies for Brom"]')).toBeNull();
      const more = root.querySelector('[aria-label="More Bennies for Pip"]') as HTMLButtonElement;
      // a player stops at the maximum
      expect(
        setup([pip(3)], { selfId: 'alice', resources }).root.querySelector<HTMLButtonElement>(
          '[aria-label="More Bennies for Pip"]',
        )!.disabled,
      ).toBe(true);

      more.click();
      expect(change).toHaveBeenCalledWith('pip', 'Pip', pip().resources![0], { add: 1 });

      const gm = setup([pip(), brom], { isGm: true, resources });
      (gm.root.querySelector('[aria-label="Less Bennies for Brom"]') as HTMLButtonElement).click();
      expect(change).toHaveBeenLastCalledWith('brom', 'Brom', brom.resources![0], { add: -1 });
    });

    it('offers the search without stats, and shows a resource found as 3/12 with − and +', () => {
      const { fixture, root } = setup([pip(), brom], { selfId: 'alice', resources, sheets });
      expect(
        [...root.querySelectorAll('datalist option')].map((o) => o.getAttribute('value')),
      ).toEqual(['Magic points', 'Bennies']);
      type(fixture, 'magic');
      const amounts = [...root.querySelectorAll('.row app-stepper.amount .count')].map((c) =>
        c.textContent?.trim(),
      );
      expect(amounts).toEqual(['5/12']);
      expect(root.querySelector('.stat-value')).toBeNull();
      (root.querySelector('[aria-label="Less Magic points for Pip"]') as HTMLButtonElement).click();
      expect(change).toHaveBeenCalledWith('pip', 'Pip', sheets[0].resources![0], { add: -1 });

      // A resource everyone sees, when shown, is not shown twice on its PC's row
      type(fixture, 'Bennies');
      expect(pills(root)).toEqual([['Bennies 4/3'], []]);
      expect(root.querySelectorAll('app-stepper.amount')).toHaveLength(1);
      expect(root.querySelector('.search-hint')?.textContent).toContain('Showing Bennies');
    });

    it('offers the GM Rest in the turn bar while a rest brings something back, but not in a fight', () => {
      const rests = [{ name: 'Rest', heals: false }];
      const rest = (inputs: Record<string, unknown>) =>
        setup([pip(), brom], {
          isGm: true,
          resources,
          rests,
          mapId: 'm1',
          ...inputs,
        }).root.querySelector('app-rest-button button') as HTMLButtonElement | null;

      expect(rest({})?.textContent?.trim()).toBe('Rest');
      expect(rest({})?.title).toBe('Rest for Brom, Pip: Magic points');
      expect(rest({ turnsEnabled: true })).not.toBeNull();
      expect(rest({ isGm: false })).toBeNull();
      expect(rest({ resources: [resources[1]] })).toBeNull();
      expect(rest({ combat: { entries: [], current: 0 } })).toBeNull();
    });
  });

  it('offers a sheet file chosen with the Import button', () => {
    const { fixture, button } = setup([], { newTypes: ['PC', 'NPC'] });
    const files: File[] = [];
    fixture.componentInstance.importFile.subscribe((f) => files.push(f));
    const input = fixture.nativeElement.querySelector('input[type=file]') as HTMLInputElement;
    expect(button('Import from sheet file')).not.toBeNull();
    const file = new File(['name: Pip'], 'pip.yaml');
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
    expect(files).toEqual([file]);
  });
});
