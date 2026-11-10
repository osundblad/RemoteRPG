import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { BoardState } from '../../core/board-state';
import { MapObject, MapState, SessionInfo, Token } from '../../core/models';
import { FoldStateService } from '../../core/fold-state.service';
import { PendingSheetImport } from '../../core/pending-sheet-import';
import { SidePanel } from './side-panel';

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

function setup(role: 'GM' | 'PLAYER') {
  const fixture = TestBed.createComponent(SidePanel);
  fixture.componentRef.setInput('board', board);
  fixture.componentRef.setInput('map', null);
  fixture.componentRef.setInput('me', me(role));
  fixture.componentRef.setInput('selectedToken', null);
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const shownOrder = () =>
    [...root.querySelectorAll<HTMLElement>('app-fold-section')]
      .sort((a, b) => Number(a.style.order) - Number(b.style.order))
      .map((s) => s.querySelector('summary')!.textContent!.trim());
  const nudge = (section: string, key: 'ArrowUp' | 'ArrowDown') => {
    root
      .querySelector(`[aria-label="Move ${section} section"]`)!
      .dispatchEvent(new KeyboardEvent('keydown', { key }));
    fixture.detectChanges();
  };
  return { fixture, root, shownOrder, nudge };
}

const section_PCNPC = 'PCs/NPCs';
const section_Objects = 'Objects';
const section_Rules = 'Rules';
const section_Map = 'Map';
const section_People = 'People';

describe('SidePanel section order', () => {
  afterEach(() => localStorage.clear());

  it('starts in the default order and remembers the order chosen', () => {
    const gm = setup('GM');
    expect(gm.shownOrder()).toEqual([
      section_People,
      section_Rules,
      section_Map,
      section_PCNPC,
      section_Objects,
    ]);
    gm.nudge(section_PCNPC, 'ArrowUp');
    gm.nudge(section_PCNPC, 'ArrowUp');
    gm.nudge(section_People, 'ArrowUp'); // already first
    expect(gm.shownOrder()).toEqual([
      section_People,
      section_PCNPC,
      section_Rules,
      section_Map,
      section_Objects,
    ]);

    expect(setup('GM').shownOrder()).toEqual([
      section_People,
      section_PCNPC,
      section_Rules,
      section_Map,
      section_Objects,
    ]);
  });

  it('keeps the GM-only sections, after the shared ones, when a player reorders on the same browser', () => {
    setup('GM').nudge(section_Map, 'ArrowUp');
    const player = setup('PLAYER');
    expect(player.shownOrder()).toEqual([section_People, section_PCNPC, section_Objects]);
    player.nudge(section_PCNPC, 'ArrowUp');
    expect(player.shownOrder()).toEqual([section_PCNPC, section_People, section_Objects]);
    expect(setup('GM').shownOrder()).toEqual([
      section_PCNPC,
      section_People,
      section_Objects,
      section_Map,
      section_Rules,
    ]);
  });
});

describe('SidePanel new token form', () => {
  afterEach(() => localStorage.clear());

  it('is hidden until a New button is pressed, and pressing that button again hides it', () => {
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
    expect(form()?.textContent).toContain('(NPC)');
    expect(button('New PC').getAttribute('aria-pressed')).toBe('false');

    press('New NPC');
    expect(form()).toBeNull();
    expect(button('New NPC').getAttribute('aria-pressed')).toBe('false');
  });

  it('opens with a sheet handed over from a table project form', async () => {
    localStorage.setItem('rrpg.folds', JSON.stringify({ 'PCs/NPCs': false }));
    TestBed.inject(PendingSheetImport).set(
      new File(['type: NPC\nname: Grak\n'], 'orc.yaml', { type: 'text/yaml' }),
    );
    const { fixture, root } = setup('GM');
    await new Promise((resolve) => setTimeout(resolve, 20));
    fixture.detectChanges();

    expect(TestBed.inject(FoldStateService).isOpen('PCs/NPCs')).toBe(true);
    expect(root.querySelector('app-add-token-panel')).not.toBeNull();
    const inputs = [...root.querySelectorAll<HTMLInputElement>('app-add-token-panel input')];
    expect(inputs.some((i) => i.value === 'Grak')).toBe(true);
    expect(TestBed.inject(PendingSheetImport).take()).toBeNull();
    expect(setup('GM').root.querySelector('app-add-token-panel')).toBeNull();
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
    revealed: true,
    blocksVision: false,
    round: false,
    stackOrder: 1,
    color: '#808080',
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
    const panel = fixture.componentInstance;
    panel.tokenPicked.subscribe((t) => {
      ref.setInput('selectedToken', t);
      ref.setInput('selectedObject', null);
    });
    panel.objectPicked.subscribe((id) => {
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
    click('Select Pip');
    // The player sees their PC's sheet, titled with its name, so there is no other box for it.
    expect(root.querySelector('app-selected-token-panel fieldset')).toBeNull();
    expect(root.querySelector('app-character-sheet-panel legend')?.textContent?.trim()).toBe(
      'Pip (PC)',
    );
  });

  it('lists the revealed objects for players and shows the selected one formatted', () => {
    const { root, click } = withMap('PLAYER');
    expect(root.querySelector('app-object-panel [role=listitem]')?.textContent).toContain('Chest');
    click('Select Chest');
    expect(root.querySelector('app-object-panel fieldset')?.textContent).toContain('Locked');
    expect(root.querySelector('app-object-panel textarea')).toBeNull();
  });

  it('opens the object editor for the GM from the edit button, and closes it with the button or Done', () => {
    const { fixture, root, click } = withMap('GM');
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
});
