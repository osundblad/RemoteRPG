import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BoardState } from '../../core/board-state';
import { MapInfo, MapObject, MapState, Roll, SessionInfo, Token } from '../../core/models';
import { PendingNewOnMap } from '../../core/pending-new-on-map';
import { SelectionFollow, SettingsService } from '../../core/settings.service';
import { provideBoardActions, providedBoardActions } from '../../../testing/board-actions';
import { mapObject } from '../../../testing/pixi-board';
import { SidePanel, sideSectionsFor } from './side-panel';

const board = {
  participants: [],
  settings: { playersMoveAnyPc: false, playersAddTokens: false, playersDraw: false },
  stats: [],
  hitPoints: { enabled: false, totalHpUsed: true, hitLocationsUsed: true, die: 20, locations: [] },
} as unknown as BoardState;

function me(role: 'GM' | 'PLAYER'): SessionInfo {
  return {
    sessionId: 's',
    sessionName: 'Campaign',
    joinCode: null,
    participantId: 'p',
    displayName: 'Ada',
    role,
    rejoinKey: 'k',
  };
}

/** A map with one object on it, so that a player has the Objects section. */
const withObject = { id: 'm', tokens: [], objects: [{ id: 'o' }] } as unknown as MapState;

function setup(role: 'GM' | 'PLAYER', map: MapState | null = null) {
  const fixture = TestBed.createComponent(SidePanel);
  fixture.componentRef.setInput('board', board);
  fixture.componentRef.setInput('map', map);
  fixture.componentRef.setInput('me', me(role));
  fixture.componentRef.setInput('selectedToken', null);
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const shownOrder = () =>
    [...root.querySelectorAll('app-section-strip button')].map((b) =>
      b.getAttribute('aria-label')!.replace(/ section$/, ''),
    );
  const nudge = (section: string, key: 'ArrowUp' | 'ArrowDown') => {
    root
      .querySelector(`[aria-label="${section} section"]`)!
      .dispatchEvent(new KeyboardEvent('keydown', { key, altKey: true }));
    fixture.detectChanges();
  };
  return { fixture, root, shownOrder, nudge };
}

/** The title of the section shown, or null while the panel is hidden; pinned Dice below it does not count. */
const shownTitle = (root: HTMLElement) =>
  root.querySelector('.content:not(.dock) .title')?.textContent?.trim() ?? null;

const clickStrip = (fixture: { detectChanges(): void }, root: HTMLElement, section: string) => {
  root
    .querySelector<HTMLButtonElement>(`app-section-strip [aria-label="${section} section"]`)!
    .click();
  fixture.detectChanges();
};

const section_PCNPC = 'PCs/NPCs';
const section_Objects = 'Objects';
const section_Map = 'Map';
const section_People = 'People';
const section_Dice = 'Dice';

/** These tests start unpinned; the default (pinned) has its own test. */
beforeEach(() => localStorage.setItem('rrpg.dicePinned', 'false'));
/** The panels in the sections act through the board page's BoardActions; this one records what they asked. */
beforeEach(() => provideBoardActions());

describe('SidePanel section order', () => {
  afterEach(() => localStorage.clear());

  it('lets the page read its section dock before the inputs are set', () => {
    const fixture = TestBed.createComponent(SidePanel);
    expect(() => fixture.componentInstance.dock.open()).not.toThrow();
    expect(fixture.componentInstance.dock.sections()).not.toContain('Map');
  });

  it('has Objects for the GM while the campaign has the tool, and for a player while the map has objects', () => {
    expect(sideSectionsFor(true, true, 0)).toEqual(['Map', 'Tokens', 'Objects', 'Dice']);
    expect(sideSectionsFor(true, false, 3)).toEqual(['Map', 'Tokens', 'Dice']);
    expect(sideSectionsFor(false, true, 0)).toEqual(['Tokens', 'Dice']);
    expect(sideSectionsFor(false, false, 1)).toEqual(['Tokens', 'Objects', 'Dice']);
    expect(sideSectionsFor(true, true, 0, true)).toEqual(['Map', 'Sites', 'Tokens', 'Dice']);
    expect(sideSectionsFor(false, true, 0, true)).toEqual(['Sites', 'Tokens', 'Dice']);
  });

  it('leaves Objects out for the GM of a campaign without the tool', () => {
    const fixture = TestBed.createComponent(SidePanel);
    fixture.componentRef.setInput('board', {
      ...board,
      settings: { ...board.settings, tools: [] },
    });
    fixture.componentRef.setInput('me', me('GM'));
    fixture.componentRef.setInput('selectedToken', null);
    fixture.detectChanges();
    const labels = [
      ...(fixture.nativeElement as HTMLElement).querySelectorAll('app-section-strip button'),
    ].map((b) => b.getAttribute('aria-label'));
    expect(labels).toEqual(['Map section', 'PCs/NPCs section', 'Dice section']);
  });

  it('starts in the default order and remembers the order chosen', () => {
    const gm = setup('GM');
    expect(gm.shownOrder()).toEqual([section_Map, section_PCNPC, section_Objects, section_Dice]);
    gm.nudge(section_PCNPC, 'ArrowUp');
    gm.nudge(section_PCNPC, 'ArrowUp');
    gm.nudge(section_PCNPC, 'ArrowUp'); // already first
    expect(gm.shownOrder()).toEqual([section_PCNPC, section_Map, section_Objects, section_Dice]);

    expect(setup('GM').shownOrder()).toEqual([
      section_PCNPC,
      section_Map,
      section_Objects,
      section_Dice,
    ]);
  });

  it('has no People section: who is in the game is behind the People button in the top bar', () => {
    localStorage.setItem('rrpg.sidePanelSection', 'People');
    const gm = setup('GM');
    expect(gm.shownOrder()).not.toContain(section_People);
    expect(shownTitle(gm.root)).toBe(section_PCNPC);
  });

  it('keeps the GM-only sections where they were when a player reorders on the same browser', () => {
    setup('GM').nudge(section_Map, 'ArrowUp');
    const player = setup('PLAYER', withObject);
    expect(player.shownOrder()).toEqual([section_PCNPC, section_Objects, section_Dice]);
    player.nudge(section_Objects, 'ArrowUp');
    expect(player.shownOrder()).toEqual([section_Objects, section_PCNPC, section_Dice]);
    expect(setup('GM').shownOrder()).toEqual([
      section_Map,
      section_Objects,
      section_PCNPC,
      section_Dice,
    ]);
  });

  it('ignores plain arrow keys, which only move the focus', () => {
    const gm = setup('GM');
    gm.root
      .querySelector(`[aria-label="${section_Map} section"]`)!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
    gm.fixture.detectChanges();
    expect(gm.shownOrder()[0]).toBe(section_Map);
  });
});

describe('SidePanel sections', () => {
  afterEach(() => localStorage.clear());

  it('shows PCs/NPCs first, swaps sections from the strip and hides when the shown icon is clicked', () => {
    const { fixture, root } = setup('GM');
    const pressed = () =>
      [...root.querySelectorAll('app-section-strip [aria-pressed=true]')].map((b) =>
        b.getAttribute('aria-label'),
      );
    expect(shownTitle(root)).toBe(section_PCNPC);
    expect(pressed()).toEqual(['PCs/NPCs section']);

    clickStrip(fixture, root, section_Map);
    expect(shownTitle(root)).toBe(section_Map);
    expect(pressed()).toEqual(['Map section']);

    clickStrip(fixture, root, section_Map);
    expect(shownTitle(root)).toBeNull();
    expect(pressed()).toEqual([]);
    expect(root.classList).toContain('collapsed');
    expect(shownTitle(setup('GM').root)).toBeNull();

    clickStrip(fixture, root, section_Map);
    expect(root.classList).not.toContain('collapsed');
    expect(shownTitle(setup('GM').root)).toBe(section_Map);
  });

  it('leaves stairs that show nothing of themselves out of the players’ objects', () => {
    const bare = mapObject({ id: 'o', name: 'Stairs', color: '#00000000', stairs: { up: {} } });
    const map = { ...withObject, objects: [bare] } as MapState;

    expect(setup('PLAYER', map).shownOrder()).not.toContain(section_Objects);
    expect(
      setup('PLAYER', { ...map, objects: [{ ...bare, color: '#808080' }] }).shownOrder(),
    ).toContain(section_Objects);
    const gm = setup('GM', map);
    clickStrip(gm.fixture, gm.root, section_Objects);
    expect(gm.root.textContent).toContain('Stairs');
  });

  it('keeps the filter of NPCs while another section is shown', () => {
    const { fixture, root } = setup('GM');
    const npc = (id: string, label: string, revealed: boolean) =>
      ({
        id,
        type: 'NPC',
        label,
        revealed,
        states: [],
        wounds: [],
        color: '#ff0000',
      }) as unknown as Token;
    fixture.componentRef.setInput('map', {
      id: 'm',
      tokens: [npc('1', 'Orc', true), npc('2', 'Spy', false)],
      objects: [],
    } as unknown as MapState);
    fixture.detectChanges();
    const names = () =>
      [...root.querySelectorAll('app-token-list .name')].map((n) => n.textContent?.trim());
    root.querySelector<HTMLInputElement>('[aria-label="Only NPCs visible to players"]')!.click();
    fixture.detectChanges();
    expect(names()).toEqual(['Orc']);

    clickStrip(fixture, root, section_Objects);
    expect(names()).toEqual([]);
    clickStrip(fixture, root, section_PCNPC);
    expect(names()).toEqual(['Orc']);
  });

  it('gives everybody a Dice section that passes rolls on', () => {
    const { fixture, root } = setup('PLAYER');
    const rolls: { notation: string; hidden: boolean; forPcs: boolean }[] = [];
    providedBoardActions().roll.mockImplementation((notation, hidden, forPcs) =>
      rolls.push({ notation, hidden, forPcs }),
    );
    clickStrip(fixture, root, section_Dice);
    expect(shownTitle(root)).toBe(section_Dice);

    root
      .querySelector<HTMLButtonElement>('app-dice-panel [aria-label="Quick dice"] button')!
      .click();
    expect(rolls).toEqual([{ notation: 'd4', hidden: false, forPcs: false }]);
  });

  it('asks for Past sessions from the Dice heading', () => {
    const { fixture, root } = setup('PLAYER');
    let asked = 0;
    fixture.componentInstance.pastSessionsRequested.subscribe(() => asked++);
    clickStrip(fixture, root, section_Dice);

    const book = root.querySelector<HTMLButtonElement>('button[aria-label="Past sessions"]')!;
    expect(book.title).toBe('Past sessions: their rolls, fights and recaps');
    book.click();
    expect(asked).toBe(1);
  });

  it('asks for Past sessions from the pinned Dice heading too', () => {
    localStorage.setItem('rrpg.dicePinned', 'true');
    const { fixture, root } = setup('PLAYER');
    let asked = 0;
    fixture.componentInstance.pastSessionsRequested.subscribe(() => asked++);

    root.querySelector<HTMLButtonElement>('button[aria-label="Past sessions"]')!.click();

    expect(asked).toBe(1);
  });

  it('shows a player PCs/NPCs when the section remembered is one only the GM has', () => {
    const gm = setup('GM');
    clickStrip(gm.fixture, gm.root, section_Map);
    expect(shownTitle(setup('PLAYER').root)).toBe(section_PCNPC);
  });
});

describe('SidePanel new token form', () => {
  afterEach(() => localStorage.clear());

  it('is hidden until a New button is pressed, and pressing that button again or Cancel hides it', () => {
    const { fixture, root } = setup('GM');
    const button = (label: string) =>
      root.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
    const form = () => root.querySelector('app-add-token-panel');
    const press = (label: string) => {
      button(label).click();
      fixture.detectChanges();
    };

    expect(form()).toBeNull();
    press('New PC');
    expect(form()).not.toBeNull();
    expect(button('New PC').getAttribute('aria-pressed')).toBe('true');

    press('New NPC'); // another button switches the form instead of closing it
    expect(form()?.textContent).toContain('New NPC');
    expect(button('New PC').getAttribute('aria-pressed')).toBe('false');

    press('New NPC');
    expect(form()).toBeNull();
    expect(button('New NPC').getAttribute('aria-pressed')).toBe('false');
    press('New NPC');
    [...form()!.querySelectorAll('button')]
      .find((b) => b.textContent?.trim() === 'Cancel')!
      .click();
    fixture.detectChanges();
    expect(form()).toBeNull();
    expect(button('New NPC').getAttribute('aria-pressed')).toBe('false');
  });

  it('opens with a sheet handed over from a table project form', async () => {
    localStorage.setItem('rrpg.sidePanelSection', '');
    TestBed.inject(PendingNewOnMap).setSheet(
      new File(['type: NPC\nname: Grak\n'], 'orc.yaml', { type: 'text/yaml' }),
    );
    const { fixture, root } = setup('GM');
    await new Promise((resolve) => setTimeout(resolve, 20));
    fixture.detectChanges();

    expect(shownTitle(root)).toBe(section_PCNPC);
    expect(root.querySelector('app-add-token-panel')).not.toBeNull();
    const inputs = [...root.querySelectorAll<HTMLInputElement>('app-add-token-panel input')];
    expect(inputs.some((i) => i.value === 'Grak')).toBe(true);
    expect(TestBed.inject(PendingNewOnMap).takeSheet()).toBeNull();
    expect(setup('GM').root.querySelector('app-add-token-panel')).toBeNull();
  });

  it('opens the forms for what is handed over while it is shown, letting go of what is selected', async () => {
    const { fixture, root } = setup('GM');
    const pending = TestBed.inject(PendingNewOnMap);
    pending.setMade('OBJECT', 'type: Object\nname: Chest\n', 'chest.yaml');
    fixture.detectChanges();
    expect(shownTitle(root)).toBe('Objects');
    const name = () => root.querySelector<HTMLInputElement>('.content input[aria-label="Name"]');
    expect(name()?.value).toBe('Chest');
    expect(providedBoardActions().selectObject).toHaveBeenCalledWith(null);

    // Another one, with the form open
    pending.setMade('OBJECT', 'type: Object\nname: Well\n', 'well.yaml');
    fixture.detectChanges();
    expect(name()?.value).toBe('Well');

    pending.setMade('NPC', 'type: NPC\nname: Grak\n', 'orc.yaml');
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 20));
    fixture.detectChanges();
    expect(shownTitle(root)).toBe(section_PCNPC);
    expect(name()?.value).toBe('Grak');
    expect(providedBoardActions().pickToken).toHaveBeenCalledWith(null);
  });

  it('opens with an object handed over from a table project form', () => {
    localStorage.setItem('rrpg.sidePanelSection', '');
    const chest = {
      name: 'Oak chest',
      description: 'Locked',
      width: 2,
      height: 1,
      round: false,
      color: '#8b4513',
    };
    TestBed.inject(PendingNewOnMap).setObject(chest);
    const { root } = setup('GM');

    expect(shownTitle(root)).toBe('Objects');
    const form = root.querySelector('app-new-object-form')!;
    expect(form.querySelector<HTMLInputElement>('input[aria-label="Name"]')?.value).toBe(
      'Oak chest',
    );
    expect(form.querySelector('textarea')?.value).toBe('Locked');
    expect(TestBed.inject(PendingNewOnMap).hasObject()).toBe(false);
    // Only once
    expect(setup('GM').root.querySelector('app-new-object-form fieldset')).toBeNull();
  });
});

describe('SidePanel descriptions', () => {
  afterEach(() => localStorage.clear());

  const pc: Token = {
    id: 't1',
    type: 'PC',
    label: 'Pip',
    description: 'A **brave** halfling',
    x: 0,
    y: 0,
    color: '#ff0000',
    ownerParticipantId: 'p',
    imageId: null,
    visionRadius: 6,
    revealed: true,
    characterId: null,
    rotation: 0,
    acted: false,
    states: [],
    wounds: [],
  };
  const npc: Token = {
    ...pc,
    id: 't2',
    type: 'NPC',
    label: 'Orc',
    description: 'Smelly',
    ownerParticipantId: null,
  };
  const chest = {
    id: 'o1',
    name: 'Chest',
    description: 'Locked',
    imageId: null,
    x: 0,
    y: 0,
    width: 1,
    height: 1,
    rotation: 0,
    playersCanMove: false,
    locked: false,
    revealed: true,
    blocksVision: false,
    visionLimit: null,
    opacity: 1,
    round: false,
    stackOrder: 1,
    color: '#808080',
    overheadImageId: null,
  } satisfies MapObject;

  /** A side panel whose selection follows what it picks, like the board page's. */
  function withMap(role: 'GM' | 'PLAYER') {
    const fixture = TestBed.createComponent(SidePanel);
    const ref = fixture.componentRef;
    ref.setInput('board', board);
    ref.setInput('map', {
      tokens: [pc, npc],
      objects: [chest],
      fogEnabled: false,
    } as unknown as MapState);
    ref.setInput('me', me(role));
    ref.setInput('selectedToken', null);
    const actions = providedBoardActions();
    actions.pickToken.mockImplementation((t) => {
      ref.setInput('selectedToken', t);
      ref.setInput('selectedObject', null);
    });
    actions.selectObject.mockImplementation((id) => {
      ref.setInput('selectedObject', id === chest.id ? chest : null);
      ref.setInput('selectedToken', null);
    });
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const click = (label: string) => {
      root.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.click();
      fixture.detectChanges();
    };
    return { fixture, root, click };
  }

  /** A GM's panel showing Map (or hidden), with the board selecting Pip or the chest from outside. */
  function following(follow: SelectionFollow, hidden: boolean) {
    TestBed.inject(SettingsService).setSelectionFollow(follow);
    localStorage.setItem('rrpg.sidePanelSection', hidden ? '' : 'Map');
    const { fixture, root } = withMap('GM');
    const select = (what: 'Pip' | 'Chest') => {
      fixture.componentRef.setInput('selectedToken', what === 'Pip' ? pc : null);
      fixture.componentRef.setInput('selectedObject', what === 'Chest' ? chest : null);
      fixture.detectChanges();
    };
    return { root, select };
  }

  it('brings up the section of what is selected on the board, opening the panel by default', () => {
    const shown = following('open', false);
    shown.select('Pip');
    expect(shownTitle(shown.root)).toBe(section_PCNPC);
    shown.select('Chest');
    expect(shownTitle(shown.root)).toBe(section_Objects);

    const hidden = following('open', true);
    hidden.select('Chest');
    expect(shownTitle(hidden.root)).toBe(section_Objects);
  });

  it('can bring up the section only while the panel is open', () => {
    const shown = following('ifOpen', false);
    shown.select('Pip');
    expect(shownTitle(shown.root)).toBe(section_PCNPC);

    const hidden = following('ifOpen', true);
    hidden.select('Pip');
    expect(shownTitle(hidden.root)).toBeNull();
  });

  it('counts the panel as open while it shows only the pinned Dice', () => {
    localStorage.setItem('rrpg.dicePinned', 'true');
    const pinned = following('ifOpen', true);
    pinned.select('Pip');
    expect(shownTitle(pinned.root)).toBe(section_PCNPC);
  });

  it('can leave the panel as it is', () => {
    const shown = following('never', false);
    shown.select('Pip');
    expect(shownTitle(shown.root)).toBe(section_Map);

    const hidden = following('never', true);
    hidden.select('Chest');
    expect(shownTitle(hidden.root)).toBeNull();
  });

  it("shows a player any selected token's description, and the editor only for their own PC", () => {
    const { root, click } = withMap('PLAYER');
    click('Select Orc');
    expect(root.querySelector('app-selected-token-panel legend')?.textContent?.trim()).toBe(
      'Orc (NPC)',
    );
    expect(root.querySelector('app-selected-token-panel')?.textContent).toContain('Smelly');
    expect(root.querySelector('button[aria-label="Edit Orc"]')).toBeNull();

    click('Edit Pip');
    expect(root.querySelector('app-selected-token-panel legend')?.textContent?.trim()).toBe(
      'Edit Pip (PC)',
    );
    expect(root.querySelector('app-selected-token-panel input')).not.toBeNull();
    // The description is the character's, edited in its sheet, not on each map.
    expect(root.querySelector('app-selected-token-panel textarea')).toBeNull();

    click('Select Orc'); // selecting something else closes the editor
    expect(root.querySelector('.sheet-button')).toBeNull(); // not a sheet the player may see
    click('Select Pip');
    // The sheet has one home, the Sheet panel on the left; here the PC shows as any token does, with a button to it.
    expect(root.querySelector('app-character-sheet-panel')).toBeNull();
    expect(root.querySelector('app-selected-token-panel legend')?.textContent?.trim()).toBe(
      'Pip (PC)',
    );
  });

  it("opens a player's own PC's editor from the pencil on its card, and closes it with Done there", () => {
    const { fixture, root, click } = withMap('PLAYER');
    click('Select Orc');
    expect(root.querySelector('app-selected-token-panel .corner')).toBeNull();
    click('Select Pip');
    const legend = () => root.querySelector('app-selected-token-panel legend')?.textContent?.trim();
    expect(legend()).toBe('Pip (PC)');

    root.querySelector<HTMLButtonElement>('app-selected-token-panel button.corner')!.click();
    fixture.detectChanges();

    expect(legend()).toBe('Edit Pip (PC)');
    expect(
      root
        .querySelector('app-token-list button[aria-label="Edit Pip"]')
        ?.getAttribute('aria-pressed'),
    ).toBe('true');
    root.querySelector<HTMLButtonElement>('app-selected-token-panel button.corner')!.click();
    fixture.detectChanges();
    expect(legend()).toBe('Pip (PC)');
  });

  it('asks for the Sheet panel for a PC/NPC whose sheet the viewer may see', () => {
    const { root, click } = withMap('GM');
    let asked = 0;
    providedBoardActions().showSheet.mockImplementation(() => asked++);
    click('Select Orc');
    const button = root.querySelector<HTMLButtonElement>('.sheet-button')!;
    expect(button.textContent?.trim()).toBe('Sheet');

    button.click();

    expect(asked).toBe(1);
  });

  it('has no Sheet button, nor rolls from the list, in a campaign without sheets', () => {
    const { root, click, fixture } = withMap('GM');
    fixture.componentRef.setInput('board', {
      ...board,
      settings: { ...board.settings, tools: ['DRAW'] },
    });
    fixture.componentRef.setInput('sheets', [{ id: 'sheet' }]);
    fixture.detectChanges();
    click('Select Orc');
    expect(root.querySelector('.sheet-button')).toBeNull();
    expect(
      fixture.debugElement.query((d) => d.name === 'app-token-list').componentInstance.sheets(),
    ).toEqual([]);
  });

  it('lists the revealed objects for players and shows the selected one formatted', () => {
    const { fixture, root, click } = withMap('PLAYER');
    clickStrip(fixture, root, section_Objects);
    expect(root.querySelector('app-object-panel [role=listitem]')?.textContent).toContain('Chest');
    click('Select Chest');
    expect(root.querySelector('app-object-panel fieldset')?.textContent).toContain('Locked');
    expect(root.querySelector('app-object-panel textarea')).toBeNull();
  });

  it('opens the object editor for the GM from the edit button, and closes it with the button or Done', () => {
    const { fixture, root, click } = withMap('GM');
    clickStrip(fixture, root, section_Objects);
    click('Edit Chest');
    expect(root.querySelector('app-object-panel legend')?.textContent?.trim()).toBe('Edit Chest');
    click('Edit Chest');
    expect(root.querySelector('app-object-panel legend')?.textContent?.trim()).toBe('Chest');
    click('Edit Chest');
    [...root.querySelectorAll<HTMLButtonElement>('app-object-panel button')]
      .find((b) => b.textContent?.trim() === 'Done')!
      .click();
    fixture.detectChanges();
    expect(root.querySelector('app-object-panel legend')?.textContent?.trim()).toBe('Chest');
  });

  it("folds a pinned Dice while a PC's or an object's editor is open", () => {
    localStorage.setItem('rrpg.dicePinned', 'true');
    const { fixture, root, click } = withMap('GM');
    const diceFolded = () => root.querySelector('.content.dock')!.classList.contains('folded');

    click('Edit Pip');
    expect(diceFolded()).toBe(true);
    click('Edit Pip');
    expect(diceFolded()).toBe(false);

    clickStrip(fixture, root, section_Objects);
    click('Edit Chest');
    expect(diceFolded()).toBe(true);
    click('Edit Chest');
    expect(diceFolded()).toBe(false);
  });
});

describe('SidePanel new rolls', () => {
  afterEach(() => localStorage.clear());

  const roll = (id: string, participantId = 'other'): Roll => ({
    id,
    participantId,
    name: participantId,
    notation: 'd20',
    results: [{ parts: [], total: 7 }],
    hidden: false,
    at: '2026-01-01T00:00:00Z',
  });
  const badge = (root: HTMLElement) =>
    root.querySelector('[aria-label="Dice section"] .badge')?.textContent?.trim() ?? null;

  it("counts the others' rolls since the Dice section was last shown on its icon", () => {
    const { fixture, root } = setup('PLAYER');
    // The board arrives with the log so far, as after entering again: those rolls are not new.
    fixture.componentRef.setInput('board', null);
    fixture.detectChanges();
    fixture.componentRef.setInput('board', board);
    fixture.componentRef.setInput('rolls', [roll('old')]);
    fixture.detectChanges();
    expect(badge(root)).toBeNull();

    fixture.componentRef.setInput('rolls', [roll('old'), roll('a'), roll('mine', 'p'), roll('b')]);
    fixture.detectChanges();
    expect(badge(root)).toBe('2'); // the viewer's own roll does not count
    expect(
      root.querySelector('[aria-label="Dice section"]')?.getAttribute('aria-description'),
    ).toBe('2 new');

    clickStrip(fixture, root, section_Dice);
    fixture.detectChanges();
    expect(badge(root)).toBeNull();

    fixture.componentRef.setInput('rolls', [
      roll('old'),
      roll('a'),
      roll('mine', 'p'),
      roll('b'),
      roll('c'),
    ]);
    fixture.detectChanges();
    expect(badge(root)).toBeNull(); // seen as it comes in while the section shows
  });

  it('shows more than nine as 9+', () => {
    const { fixture, root } = setup('GM');
    fixture.componentRef.setInput('rolls', []);
    fixture.detectChanges();
    fixture.componentRef.setInput(
      'rolls',
      Array.from({ length: 12 }, (_, i) => roll(`r${i}`)),
    );
    fixture.detectChanges();
    expect(badge(root)).toBe('9+');
  });
});

describe('SidePanel pinned Dice', () => {
  afterEach(() => localStorage.clear());

  const dock = (root: HTMLElement) => root.querySelector<HTMLElement>('.content.dock');
  const diceIcon = (root: HTMLElement) =>
    root.querySelector<HTMLButtonElement>('app-section-strip [aria-label="Dice section"]')!;
  const pinButton = (root: HTMLElement) =>
    root.querySelector<HTMLButtonElement>('button[aria-label="Keep Dice in view"]')!;
  const press = (fixture: { detectChanges(): void }, button: HTMLButtonElement) => {
    button.click();
    fixture.detectChanges();
  };

  it('has Dice pinned in a browser that never chose, and keeps it unpinned where it was unpinned', () => {
    localStorage.removeItem('rrpg.dicePinned');
    const fresh = setup('GM').root;
    expect(fresh.querySelector('.content.dock[aria-label="Dice"]')).not.toBeNull();
    TestBed.resetTestingModule();
    provideBoardActions();

    localStorage.setItem('rrpg.dicePinned', 'false');
    expect(setup('GM').root.querySelector('.content.dock')).toBeNull();
  });

  it('pins Dice from its section, alone in the column until another section is picked, and remembers it', () => {
    const { fixture, root } = setup('PLAYER');
    clickStrip(fixture, root, section_Dice);
    expect(pinButton(root).getAttribute('aria-pressed')).toBe('false');
    // An icon only, which says what it does in its tooltip, and is not filled like a button that is on.
    expect(pinButton(root).textContent?.trim()).toBe('');
    expect(pinButton(root).title).toMatch(/^Pin: /);
    expect(pinButton(root).classList).not.toContain('active');

    // The pin the tools panel has for Play, at the end of the section's head, pinned or not.
    expect(pinButton(root).closest('.head > app-pin-button:last-child')).not.toBeNull();
    expect(pinButton(root).title).toBe('Pin: keep Dice in view below whichever section is shown');

    press(fixture, pinButton(root));
    expect(pinButton(root).closest('.dock .head > app-pin-button:last-child')).not.toBeNull();
    expect(pinButton(root).getAttribute('aria-pressed')).toBe('true');
    expect(pinButton(root).title).toMatch(/^Unpin: /);
    expect(pinButton(root).classList).not.toContain('active');

    expect(shownTitle(root)).toBeNull();
    expect(dock(root)?.querySelector('.title')?.textContent?.trim()).toBe('Dice');
    expect(fixture.nativeElement.classList).not.toContain('collapsed');
    expect(diceIcon(root).getAttribute('aria-pressed')).toBe('true');
    expect(localStorage.getItem('rrpg.dicePinned')).toBe('true');

    clickStrip(fixture, root, section_PCNPC);
    expect(shownTitle(root)).toBe(section_PCNPC);
    expect(dock(root)).not.toBeNull();
    expect(dock(root)!.querySelector('app-dice-panel')!.classList).toContain('compact');
  });

  it('keeps Dice pinned on the next page load, under the section shown', () => {
    localStorage.setItem('rrpg.dicePinned', 'true');
    const { root } = setup('GM');
    expect(shownTitle(root)).toBe(section_PCNPC);
    expect(dock(root)).not.toBeNull();
    expect(root.querySelectorAll('app-dice-panel')).toHaveLength(1);
  });

  it('leaves pinned Dice alone when its icon is clicked, with the cursor in the dice field', () => {
    localStorage.setItem('rrpg.dicePinned', 'true');
    const { fixture, root } = setup('PLAYER');
    document.body.appendChild(root);

    press(fixture, diceIcon(root));

    expect(shownTitle(root)).toBeNull();
    expect(dock(root)).not.toBeNull();
    expect(document.activeElement).toBe(dock(root)!.querySelector('input[aria-label="Dice"]'));
    root.remove();
  });

  it('unpins back into the sections: under another section Dice just goes, alone it stays as the section', () => {
    localStorage.setItem('rrpg.dicePinned', 'true');
    const { fixture, root } = setup('PLAYER');
    press(fixture, pinButton(root));
    expect(dock(root)).toBeNull();
    expect(shownTitle(root)).toBe(section_PCNPC);
    expect(localStorage.getItem('rrpg.dicePinned')).toBe('false');

    clickStrip(fixture, root, section_Dice);
    press(fixture, pinButton(root)); // pinned, alone
    press(fixture, pinButton(dock(root)!)); // and back
    expect(dock(root)).toBeNull();
    expect(shownTitle(root)).toBe(section_Dice);
  });

  it('counts no roll as new while Dice is pinned in view', () => {
    localStorage.setItem('rrpg.dicePinned', 'true');
    const { fixture, root } = setup('PLAYER');
    fixture.componentRef.setInput('rolls', [
      {
        id: 'r1',
        participantId: 'other',
        name: 'Bo',
        notation: 'd6',
        results: [{ parts: [], total: 3 }],
        hidden: false,
        at: '2026-01-01T00:00:00Z',
      },
    ]);
    fixture.detectChanges();
    fixture.detectChanges();
    expect(diceIcon(root).querySelector('.badge')).toBeNull();
  });

  /** Whether the pinned Dice is folded to its dice field and buttons, under a form. */
  const folded = (root: HTMLElement) => ({
    dock: dock(root)!.classList.contains('folded'),
    dice: root.querySelector('.content.dock app-dice-panel')!.classList.contains('folded'),
  });

  it('folds to its dice field and buttons while the new PC/NPC form is open above it', () => {
    localStorage.setItem('rrpg.dicePinned', 'true');
    const { fixture, root } = setup('GM');
    expect(folded(root)).toEqual({ dock: false, dice: false });

    press(fixture, root.querySelector<HTMLButtonElement>('button[aria-label="New PC"]')!);
    expect(folded(root)).toEqual({ dock: true, dice: true });

    const cancel = [...root.querySelectorAll<HTMLButtonElement>('app-add-token-panel button')].find(
      (b) => b.textContent?.trim() === 'Cancel',
    )!;
    press(fixture, cancel);
    expect(folded(root)).toEqual({ dock: false, dice: false });
  });

  it('folds while the new object form is open, which closes with its section', () => {
    localStorage.setItem('rrpg.dicePinned', 'true');
    const { fixture, root } = setup('GM');
    clickStrip(fixture, root, section_Objects);
    press(fixture, root.querySelector<HTMLButtonElement>('button[aria-label="New object"]')!);
    expect(root.querySelector('app-new-object-form fieldset')).not.toBeNull();
    expect(folded(root)).toEqual({ dock: true, dice: true });

    clickStrip(fixture, root, section_Map);
    expect(folded(root)).toEqual({ dock: false, dice: false });
    clickStrip(fixture, root, section_Objects);
    expect(root.querySelector('app-new-object-form fieldset')).toBeNull();
    expect(folded(root)).toEqual({ dock: false, dice: false });
  });
});

describe('SidePanel getting-started actions', () => {
  afterEach(() => localStorage.clear());

  it('shows a section on request, as its icon would', () => {
    const { fixture, root } = setup('GM');
    fixture.componentInstance.showSection('Map');
    fixture.detectChanges();
    expect(shownTitle(root)).toBe(section_Map);
  });

  it('shows the Map section with Background unfolded and focused, for the getting-started card', () => {
    const { fixture, root } = setup('GM');
    fixture.componentInstance.showSection('Map');
    fixture.detectChanges();
    const background = () =>
      root.querySelector('app-map-background-panel app-sheet-section') as HTMLElement;
    const arrow = () => background().querySelector<HTMLButtonElement>('.section-head .fold')!;
    arrow().click(); // folded by hand, and remembered so
    fixture.detectChanges();
    expect(background().classList).toContain('folded');
    clickStrip(fixture, root, section_Objects);

    fixture.componentInstance.showBackground();
    fixture.detectChanges();
    fixture.detectChanges();

    expect(shownTitle(root)).toBe(section_Map);
    expect(background().classList).not.toContain('folded');
    expect(document.activeElement).toBe(arrow());
  });

  it('opens the new PC form with nothing selected', () => {
    const { fixture, root } = setup('GM');
    const picked: (Token | null)[] = [];
    providedBoardActions().pickToken.mockImplementation((token) => picked.push(token));
    clickStrip(fixture, root, section_Objects);

    fixture.componentInstance.newPc();
    fixture.detectChanges();

    expect(shownTitle(root)).toBe(section_PCNPC);
    expect(root.querySelector('app-add-token-panel legend')?.textContent?.trim()).toBe('New PC');
    expect(picked).toEqual([null]);
  });

  it('opens the new NPC form with nothing selected, and keeps it open when asked again', () => {
    const { fixture, root } = setup('GM');
    const picked: (Token | null)[] = [];
    providedBoardActions().pickToken.mockImplementation((token) => picked.push(token));
    clickStrip(fixture, root, section_Objects);

    fixture.componentInstance.newNpc();
    fixture.detectChanges();
    expect(shownTitle(root)).toBe(section_PCNPC);
    expect(root.querySelector('app-add-token-panel legend')?.textContent?.trim()).toBe('New NPC');

    fixture.componentInstance.newNpc(); // the card's + NPC never closes the form, as the list's own + NPC does
    fixture.detectChanges();
    expect(root.querySelector('app-add-token-panel legend')?.textContent?.trim()).toBe('New NPC');
    expect(picked).toEqual([null, null]);
  });

  it('opens the new PC form for a player who just joined, picked under Controlled by', () => {
    const { fixture, root } = setup('GM');
    const players = [
      { id: 'p-ola', displayName: 'Ola', role: 'PLAYER', presence: 'CONNECTED' },
      { id: 'p-pia', displayName: 'Pia', role: 'PLAYER', presence: 'CONNECTED' },
    ];
    fixture.componentRef.setInput('board', { ...board, participants: players });

    fixture.componentInstance.newPc('p-pia');
    fixture.detectChanges();

    const select = root.querySelector('app-add-token-panel select') as HTMLSelectElement;
    expect(select.selectedOptions[0].textContent?.trim()).toBe('Pia');
  });
});

describe('SidePanel hiding', () => {
  afterEach(() => localStorage.clear());

  it('tells the page which section it shows, and hides when asked', () => {
    const { fixture, root } = setup('GM');
    clickStrip(fixture, root, section_Map);
    expect(fixture.componentInstance.dock.shown()).toBe('Map');

    fixture.componentInstance.dock.hide();
    fixture.detectChanges();
    expect(shownTitle(root)).toBeNull();
    expect(fixture.componentInstance.dock.shown()).toBeNull();
  });

  it('shows again what it put away when the screen gets wide, unless another section was picked', () => {
    localStorage.setItem('rrpg.dicePinned', 'true');
    const { fixture, root } = setup('GM');
    clickStrip(fixture, root, section_Map);
    fixture.componentInstance.dock.hide();
    fixture.detectChanges();
    expect(fixture.componentInstance.dock.open()).toBe(false);

    fixture.componentInstance.dock.unhide();
    fixture.detectChanges();
    expect(shownTitle(root)).toBe(section_Map);
    expect(root.querySelector('.content.dock[aria-label="Dice"]')).not.toBeNull();
  });

  it('puts pinned Dice away too when asked to hide, until an icon is clicked', () => {
    localStorage.setItem('rrpg.dicePinned', 'true');
    const { fixture, root } = setup('GM');
    expect(fixture.componentInstance.dock.open()).toBe(true);

    fixture.componentInstance.dock.hide();
    fixture.detectChanges();
    expect(fixture.componentInstance.dock.open()).toBe(false);
    expect(root.querySelector('.content')).toBeNull();
    expect(root.classList).toContain('collapsed');

    clickStrip(fixture, root, section_Dice);
    expect(fixture.componentInstance.dock.open()).toBe(true);
    expect(root.querySelector('.content.dock[aria-label="Dice"]')).not.toBeNull();
  });
});

describe('SidePanel rules and map options', () => {
  afterEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  const town: MapInfo = {
    id: 'm1',
    name: 'Town',
    mapImageId: null,
    originX: 0,
    originY: 0,
    worldWidth: 2100,
    worldHeight: 1400,
    showGrid: true,
    gridColor: '#ffffff',
    backgroundColor: '#2b2d36',
    gridOpacity: 0.5,
    imageScale: 1,
    imageOffsetX: 0,
    imageOffsetY: 0,
    fogEnabled: false,
    autoRecalculateFog: false,
    defaultVisionRadius: 6,
    turnsEnabled: false,
    turn: 1,
    statesEnabled: false,
    stateTurnsGmOnly: true,
    sortOrder: 0,
    revealed: true,
  };

  it('shows the Map section with the Fog of war switch in focus, folded or not, for the getting-started card', () => {
    const { fixture, root } = setup('GM');
    fixture.componentRef.setInput('map', town);
    document.body.appendChild(root);
    clickStrip(fixture, root, section_Objects);

    fixture.componentInstance.showFog();
    fixture.detectChanges();
    fixture.detectChanges();

    expect(shownTitle(root)).toBe(section_Map);
    const fog = root.querySelector('app-map-rules-panel input[aria-label="Fog of war"]');
    expect(fog).not.toBeNull();
    expect(document.activeElement).toBe(fog);
    root.remove();
  });

  it("keeps the shown map's options in the Map section, in the order a GM needs them, and no Rules section: what players may do is in the top bar", () => {
    const { fixture, root } = setup('GM');
    fixture.componentRef.setInput('map', town);
    const turns: boolean[] = [];
    providedBoardActions().setTurnsEnabled.mockImplementation((on) => turns.push(on));

    expect(root.querySelector('app-section-strip [aria-label="Rules section"]')).toBeNull();

    clickStrip(fixture, root, section_Map);
    // The picture first, then what changes during play, then what is set once a map.
    const parts = [...root.querySelectorAll('.content:not(.dock) app-sheet-section')].map((p) =>
      p.getAttribute('aria-label'),
    );
    expect(parts).toEqual([
      'Background',
      'Fog of war',
      'Light',
      'Grid',
      'Size',
      'Scale',
      'Dyson hatching',
      'Turns and states',
      'Placement areas',
      'Map file',
    ]);
    root
      .querySelector<HTMLButtonElement>('app-sheet-section[aria-label="Turns and states"] .fold')!
      .click();
    fixture.detectChanges();
    const box = root.querySelector<HTMLInputElement>('[aria-label="Track turns"]')!;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    expect(turns).toEqual([true]);
  });

  it("tells the Map section's fog box which PCs see nothing, and passes Activate all on", () => {
    const { fixture, root } = setup('GM');
    const tokens = [
      { id: 't1', label: 'Ada', type: 'PC', visionRadius: 0 },
      { id: 't2', label: 'Bo', type: 'PC', visionRadius: 6 },
      { id: 't3', label: 'Orc', type: 'NPC', visionRadius: 0 },
    ];
    fixture.componentRef.setInput('map', { ...town, fogEnabled: true, tokens });
    const activated: (readonly string[])[] = [];
    providedBoardActions().activateVision.mockImplementation((ids) => activated.push(ids));
    clickStrip(fixture, root, section_Map);

    expect(root.querySelector('app-map-rules-panel [role=status]')?.textContent).toContain(
      'Ada sees nothing',
    );
    [...root.querySelectorAll<HTMLButtonElement>('app-map-rules-panel button')]
      .find((b) => b.textContent?.includes('Activate all'))!
      .click();
    expect(activated).toEqual([['t1']]);
  });

  it('has no map options while there is no map', () => {
    const { fixture, root } = setup('GM');
    clickStrip(fixture, root, section_Map);
    expect(root.querySelector('app-map-rules-panel')).toBeNull();
  });
});
