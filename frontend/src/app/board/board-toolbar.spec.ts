import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardToolbar, sectionsFor, TOOL_SECTIONS } from './board-toolbar';
import { ALL_TOOLS } from '../core/board-tools';
import { heldEraserFor, modifierHint, toolDisplay } from './tool-buttons';
import type { Tool } from './pixi/tools';
import { SIDE_SECTIONS } from './panels/side-panel';
import { ColorPalette } from './color-palette';
import { BoardState, Campaign } from '../core/board-state';
import { Handout, Note, Token, Wall } from '../core/models';
import { BoardFloors } from '../pages/board/board-floors';
import { SettingsService } from '../core/settings.service';
import { provideBoardActions, providedBoardActions } from '../../testing/board-actions';
import { floor } from '../../testing/pixi-board';

/** The area templates' buttons, under Play's tools for everybody. */
const TEMPLATE_LABELS = ['Line of fire', 'Circle', 'Cone', 'Square', 'Line area (lightning bolt)'];

describe('modifierHint', () => {
  it('words Alt as free placement for the tools that snap to the grid, and Ctrl by what they snap to', () => {
    expect(modifierHint('grid-line', 'lines')).toBe(
      '(hold Alt for free placement, Alt and Shift for free horizontal, vertical and 45° lines, Ctrl to snap to the end of a line)',
    );
    expect(modifierHint('door', 'doors')).toBe(
      '(an end catches on the end of a wall nearby, or anywhere along one drawn freehand; hold Alt for free placement, Alt and Shift for free horizontal, vertical and 45° doors, Ctrl to snap to the end of a wall)',
    );
  });

  it('words Alt as snapping for the free Line tool', () => {
    expect(modifierHint('line', 'lines')).toBe(
      '(hold Alt to snap to the grid, Shift for horizontal, vertical and 45° lines, Ctrl to snap to the end of a line)',
    );
  });
});

describe('section icons', () => {
  it('gives every section of both strips an icon of its own', () => {
    const icons = [...Object.values(TOOL_SECTIONS), ...Object.values(SIDE_SECTIONS)].map(
      (s) => s.icon,
    );
    expect(new Set(icons).size).toBe(icons.length);
  });

  it('does not draw the Walls section like one of its tools', () => {
    const wallTools = (
      ['wall', 'freehand-wall', 'circle-wall', 'door', 'secret', 'window'] as const
    ).map((tool) => toolDisplay(tool).icon);
    expect(wallTools).not.toContain(TOOL_SECTIONS.Walls.icon);
  });

  it('does not draw the Floors section like one of its tools, nor like the walls', () => {
    const floorTools = (['floor', 'floor-rect', 'floor-fill', 'floor-edit'] as const).map(
      (tool) => toolDisplay(tool).icon,
    );
    expect(new Set(floorTools).size).toBe(4);
    expect(floorTools).not.toContain(TOOL_SECTIONS.Floors.icon);
    expect(TOOL_SECTIONS.Floors.icon).not.toBe(TOOL_SECTIONS.Walls.icon);
  });
});

describe('toolDisplay', () => {
  it('names each tool with its toolbar icon and the color it uses', () => {
    expect(toolDisplay('select')).toEqual({ label: 'Move', icon: 'pointer', color: null });
    expect(toolDisplay('ruler')).toEqual({ label: 'Ruler', icon: 'ruler', color: null });
    expect(toolDisplay('line')).toEqual({ label: 'Line', icon: 'line', color: 'pen' });
    expect(toolDisplay('secret')).toEqual({
      label: 'Secret door',
      icon: 'secret-door',
      color: 'wall',
    });
    expect(toolDisplay('eraser').color).toBeNull();
    expect(toolDisplay('part-eraser')).toEqual({
      label: 'Erase parts',
      icon: 'part-eraser',
      color: null,
    });
    expect(toolDisplay('wall-eraser').color).toBeNull();
    expect(toolDisplay('wall-part-eraser')).toEqual({
      label: 'Erase wall parts',
      icon: 'part-eraser',
      color: null,
    });
    expect(toolDisplay('note')).toEqual({ label: 'Add note', icon: 'note', color: null });
    expect(toolDisplay('line-select')).toEqual({
      label: 'Select lines',
      icon: 'line-select',
      color: null,
    });
    expect(toolDisplay('wall-select')).toEqual({
      label: 'Select walls',
      icon: 'wall-select',
      color: null,
    });
  });

  it('shows no tool but Move as Move', () => {
    const tools: Tool[] = [
      'ruler',
      'line-select',
      'pen',
      'line',
      'grid-line',
      'eraser',
      'part-eraser',
      'wall',
      'freehand-wall',
      'circle-wall',
      'room-wall',
      'door',
      'secret',
      'window',
      'wall-eraser',
      'wall-part-eraser',
      'wall-select',
      'floor',
      'floor-rect',
      'floor-fill',
      'floor-edit',
      'note',
    ];
    expect(tools.filter((tool) => toolDisplay(tool).label === 'Move')).toEqual([]);
  });
});

describe('heldEraserFor', () => {
  it('swaps the draw tools for the drawing eraser and the wall tools for the wall eraser', () => {
    for (const tool of ['pen', 'line', 'grid-line'] as const) {
      expect(heldEraserFor(tool, true, false)).toBe('eraser');
    }
    for (const tool of ['wall', 'circle-wall', 'door', 'secret', 'window'] as const) {
      expect(heldEraserFor(tool, false, true)).toBe('wall-eraser');
    }
  });

  it('does nothing outside the draw and wall tools, or without the right to use them', () => {
    for (const tool of [
      'select',
      'note',
      'eraser',
      'part-eraser',
      'wall-eraser',
      'wall-part-eraser',
    ] as const) {
      expect(heldEraserFor(tool, true, true)).toBeNull();
    }
    expect(heldEraserFor('pen', false, true)).toBeNull();
    expect(heldEraserFor('wall', true, false)).toBeNull();
  });
});

/** These tests start unpinned; the default (pinned) has its own test. */
beforeEach(() => localStorage.setItem('rrpg.playPinned', 'false'));

describe('BoardToolbar', () => {
  // The Sheet section's heading opens the sheet's window through the board page's actions.
  beforeEach(() => provideBoardActions());

  function create(
    isGm: boolean,
    fogEnabled: boolean,
    drawings: { all: boolean; players: boolean; mine?: boolean } = { all: false, players: false },
    canDraw = true,
  ) {
    const fixture = TestBed.createComponent(BoardToolbar);
    fixture.componentRef.setInput('isGm', isGm);
    fixture.componentRef.setInput('fogEnabled', fogEnabled);
    fixture.componentRef.setInput('canDraw', canDraw);
    fixture.componentRef.setInput('hasDrawings', drawings.all);
    fixture.componentRef.setInput('hasPlayerDrawings', drawings.players);
    fixture.componentRef.setInput('hasMyDrawings', drawings.mine ?? false);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    /** The buttons of the shown section, without the strip's. */
    const buttons = [...root.querySelectorAll('.content button:not(.pin)')] as HTMLButtonElement[];
    return { fixture, buttons };
  }

  afterEach(() => localStorage.clear());

  it('lets the page read its section dock before the inputs are set', () => {
    const fixture = TestBed.createComponent(BoardToolbar);
    expect(() => fixture.componentInstance.dock.open()).not.toThrow();
    expect(fixture.componentInstance.dock.sections()).not.toContain('Walls');
  });

  describe('tools on the board', () => {
    const viewer = { canDraw: true, notes: 0, handouts: 0, clocks: 0 };

    it('gives the GM a section for each tool the campaign has, and Play always', () => {
      expect(sectionsFor({ ...viewer, isGm: true, tools: ALL_TOOLS })).toEqual([
        'Play',
        'Draw',
        'Walls',
        'Floors',
        'Notes',
        'Handouts',
        'Clocks',
        'Sheet',
      ]);
      expect(sectionsFor({ ...viewer, isGm: true, tools: ['DRAW'] })).toEqual(['Play', 'Draw']);
      expect(sectionsFor({ ...viewer, isGm: true, tools: [] })).toEqual(['Play']);
      expect(
        sectionsFor({ ...viewer, isGm: true, canDraw: true, tools: ['WALLS', 'SHEET'] }),
      ).toEqual(['Play', 'Walls', 'Sheet']);
    });

    it('has Travel in the place of Play on a travel map, Paint too for its GM, and nothing of what such a map cannot hold', () => {
      const travel = { ...viewer, travel: true, canDraw: true, notes: 1, tools: ALL_TOOLS };
      expect(sectionsFor({ ...travel, isGm: true })).toEqual([
        'Travel',
        'Paint',
        'Handouts',
        'Clocks',
        'Sheet',
      ]);
      expect(sectionsFor({ ...travel, isGm: false })).toEqual(['Travel', 'Sheet']);
      // Turned off, the map stays to look at.
      expect(sectionsFor({ ...travel, isGm: true, tools: ['WALLS'] })).toEqual(['Travel']);
    });

    it('gives a player Notes, Handouts and Clocks once they hold something for them, tool on or off', () => {
      const player = { ...viewer, isGm: false };
      expect(sectionsFor({ ...player, tools: ALL_TOOLS })).toEqual(['Play', 'Draw', 'Sheet']);
      expect(sectionsFor({ ...player, tools: [], notes: 1, handouts: 2, clocks: 1 })).toEqual([
        'Play',
        'Notes',
        'Handouts',
        'Clocks',
      ]);
    });

    it('gives a player Draw only while they may draw and the campaign has it, and never Walls or Floors', () => {
      const player = { ...viewer, isGm: false };
      expect(sectionsFor({ ...player, tools: ['DRAW', 'WALLS', 'FLOORS'] })).toEqual([
        'Play',
        'Draw',
      ]);
      expect(sectionsFor({ ...player, canDraw: false, tools: ['DRAW'] })).toEqual(['Play']);
      expect(sectionsFor({ ...player, tools: ['WALLS'] })).toEqual(['Play']);
    });

    it("follows the campaign's tools in the strip, and counts only a map's published notes for a player", () => {
      const gm = create(true, false);
      gm.fixture.componentRef.setInput('board', {
        settings: { tools: ['DRAW', 'NOTES'] },
      } as unknown as Campaign);
      gm.fixture.detectChanges();
      expect(stripLabels(gm.fixture.nativeElement)).toEqual([
        'Play section',
        'Draw section',
        'Notes section',
      ]);

      const player = create(false, false);
      const hidden: Note = {
        id: 'n',
        title: 'Secret',
        playerText: '',
        gmText: null,
        x: 0,
        y: 0,
        revealed: false,
      };
      player.fixture.componentRef.setInput('notes', [hidden]);
      player.fixture.detectChanges();
      expect(stripLabels(player.fixture.nativeElement)).not.toContain('Notes section');
      player.fixture.componentRef.setInput('notes', [{ ...hidden, revealed: true }]);
      player.fixture.detectChanges();
      expect(stripLabels(player.fixture.nativeElement)).toContain('Notes section');
    });
  });

  /** The swatches of the section shown. */
  const swatches = (root: HTMLElement) =>
    [...root.querySelectorAll('.content button.swatch')] as HTMLButtonElement[];

  const stripLabels = (root: HTMLElement) =>
    [...root.querySelectorAll('app-section-strip button')].map((b) => b.getAttribute('aria-label'));

  /** Shows a section from the strip and returns its buttons. */
  function open(fixture: ReturnType<typeof create>['fixture'], section: string) {
    const root = fixture.nativeElement as HTMLElement;
    root.querySelector<HTMLButtonElement>(`[aria-label="${section} section"]`)!.click();
    fixture.detectChanges();
    return [...root.querySelectorAll('.content button:not(.pin)')] as HTMLButtonElement[];
  }

  describe('token placement', () => {
    const snapChoices = (root: HTMLElement) => [
      ...root.querySelectorAll<HTMLInputElement>(
        '[aria-label="Token placement"] input[type=radio]',
      ),
    ];
    const moveButton = (root: HTMLElement) =>
      root.querySelector<HTMLButtonElement>('.play-row button[aria-label="Move"]')!;

    it("has no placement choice in Play, for the GM or players: it is the map's, under Map › Grid", () => {
      for (const isGm of [true, false]) {
        const { fixture } = create(isGm, false);
        expect(snapChoices(fixture.nativeElement)).toEqual([]);
      }
    });

    it('says in the Move tooltip how to ping, leaving out the long click when that is off', () => {
      for (const [isGm, rest] of [
        [true, ' to ping; add Shift to pull everyone there.'],
        [false, ' to ping.'],
      ] as const) {
        const { fixture } = create(isGm, false);
        const root = fixture.nativeElement as HTMLElement;
        expect(moveButton(root).title).toContain(`Hold or Alt+click${rest}`);

        fixture.componentRef.setInput('pingOnHold', false);
        fixture.detectChanges();
        expect(moveButton(root).title).toContain(` Alt+click${rest}`);
        expect(moveButton(root).title).not.toContain('Hold or');
      }
    });

    it('says in the Move tooltip how to set waypoints while dragging, with the end-line key as set', () => {
      const settings = TestBed.inject(SettingsService);
      const { fixture } = create(false, false);
      const root = fixture.nativeElement as HTMLElement;
      expect(moveButton(root).title).toContain(
        'While dragging a token: Space sets a waypoint, Backspace takes it back, Esc cancels.',
      );

      settings.setShortcut('endWall', 'x');
      fixture.detectChanges();
      expect(moveButton(root).title).toContain('While dragging a token: X sets a waypoint');
      settings.setShortcut('endWall', ' ');
    });

    it('has move distances as a setting under the tools, Off at first, picked there and remembered', () => {
      for (const isGm of [true, false]) {
        // One settings service for both: as at first, for each.
        TestBed.inject(SettingsService).setMoveDistances('NONE');
        const { fixture } = create(isGm, false);
        const root = fixture.nativeElement as HTMLElement;
        const row = root.querySelector('.play-row')!;
        const field = root.querySelector('.move-distances')!;
        // Not among the tools, but right under them, with a heading of its own.
        expect(row.querySelector('[aria-label="Move distances"]')).toBeNull();
        expect(row.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(field.querySelector('span')?.textContent?.trim()).toBe('Move distances');
        const control = field.querySelector('app-segmented-control[aria-label="Move distances"]')!;
        expect(control.classList).toContain('fit-words');
        const segments = [...control.querySelectorAll<HTMLElement>('label.segment')];
        expect(segments.map((s) => s.textContent?.trim())).toEqual(['Off', 'Mine', 'All']);
        expect(segments.every((s) => s.title.endsWith('Only on your screen.'))).toBe(true);
        expect(segments[1].title).toContain('your own drags');
        expect(control.querySelector('.segment.picked')?.textContent?.trim()).toBe('Off');
        // The ruler's tooltip points to it.
        expect(row.querySelector('[aria-label="Ruler"]')!.getAttribute('title')).toContain(
          'Move distances, below, shows how far dragged PCs and NPCs go.',
        );

        segments[2].querySelector('input')!.click();
        fixture.detectChanges();
        expect(TestBed.inject(SettingsService).moveDistances()).toBe('ALL');
        expect(control.querySelector('.segment.picked')?.textContent?.trim()).toBe('All');
        expect(JSON.parse(localStorage.getItem('rrpg.settings')!).moveDistances).toBe('ALL');

        segments[1].querySelector('input')!.click();
        fixture.detectChanges();
        expect(TestBed.inject(SettingsService).moveDistances()).toBe('OWN');
      }
    });

    it('has the ruler after Move, saying how to measure, with the key held, and to the GM how to show it', () => {
      for (const isGm of [true, false]) {
        const { fixture } = create(isGm, false);
        const root = fixture.nativeElement as HTMLElement;
        const buttons = [...root.querySelectorAll<HTMLButtonElement>('.play-row button')];
        const ruler = root.querySelector<HTMLButtonElement>('button[aria-label="Ruler"]')!;
        expect(buttons.indexOf(ruler)).toBe(1);
        expect(ruler.title).toContain('Ruler (T): drag to measure.');
        expect(ruler.title).toContain('hold Alt to measure freely.');
        expect(ruler.title).toContain('Hold T and drag to measure with any tool.');
        expect(ruler.title.includes('press the eye')).toBe(isGm);

        ruler.click();
        fixture.detectChanges();
        expect(fixture.componentInstance.tool()).toBe('ruler');
        expect(ruler.classList).toContain('active');
        expect(ruler.getAttribute('aria-pressed')).toBe('true');
      }
    });

    it('has the line of fire and the four area templates in a row under the tools, each taking up its shape, saying what they share', () => {
      for (const isGm of [true, false]) {
        const { fixture } = create(isGm, false);
        const root = fixture.nativeElement as HTMLElement;
        const row = root.querySelector('.tools.templates')!;
        const buttons = [...row.querySelectorAll<HTMLButtonElement>('button')];
        expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(TEMPLATE_LABELS);
        expect(
          root.querySelector('.play-row')!.compareDocumentPosition(row) &
            Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
        const cone = buttons[2];
        expect(cone.title).toContain('Cone: drag from its point');
        expect(cone.title).toContain('hold Alt for any size');
        expect(cone.title).toContain('caught are marked and counted');
        expect(cone.title).toContain('the turn passes in a fight');
        expect(cone.title.includes('press the eye')).toBe(isGm);
        // A line of fire ends where it is aimed: no size of its own.
        const line = buttons[0];
        expect(line.title).toContain('Line of fire: drag from the shooter to the target');
        expect(line.title).toContain('hold Alt to place them freely');
        expect(line.title).not.toContain('Sizes are whole squares');
        expect(line.title).toContain('the turn passes in a fight');
        expect(line.title.includes('press the eye')).toBe(isGm);
        line.click();
        fixture.detectChanges();
        expect(fixture.componentInstance.tool()).toBe('line-of-fire');

        cone.click();
        fixture.detectChanges();
        expect(fixture.componentInstance.tool()).toBe('cone-area');
        expect(cone.getAttribute('aria-pressed')).toBe('true');
        expect(root.querySelector('button[aria-label="Ruler"]')!.classList).not.toContain('active');
      }
    });

    it('takes everybody back to the journey from a map on the way', () => {
      const { fixture } = create(true, false);
      const root = fixture.nativeElement as HTMLElement;
      const button = () =>
        [...root.querySelectorAll('button')].find(
          (b) => b.textContent!.trim() === 'Back to the journey',
        );
      expect(button()).toBeUndefined();
      fixture.componentRef.setInput('journeyMap', 'The March');
      fixture.detectChanges();
      let back = 0;
      fixture.componentInstance.backToJourney.subscribe(() => back++);
      expect(button()!.title).toContain('The March');
      button()!.click();
      expect(back).toBe(1);

      const add = () =>
        [...root.querySelectorAll('button')].find(
          (b) => b.textContent!.trim() === 'Add from the parties...',
        );
      expect(add()).toBeUndefined();
      fixture.componentRef.setInput('mayAddFromParties', true);
      fixture.detectChanges();
      let asked = 0;
      fixture.componentInstance.addFromParties.subscribe(() => asked++);
      add()!.click();
      expect(asked).toBe(1);
    });

    it('on a hex map has no Square template, and says hexes in the templates, the ruler and Move', () => {
      const { fixture } = create(true, false);
      const root = fixture.nativeElement as HTMLElement;
      fixture.componentRef.setInput('gridShape', 'HEX_FLAT');
      fixture.detectChanges();
      const buttons = [...root.querySelectorAll<HTMLButtonElement>('.tools.templates button')];
      expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(
        TEMPLATE_LABELS.filter((label) => label !== 'Square'),
      );
      const [line, circle, cone, area] = buttons;
      expect(line.title).toContain('middle of a token or a hex');
      expect(circle.title).toContain('the hexes the ruler counts within it');
      expect(cone.title).toContain('60° fits hexes best');
      expect(area.title).toContain('a hex wide');
      expect(cone.title).toContain('Sizes are whole hexes');
      expect(root.querySelector<HTMLButtonElement>('button[aria-label="Ruler"]')!.title).toContain(
        'The ends go to the middle of a hex',
      );
      expect(moveButton(root).title).toContain('Hold Alt while dragging to land in a hex.');
      fixture.componentRef.setInput('tokenSnap', 'HALF');
      fixture.detectChanges();
      expect(moveButton(root).title).toContain('Tokens land in the middle of hexes');
    });

    it('on a hex map tells of whole hexes and hex sides where the select and eraser tips tell of half squares', () => {
      const { fixture } = create(true, false);
      const root = fixture.nativeElement as HTMLElement;
      fixture.componentRef.setInput('gridShape', 'HEX_POINTY');
      fixture.detectChanges();
      const tip = (label: string) =>
        root.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.title;
      open(fixture, 'Walls');
      expect(tip('Select walls')).toContain('(by whole hexes; hold Alt to move freely)');
      expect(tip('Erase wall parts')).toContain('(hold Alt to erase whole halves of hex sides)');
      open(fixture, 'Draw');
      expect(tip('Select lines')).toContain('(by whole hexes; hold Alt to move freely)');
      expect(root.textContent).not.toContain('half squares');
    });

    it('says in the Move tooltip where tokens land, for everybody', () => {
      for (const isGm of [true, false]) {
        const { fixture } = create(isGm, false);
        const root = fixture.nativeElement as HTMLElement;
        expect(moveButton(root).title).toContain(
          'Hold Alt while dragging to land on half squares.',
        );

        fixture.componentRef.setInput('tokenSnap', 'HALF');
        fixture.detectChanges();
        expect(moveButton(root).title).toContain('Tokens land on half squares');
        expect(moveButton(root).title).toContain('a ring shows where');

        fixture.componentRef.setInput('tokenSnap', 'GRID');
        fixture.detectChanges();
        expect(moveButton(root).title).toContain('Tokens land in the middle of squares');
        // The GM is told where to change it.
        expect(
          moveButton(root).title.includes('Map › Grid sets where tokens land on this map.'),
        ).toBe(isGm);
      }
    });
  });

  describe('pinning Play', () => {
    it('has Play pinned in a browser that never chose, and keeps it unpinned where it was unpinned', () => {
      localStorage.removeItem('rrpg.playPinned');
      const fresh = create(true, true).fixture.nativeElement as HTMLElement;
      expect(fresh.querySelector('.content.dock[aria-label="Play"]')).not.toBeNull();
      TestBed.resetTestingModule();
      provideBoardActions();

      localStorage.setItem('rrpg.playPinned', 'false');
      const unpinned = create(true, true).fixture.nativeElement as HTMLElement;
      expect(unpinned.querySelector('.content.dock')).toBeNull();
    });

    const regions = (root: HTMLElement) =>
      [...root.querySelectorAll('.content')].map((c) => c.getAttribute('aria-label'));
    const pin = (fixture: ReturnType<typeof create>['fixture']) => {
      (fixture.nativeElement as HTMLElement)
        .querySelector<HTMLButtonElement>('button.pin')!
        .click();
      fixture.detectChanges();
    };

    it("has the side panel's pin at the end of Play's head, as wide as its icon, pinned or not", () => {
      const { fixture } = create(true, true);
      const root = fixture.nativeElement as HTMLElement;
      for (const pinned of [false, true]) {
        const head = root.querySelector('.content[aria-label="Play"] .head')!;
        expect(head.lastElementChild?.tagName).toBe('APP-PIN-BUTTON');
        const button = head.querySelector<HTMLButtonElement>('app-pin-button button.pin')!;
        expect(button.getAttribute('aria-pressed')).toBe(String(pinned));
        expect(button.getAttribute('aria-label')).toBe('Keep Play in view');
        // An icon button of the toolbar's own would stretch across the head (its .icon rule); the pin, whose styles
        // are its own, keeps to its icon.
        const own = document.createElement('button');
        own.className = 'icon';
        for (const attr of head.getAttributeNames().filter((a) => a.startsWith('_ngcontent-'))) {
          own.setAttribute(attr, '');
        }
        head.append(own);
        expect(getComputedStyle(own).flexGrow).toBe('1');
        expect(getComputedStyle(button).flexGrow).toBe('0');
        own.remove();
        if (!pinned) {
          pin(fixture);
        }
      }
    });

    it('keeps Play at the top, without its hint, above whichever section is picked', () => {
      const { fixture } = create(true, true);
      const root = fixture.nativeElement as HTMLElement;
      expect(root.querySelector('button.pin')?.getAttribute('aria-pressed')).toBe('false');
      pin(fixture);
      expect(regions(root)).toEqual(['Play']);
      // Pinned shows as a filled pin icon, not as a filled button.
      expect(root.querySelector('button.pin')?.getAttribute('aria-pressed')).toBe('true');
      expect(root.querySelector('button.pin')?.classList).not.toContain('active');
      expect(root.querySelector('button.pin')?.textContent?.trim()).toBe('');
      expect(root.querySelector('[aria-label="Play section"]')?.getAttribute('title')).toBe(
        'Play (pinned above the other sections)',
      );
      expect(root.querySelector('.dock .hint')).toBeNull();
      expect(root.querySelector('.dock [aria-label="Update FoW"]')).not.toBeNull();

      open(fixture, 'Draw');
      expect(regions(root)).toEqual(['Play', 'Draw']);
      open(fixture, 'Draw');
      expect(regions(root)).toEqual(['Play']);
      expect(root.classList).not.toContain('collapsed');
      // Its own icon does not hide it.
      open(fixture, 'Play');
      expect(regions(root)).toEqual(['Play']);
    });

    it('leaves pinned Play alone when its icon is clicked, hiding the section shown under it', () => {
      const { fixture } = create(true, true);
      const root = fixture.nativeElement as HTMLElement;
      pin(fixture);
      open(fixture, 'Walls');
      expect(regions(root)).toEqual(['Play', 'Walls']);

      open(fixture, 'Play');

      expect(regions(root)).toEqual(['Play']);
      expect(root.querySelector('[aria-label="Walls section"]')?.getAttribute('aria-pressed')).toBe(
        'false',
      );
    });

    it('remembers the pin, and unpinning makes Play a section again', () => {
      const first = create(true, false).fixture;
      pin(first);
      open(first, 'Notes');
      TestBed.resetTestingModule();
      provideBoardActions();

      const { fixture } = create(true, false);
      const root = fixture.nativeElement as HTMLElement;
      expect(regions(root)).toEqual(['Play', 'Notes']);
      pin(fixture); // the dock's button now unpins
      expect(regions(root)).toEqual(['Notes']);
      open(fixture, 'Notes');
      expect(regions(root)).toEqual([]);
      open(fixture, 'Play');
      expect(regions(root)).toEqual(['Play']);
      expect(root.querySelector('.content .hint')).not.toBeNull();
    });
  });

  it('shows one section at a time from the strip, hides when the shown icon is clicked and remembers it', () => {
    const { fixture } = create(true, true);
    const root = fixture.nativeElement as HTMLElement;
    const title = () =>
      root.querySelector('.content > .head > .title')?.textContent?.trim() ?? null;
    expect(stripLabels(root)).toEqual([
      'Play section',
      'Draw section',
      'Walls section',
      'Floors section',
      'Notes section',
      'Handouts section',
      'Clocks section',
      'Sheet section',
    ]);
    expect(title()).toBe('Play');

    open(fixture, 'Walls');
    expect(title()).toBe('Walls');
    expect(create(true, true).fixture.nativeElement.querySelector('.title').textContent).toBe(
      'Walls',
    );

    open(fixture, 'Walls');
    expect(title()).toBeNull();
    expect(root.classList).toContain('collapsed');
    expect(create(true, true).fixture.nativeElement.classList).toContain('collapsed');

    open(fixture, 'Play');
    expect(title()).toBe('Play');
    expect(root.classList).not.toContain('collapsed');
  });

  describe('Floors section', () => {
    const floors = {
      textures: signal([]),
      busy: signal(null),
      refusal: signal(null),
      topFirst: signal([floor({ id: 'f1', name: 'Deck' })]),
      selectedId: signal(null),
      selected: signal(null),
      look: signal({
        tileSquares: 16,
        rotation: 0,
        offsetX: 0,
        offsetY: 0,
        softEdge: 0,
        opacity: 1,
      }),
      texture: signal({ material: 'planks' }),
      ensureTextures: vi.fn(async () => undefined),
      refreshTextures: vi.fn(async () => undefined),
      pick: vi.fn(async () => undefined),
      select: vi.fn(),
    };
    beforeEach(() =>
      TestBed.configureTestingModule({ providers: [{ provide: BoardFloors, useValue: floors }] }),
    );

    const press = (root: HTMLElement, label: string) =>
      (root.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement).click();

    it('is the GM’s, with its tools, textures and the map’s floors', () => {
      const { fixture } = create(true, true);
      const root = fixture.nativeElement as HTMLElement;
      open(fixture, 'Floors');
      press(root, 'Fill a room');
      expect(fixture.componentInstance.tool()).toBe('floor-fill');
      fixture.detectChanges();
      expect(root.querySelector('.tool-caption')?.textContent).toContain('Fill a room:');
      expect(root.querySelector('app-floor-panel')).not.toBeNull();
      expect(create(false, true).fixture.componentInstance.dock.sections()).not.toContain('Floors');
    });

    it('takes the floor tool used last when a texture is picked, and the edit tool for a floor in the list', () => {
      const { fixture } = create(true, true);
      const root = fixture.nativeElement as HTMLElement;
      const { tool } = fixture.componentInstance;
      open(fixture, 'Floors');
      press(root, 'Grass');
      expect(tool()).toBe('floor-rect');
      press(root, 'Floor');
      fixture.detectChanges();
      press(root, 'Select Deck');
      expect(tool()).toBe('floor-edit');
      fixture.detectChanges();
      press(root, 'Grass');
      expect(tool()).toBe('floor');
    });

    it('is brought up with a floor tool in hand by its shortcut', () => {
      const { fixture } = create(true, true);
      fixture.componentInstance.showFloors();
      expect(fixture.componentInstance.dock.shown()).toBe('Floors');
      expect(fixture.componentInstance.tool()).toBe('floor-rect');
    });

    it('brings a section up with the tool used last there, remembered in this browser', () => {
      localStorage.removeItem('rrpg.sectionTools');
      const first = create(true, true).fixture;
      const toolbar = first.componentInstance;
      // None used yet: the first drawing tool of each.
      toolbar.showSection('Walls');
      expect(toolbar.dock.shown()).toBe('Walls');
      expect(toolbar.tool()).toBe('wall');
      // Each taken as a click takes it, the toolbar seeing each.
      for (const tool of ['wall-select', 'part-eraser', 'floor-edit', 'select'] as const) {
        toolbar.tool.set(tool);
        TestBed.tick();
      }
      toolbar.showSection('Draw');
      expect(toolbar.dock.shown()).toBe('Draw');
      expect(toolbar.tool()).toBe('part-eraser');
      first.destroy();

      // Another toolbar (a reload): the same tools, kept in this browser.
      const again = create(true, true).fixture.componentInstance;
      again.showSection('Walls');
      expect(again.tool()).toBe('wall-select');
      again.showFloors();
      expect(again.tool()).toBe('floor-edit');
      localStorage.removeItem('rrpg.sectionTools');
    });

    it('brings a section up with the tool used last there when its icon is picked too, and leaves the tool when hidden', () => {
      localStorage.removeItem('rrpg.sectionTools');
      const { fixture } = create(true, true);
      const { tool, dock } = fixture.componentInstance;
      const take = (picked: Tool) => {
        tool.set(picked);
        TestBed.tick();
      };
      open(fixture, 'Walls');
      expect(tool()).toBe('wall');
      take('door');
      open(fixture, 'Draw');
      expect(tool()).toBe('pen');
      take('line');
      // A section without tools leaves the tool in hand.
      open(fixture, 'Notes');
      expect(tool()).toBe('line');
      open(fixture, 'Walls');
      expect(tool()).toBe('door');
      // The icon of the section shown hides the panel, and the tool stays.
      open(fixture, 'Walls');
      expect(dock.shown()).toBeNull();
      expect(tool()).toBe('door');
      open(fixture, 'Draw');
      expect(dock.shown()).toBe('Draw');
      expect(tool()).toBe('line');
      localStorage.removeItem('rrpg.sectionTools');
    });

    it("brings a section up with its first drawing tool when the one kept is not the viewer's, or is no tool", () => {
      localStorage.setItem(
        'rrpg.sectionTools',
        JSON.stringify({ Draw: 'wall', Walls: 'nonsense', Floors: 42 }),
      );
      const toolbar = create(true, true).fixture.componentInstance;
      toolbar.showSection('Draw');
      expect(toolbar.tool()).toBe('pen');
      toolbar.showSection('Walls');
      expect(toolbar.tool()).toBe('wall');
      toolbar.showSection('Floors');
      expect(toolbar.tool()).toBe('floor-rect');
      localStorage.removeItem('rrpg.sectionTools');
    });

    it('lets go of its tools when it is left, and of no others', () => {
      const { fixture } = create(true, true);
      const { tool } = fixture.componentInstance;
      open(fixture, 'Floors');
      tool.set('floor-edit');
      fixture.detectChanges();
      open(fixture, 'Notes');
      fixture.detectChanges();
      expect(tool()).toBe('select');

      open(fixture, 'Floors');
      tool.set('wall');
      fixture.detectChanges();
      open(fixture, 'Notes');
      fixture.detectChanges();
      expect(tool()).toBe('wall');
    });

    it('has its tools stepped through with the arrow keys, but has no colors', () => {
      const { fixture } = create(true, true);
      const { tool } = fixture.componentInstance;
      tool.set('floor-rect');
      expect(fixture.componentInstance.arrowKey(1, 0, false)).toBe(true);
      expect(tool()).toBe('floor');
      expect(fixture.componentInstance.arrowKey(1, 0, true)).toBe(false);
    });
  });

  it('moves a section with Alt and an arrow key and remembers the order', () => {
    const { fixture } = create(true, true);
    const root = fixture.nativeElement as HTMLElement;
    root
      .querySelector('[aria-label="Sheet section"]')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true }));
    fixture.detectChanges();
    const order = [
      'Play section',
      'Draw section',
      'Walls section',
      'Floors section',
      'Notes section',
      'Handouts section',
      'Sheet section',
      'Clocks section',
    ];
    expect(stripLabels(root)).toEqual(order);
    expect(stripLabels(create(true, true).fixture.nativeElement)).toEqual(order);
  });

  it('offers a Sheet section that asks for a PC/NPC until one is given, and tells which section is shown', () => {
    const { fixture } = create(false, false);
    const root = fixture.nativeElement as HTMLElement;
    open(fixture, 'Sheet');
    expect(root.querySelector('.column.sheet .content .hint')?.textContent).toContain(
      'Select a PC or NPC',
    );
    expect(root.querySelector('app-character-sheet-panel')).toBeNull();
    expect(fixture.componentInstance.dock.shown()).toBe('Sheet');
  });

  it("shows the selected PC/NPC's sheet, named in the heading, whose pencil and window button open the full sheet", () => {
    const { fixture } = create(true, false);
    const actions = providedBoardActions();
    const root = fixture.nativeElement as HTMLElement;
    fixture.componentRef.setInput('board', {
      participants: [],
      stats: [],
      skills: [],
      hitPoints: {
        enabled: false,
        totalHpUsed: true,
        hitLocationsUsed: true,
        rolls: [{ name: 'Melee', die: 20 }],
        locations: [],
      },
      gear: [],
    } as unknown as BoardState);
    fixture.componentRef.setInput('sheetToken', {
      id: 't1',
      type: 'NPC',
      label: 'Orc',
      description: null,
      x: 0,
      y: 0,
      color: '#000000',
      ownerParticipantId: null,
      imageId: null,
      visionRadius: 6,
      revealed: true,
      characterId: 't1',
      rotation: 0,
      acted: false,
      states: [],
      wounds: [],
    } as Token);

    fixture.componentInstance.showSheet(); // as the side panel's Sheet button asks
    fixture.detectChanges();
    expect(fixture.componentInstance.dock.shown()).toBe('Sheet');
    const sheet = root.querySelector('.column.sheet .content app-character-sheet-panel')!;
    const head = root.querySelector('.column.sheet .content .head')!;
    // The heading names the PC/NPC in the place of "Sheet"; the sheet below has no name, buttons or frame of its own.
    expect(head.querySelector('.title')?.textContent?.trim()).toBe('Orc (NPC)');
    expect(sheet.querySelector('legend')).toBeNull();
    expect(sheet.querySelector('button.corner')).toBeNull();
    expect(sheet.querySelector('fieldset')?.classList).toContain('bare');

    head
      .querySelector<HTMLButtonElement>('button[aria-label="Open the sheet in a window"]')!
      .click();
    expect(actions.openSheetWindow).toHaveBeenLastCalledWith('t1');
    head.querySelector<HTMLButtonElement>('button[aria-label="Edit sheet"]')!.click();
    head.querySelector('.title')!.dispatchEvent(new MouseEvent('dblclick'));
    head.querySelector('.title')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2' }));
    fixture.detectChanges();
    // Editing happens in the full sheet, in its window; the panel shows no form.
    expect(actions.openSheetWindow.mock.calls.slice(1)).toEqual([
      ['t1', { edit: true }],
      ['t1', { edit: true }],
      ['t1', { edit: true }],
    ]);
    expect(sheet.querySelector('app-character-sheet-form')).toBeNull();
  });

  it('hides when asked, as clicking the shown icon does', () => {
    const { fixture } = create(true, false);
    open(fixture, 'Draw');
    fixture.componentInstance.dock.hide();
    fixture.detectChanges();
    expect(fixture.componentInstance.dock.shown()).toBeNull();
    expect((fixture.nativeElement as HTMLElement).querySelector('.content')).toBeNull();
  });

  it('shows again what it put away when the screen gets wide', () => {
    localStorage.setItem('rrpg.playPinned', 'true');
    const { fixture } = create(true, false);
    const root = fixture.nativeElement as HTMLElement;
    open(fixture, 'Notes');
    fixture.componentInstance.dock.hide();
    fixture.detectChanges();
    expect(root.querySelector('.content')).toBeNull();

    fixture.componentInstance.dock.unhide();
    fixture.detectChanges();
    expect([...root.querySelectorAll('.content')].map((c) => c.getAttribute('aria-label'))).toEqual(
      ['Play', 'Notes'],
    );
  });

  it('puts pinned Play away too when asked to hide, until an icon is clicked', () => {
    localStorage.setItem('rrpg.playPinned', 'true');
    const { fixture } = create(true, false);
    const root = fixture.nativeElement as HTMLElement;
    expect(fixture.componentInstance.dock.open()).toBe(true);

    fixture.componentInstance.dock.hide();
    fixture.detectChanges();
    expect(fixture.componentInstance.dock.open()).toBe(false);
    expect(root.querySelector('.content')).toBeNull();

    open(fixture, 'Play');
    expect(root.querySelector('.content.dock[aria-label="Play"]')).not.toBeNull();
    fixture.componentInstance.dock.hide();
    fixture.detectChanges();
    open(fixture, 'Notes');
    expect([...root.querySelectorAll('.content')].map((c) => c.getAttribute('aria-label'))).toEqual(
      ['Play', 'Notes'],
    );
  });

  it("tells how to zoom, pan and undo in Move's tooltip, as pinned Play has no hint", () => {
    localStorage.setItem('rrpg.playPinned', 'true');
    const { fixture } = create(true, false);
    const move = (fixture.nativeElement as HTMLElement).querySelector(
      '.dock .play-row button[aria-label="Move"]',
    ) as HTMLButtonElement;
    // The pointer, as Play's own icon in the rail.
    expect(move.querySelector('app-icon')).not.toBeNull();
    expect(move.textContent?.trim()).toBe('');
    expect(move.title).toContain('Scroll to zoom');
    expect(move.title).toContain('Ctrl+Z');
    expect(move.title).toContain('add Shift to pull everyone there');
  });

  it('speaks of the mouse in the Play hint, and of fingers on a touch screen', () => {
    // The Play section is the one shown at first.
    const hint = (fixture: ReturnType<typeof create>['fixture']) =>
      (fixture.nativeElement as HTMLElement).querySelector('.content .hint')?.textContent;
    expect(hint(create(true, false).fixture)).toContain('Scroll to zoom');
    TestBed.resetTestingModule();
    provideBoardActions();

    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)' }));
    try {
      const text = hint(create(true, false).fixture);
      expect(text).toContain('Pinch with two fingers to zoom');
      expect(text).not.toContain('mouse');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  describe('Handouts section', () => {
    const handout = (id: string, title: string): Handout => ({
      id,
      title,
      playerText: '',
      gmText: null,
      imageId: null,
      revealed: true,
      toAll: true,
      players: null,
      shownAt: '2026-12-11T10:00:00Z',
    });

    it('lists the handouts after Notes, and tells the page what was done to them', () => {
      const { fixture } = create(true, false);
      fixture.componentRef.setInput('handouts', [handout('h1', 'Letter')]);
      const toolbar = fixture.componentInstance;
      const said: unknown[] = [];
      toolbar.handoutOpened.subscribe((id) => said.push(['opened', id]));
      toolbar.handoutAdded.subscribe(() => said.push(['added']));
      toolbar.handoutRevealChange.subscribe((c) => said.push(['reveal', c]));
      toolbar.handoutOpenForPlayers.subscribe((id) => said.push(['open for players', id]));
      toolbar.handoutDeleteRequested.subscribe((id) => said.push(['delete', id]));
      const root = fixture.nativeElement as HTMLElement;
      const labels = stripLabels(root);
      expect(labels.indexOf('Handouts section')).toBe(labels.indexOf('Notes section') + 1);

      const buttons = open(fixture, 'Handouts');
      buttons.find((b) => b.getAttribute('aria-label') === 'Add handout')!.click();
      root.querySelector<HTMLElement>('.handout-list li')!.click();
      root.querySelector<HTMLButtonElement>('[aria-label="Hide Letter"]')!.click();
      root.querySelector<HTMLButtonElement>('[aria-label="Open Letter for players"]')!.click();
      root.querySelector<HTMLButtonElement>('[aria-label="Delete Letter"]')!.click();

      expect(said).toEqual([
        ['added'],
        ['opened', 'h1'],
        ['reveal', { id: 'h1', revealed: false }],
        ['open for players', 'h1'],
        ['delete', 'h1'],
      ]);
    });

    it('counts the handouts a player has not read on its icon, and marks them in the list', () => {
      const { fixture } = create(false, false);
      fixture.componentRef.setInput('handouts', [handout('h1', 'Letter'), handout('h2', 'Map')]);
      fixture.componentRef.setInput('unreadHandouts', new Set(['h2']));
      fixture.detectChanges();
      const root = fixture.nativeElement as HTMLElement;
      const icon = () => root.querySelector<HTMLButtonElement>('[aria-label="Handouts section"]')!;

      expect(icon().querySelector('.badge')?.textContent).toBe('1');
      expect(icon().title).toBe('Handouts (1 new)');
      open(fixture, 'Handouts');
      expect(root.querySelector('.handout-list li.unread .handout-title')?.textContent).toBe('Map');

      fixture.componentRef.setInput('unreadHandouts', new Set());
      fixture.detectChanges();
      expect(icon().querySelector('.badge')).toBeNull();
    });
  });

  describe('Clocks section', () => {
    const guards = {
      id: 'g',
      name: 'Guards alerted',
      segments: 6,
      filled: 2,
      kind: 'DANGER',
      shown: true,
      pinned: true,
      playersFill: false,
    } as const;

    it("is the GM's after Handouts, and a player's once a clock is shown to them", () => {
      const gm = stripLabels(create(true, false).fixture.nativeElement);
      expect(gm.indexOf('Clocks section')).toBe(gm.indexOf('Handouts section') + 1);

      const { fixture } = create(false, false);
      expect(stripLabels(fixture.nativeElement)).not.toContain('Clocks section');
      fixture.componentRef.setInput('board', { clocks: [guards] } as unknown as BoardState);
      fixture.detectChanges();
      expect(stripLabels(fixture.nativeElement)).toContain('Clocks section');
    });

    it('opens at the clock picked on the board, marked', () => {
      const { fixture } = create(true, false);
      fixture.componentRef.setInput('board', { clocks: [guards] } as unknown as BoardState);
      fixture.detectChanges();

      fixture.componentInstance.showClock('g');
      fixture.detectChanges();

      const root = fixture.nativeElement as HTMLElement;
      expect(root.querySelector('.content > .head > .title')?.textContent?.trim()).toBe('Clocks');
      expect(root.querySelector('.clock-list li.focused')?.getAttribute('data-clock')).toBe('g');
    });
  });

  describe('Notes section', () => {
    const note = (id: string, title: string, revealed: boolean): Note => ({
      id,
      title,
      playerText: '',
      gmText: null,
      x: 0,
      y: 0,
      revealed,
    });
    const notes: Note[] = [
      note('n1', 'room 10', true),
      note('n2', 'Room 2', true),
      note('n3', 'Altar', false),
      note('n4', '', true),
      note('n5', 'cellar', true),
    ];

    function withNotes(isGm: boolean) {
      const created = create(isGm, false);
      created.fixture.componentRef.setInput('notes', notes);
      created.fixture.detectChanges();
      const buttons = open(created.fixture, 'Notes');
      const root = created.fixture.nativeElement as HTMLElement;
      const rows = () => [...root.querySelectorAll<HTMLElement>('.note-list li')];
      const titles = () => rows().map((r) => r.querySelector('.note-title')?.textContent?.trim());
      return { ...created, root, buttons, rows, titles };
    }

    it('lists every note of the map for the GM in alphabetical order, below Add note', () => {
      const { root, rows, titles } = withNotes(true);
      expect(
        [...root.querySelectorAll('.content button.add-note')].map((b) => b.textContent?.trim()),
      ).toEqual(['Add note']);
      expect(root.querySelector('.add-note + app-note-list .note-list')).not.toBeNull();
      expect(titles()).toEqual(['Untitled note', 'Altar', 'cellar', 'Room 2', 'room 10']);
      const altar = rows()[1];
      expect(altar.classList.contains('unpublished')).toBe(true);
      expect(altar.querySelector('[aria-label="Reveal Altar"]')).not.toBeNull();
      expect(rows()[2].querySelector('[aria-label="Hide cellar"]')).not.toBeNull();
      expect(
        rows()[0].querySelector('button.trash[aria-label="Delete Untitled note"]'),
      ).not.toBeNull();
    });

    it('lists only the published notes for players, without Add note', () => {
      const { buttons, titles, root } = withNotes(false);
      expect(buttons).toEqual([]);
      expect(titles()).toEqual(['Untitled note', 'cellar', 'Room 2', 'room 10']);
      expect(root.querySelector('.note-list button')).toBeNull();
    });

    it('opens a note on a double-click or Enter', () => {
      const { fixture, rows } = withNotes(false);
      const opened: string[] = [];
      fixture.componentInstance.noteOpened.subscribe((id) => opened.push(id));

      rows()[1].dispatchEvent(new MouseEvent('click'));
      expect(opened).toEqual([]);
      rows()[1].dispatchEvent(new MouseEvent('dblclick'));
      rows()[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      expect(opened).toEqual(['n5', 'n2']);
    });

    it('lets the GM reveal, hide and delete a note without opening it', () => {
      const { fixture, rows } = withNotes(true);
      const revealed: { id: string; revealed: boolean }[] = [];
      const deleted: string[] = [];
      const opened: string[] = [];
      fixture.componentInstance.noteRevealChange.subscribe((change) => revealed.push(change));
      fixture.componentInstance.noteDeleteRequested.subscribe((id) => deleted.push(id));
      fixture.componentInstance.noteOpened.subscribe((id) => opened.push(id));
      const button = (label: string) =>
        rows()
          .map((r) => r.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`))
          .find((b) => b)!;

      button('Reveal Altar').click();
      button('Hide cellar').click();
      button('Delete Room 2').click();
      for (const label of ['Reveal Altar', 'Delete Room 2']) {
        button(label).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
        button(label).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      }

      expect(revealed).toEqual([
        { id: 'n3', revealed: true },
        { id: 'n5', revealed: false },
      ]);
      expect(deleted).toEqual(['n2']);
      expect(opened).toEqual([]);
    });

    it('says to the GM when the map has no notes', () => {
      const { fixture } = create(true, false);
      open(fixture, 'Notes');
      expect(
        (fixture.nativeElement as HTMLElement)
          .querySelector('.note-list .empty')
          ?.textContent?.trim(),
      ).toBe('No notes on this map.');
    });
  });

  it('falls back to Play when the section remembered is not there for the viewer', () => {
    const gm = create(true, true);
    open(gm.fixture, 'Walls');
    const player = create(false, false).fixture.nativeElement as HTMLElement;
    expect(player.querySelector('.content > .head > .title')?.textContent?.trim()).toBe('Play');
  });

  const labeled = (buttons: HTMLButtonElement[], text: string) =>
    buttons.find((b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === text);

  it('puts the recalculate button last in the row of tools, only for the GM', () => {
    const { fixture, buttons } = create(true, true);
    // Move, the ruler, Fit view and Update FoW share one row of four, the templates and the move distances under it.
    const row = (fixture.nativeElement as HTMLElement).querySelector('.content .play-row')!;
    expect([...row.querySelectorAll('button')].map((b) => b.getAttribute('aria-label'))).toEqual([
      'Move',
      'Ruler',
      'Fit view',
      'Update FoW',
    ]);
    expect(buttons.slice(0, 4).every((b) => row.contains(b))).toBe(true);
    expect(row.nextElementSibling?.classList).toContain('templates');
    expect(row.nextElementSibling?.nextElementSibling?.classList).toContain('move-distances');
    expect(
      create(false, true).buttons.some((b) => b.getAttribute('aria-label') === 'Update FoW'),
    ).toBe(false);
  });

  describe("the GM's two Moves on a map with walls", () => {
    const row = (fixture: { nativeElement: HTMLElement }) => [
      ...fixture.nativeElement.querySelectorAll<HTMLButtonElement>('.content .play-row button'),
    ];
    const names = (buttons: HTMLButtonElement[]) =>
      buttons.map((b) => b.getAttribute('aria-label'));
    const pressed = (buttons: HTMLButtonElement[]) =>
      names(buttons.filter((b) => b.getAttribute('aria-pressed') === 'true'));
    function onWalls(isGm = true) {
      const { fixture } = create(isGm, true);
      fixture.componentRef.setInput('hasWalls', true);
      fixture.detectChanges();
      return fixture;
    }

    afterEach(() => TestBed.inject(SettingsService).setWallsStopMyDrags(false));

    it('stand side by side, one lit at a time, the one pressed remembered in the browser', () => {
      const fixture = onWalls();
      const settings = TestBed.inject(SettingsService);
      expect(names(row(fixture))).toEqual([
        'Move',
        'Move, walls stop',
        'Ruler',
        'Fit view',
        'Update FoW',
      ]);
      expect(pressed(row(fixture))).toEqual(['Move']);

      labeled(row(fixture), 'Move, walls stop')!.click();
      fixture.detectChanges();
      expect(pressed(row(fixture))).toEqual(['Move, walls stop']);
      expect(settings.wallsStopMyDrags()).toBe(true);
      expect(fixture.componentInstance.tool()).toBe('select');

      labeled(row(fixture), 'Move')!.click();
      fixture.detectChanges();
      expect(pressed(row(fixture))).toEqual(['Move']);
      expect(settings.wallsStopMyDrags()).toBe(false);
    });

    it('are both unlit with another tool in hand, and either takes Move back', () => {
      const fixture = onWalls();
      labeled(row(fixture), 'Move, walls stop')!.click();
      labeled(row(fixture), 'Ruler')!.click();
      fixture.detectChanges();
      expect(pressed(row(fixture))).toEqual(['Ruler']);

      fixture.componentRef.setInput('tool', 'select'); // as Move's key does
      fixture.detectChanges();
      expect(pressed(row(fixture))).toEqual(['Move, walls stop']);
    });

    it('say what walls do to a drag, and what Shift does', () => {
      const buttons = row(onWalls());
      expect(labeled(buttons, 'Move')!.title).toMatch(
        /^Move, through walls: .* have walls stop them\./,
      );
      expect(labeled(buttons, 'Move, walls stop')!.title).toMatch(
        /^Move, walls stop: .* Hold Shift while dragging to go through\./,
      );
      for (const name of ['Move', 'Move, walls stop']) {
        expect(labeled(buttons, name)!.title).toContain('Move tokens.');
      }
    });

    it('are one without walls, which leaves the choice remembered, and for a player', () => {
      const settings = TestBed.inject(SettingsService);
      settings.setWallsStopMyDrags(true);
      const { fixture } = create(true, true);
      expect(names(row(fixture))).toEqual(['Move', 'Ruler', 'Fit view', 'Update FoW']);
      labeled(row(fixture), 'Move')!.click();
      fixture.detectChanges();
      expect(pressed(row(fixture))).toEqual(['Move']);
      expect(labeled(row(fixture), 'Move')!.title).not.toContain('walls');
      expect(settings.wallsStopMyDrags()).toBe(true);

      const player = onWalls(false);
      expect(names(row(player))).toEqual(['Move', 'Ruler', 'Fit view']);
      expect(pressed(row(player))).toEqual(['Move']);
    });
  });

  it('is hidden without fog of war or with auto update, and asks for a recalculation when pressed', () => {
    expect(labeled(create(true, false).buttons, 'Update FoW')).toBeUndefined();
    const auto = create(true, true).fixture;
    auto.componentRef.setInput('autoRecalculateFog', true);
    auto.detectChanges();
    const autoLabels = [...auto.nativeElement.querySelectorAll('.content button:not(.pin)')].map(
      (b: Element) => b.getAttribute('aria-label'),
    );
    expect(autoLabels).not.toContain('Update FoW');
    expect(autoLabels).not.toContain('Reset FoW');

    const { fixture, buttons } = create(true, true);
    let requests = 0;
    fixture.componentInstance.recalculateFog.subscribe(() => requests++);
    labeled(buttons, 'Update FoW')!.click();
    expect(requests).toBe(1);
  });

  it('offers just Update FoW in Play: the reset of explored areas is in the Map section', () => {
    const { buttons } = create(true, true);
    expect(buttons.map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim())).toEqual([
      'Move',
      'Ruler',
      'Fit view',
      'Update FoW',
      ...TEMPLATE_LABELS,
    ]);
    expect(labeled(buttons, 'Reset FoW')).toBeUndefined();
  });

  it('keeps the drawing tools in a section and offers walls, doors and secret doors', () => {
    const { fixture } = create(true, true);
    const root = fixture.nativeElement as HTMLElement;
    const content = () => root.querySelector('.content') as HTMLElement;

    open(fixture, 'Draw');
    const drawTools = [...content().querySelectorAll('.compact button')].map((b) =>
      b.getAttribute('aria-label'),
    );
    expect(drawTools).toEqual([
      'Select lines',
      'Draw',
      'Line',
      'Grid line',
      'Erase drawings',
      'Erase parts',
    ]);
    // The clear buttons say in words what they clear.
    const clear = [...content().querySelectorAll('.clear-row button')];
    expect(clear.map((b) => [b.getAttribute('aria-label'), b.textContent?.trim()])).toEqual([
      ['Clear my drawings', 'Mine'],
      ['Clear player drawings', "Players'"],
      ['Clear all drawings', 'All'],
    ]);

    const walls = open(fixture, 'Walls');
    labeled(walls, 'Secret door')!.click();
    expect(fixture.componentInstance.tool()).toBe('secret');
    labeled(walls, 'Window')!.click();
    expect(fixture.componentInstance.tool()).toBe('window');

    const wallTools = [...content().querySelectorAll('.compact button')];
    expect(wallTools.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Select walls',
      'Wall',
      'Freehand wall',
      'Rectangle room',
      'Circle wall',
      'Door',
      'Secret door',
      'Window',
      'Erase walls',
      'Erase wall parts',
    ]);
    (wallTools[4] as HTMLButtonElement).click();
    expect(fixture.componentInstance.tool()).toBe('circle-wall');
    (wallTools[3] as HTMLButtonElement).click();
    expect(fixture.componentInstance.tool()).toBe('room-wall');
    (wallTools[2] as HTMLButtonElement).click();
    expect(fixture.componentInstance.tool()).toBe('freehand-wall');
    (wallTools[0] as HTMLButtonElement).click();
    expect(fixture.componentInstance.tool()).toBe('wall-select');

    labeled(walls, 'Erase walls')!.click();
    expect(fixture.componentInstance.tool()).toBe('wall-eraser');
    labeled(walls, 'Erase wall parts')!.click();
    expect(fixture.componentInstance.tool()).toBe('wall-part-eraser');

    labeled(open(fixture, 'Notes'), 'Add note')!.click();
    expect(fixture.componentInstance.tool()).toBe('note');
  });

  it('says under a tool row how to use the picked tool, or to pick one', () => {
    const { fixture } = create(true, true);
    const root = fixture.nativeElement as HTMLElement;
    const caption = () => root.querySelector('.content .tool-caption')?.textContent?.trim();

    const draw = open(fixture, 'Draw');
    expect(caption()).toBe('Draw: drag on the board to draw freehand.');
    fixture.componentInstance.tool.set('select');
    fixture.detectChanges();
    expect(caption()).toBe('Pick a tool above; hover one to read what it does.');
    labeled(draw, 'Line')!.click();
    fixture.detectChanges();
    expect(caption()).toBe('Line: click to drop connected segments; Escape ends the line.');

    const walls = open(fixture, 'Walls');
    labeled(walls, 'Door')!.click();
    fixture.detectChanges();
    expect(caption()).toBe('Door: click where it starts and where it ends.');

    const notes = open(fixture, 'Notes');
    expect(caption()).toBeUndefined();
    labeled(notes, 'Add note')!.click();
    fixture.detectChanges();
    expect(caption()).toBe(
      'Add note: click the board to drop a note; players see it once you reveal it.',
    );
  });

  it('lets players draw, erase and clear player drawings, but nothing else', () => {
    const { fixture, buttons: play } = create(false, false);
    const root = fixture.nativeElement as HTMLElement;

    // Notes and Handouts come once there is something in them for the player.
    expect(stripLabels(root)).toEqual(['Play section', 'Draw section', 'Sheet section']);
    const buttons = [...play, ...open(fixture, 'Draw')];
    const labels = buttons.map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim());
    expect(labels).toContain('Move');
    expect(labels).toContain('Draw');
    expect(labels).toContain('Erase drawings');
    expect(labels).toContain('Erase parts');
    expect(labels).toContain('Clear my drawings');
    expect(labels).toContain('Clear player drawings');
    expect(labels).not.toContain('Clear all drawings');
    expect(labels).toContain('Fit view');
  });

  describe('Draw section', () => {
    beforeEach(() => localStorage.setItem('rrpg.toolbarSection', 'Draw'));

    it('grays out the clear buttons when there is nothing they could clear', () => {
      const none = create(true, false, { all: false, players: false }).buttons;
      expect(labeled(none, 'Clear player drawings')?.disabled).toBe(true);
      expect(labeled(none, 'Clear all drawings')?.disabled).toBe(true);
      expect(labeled(none, 'Clear my drawings')?.disabled).toBe(true);
      expect(
        labeled(
          create(false, false, { all: true, players: true, mine: true }).buttons,
          'Clear my drawings',
        )?.disabled,
      ).toBe(false);

      // Only GM drawings: the player button has nothing to do, the GM button does.
      const gmOnly = create(true, false, { all: true, players: false }).buttons;
      expect(labeled(gmOnly, 'Clear player drawings')?.disabled).toBe(true);
      expect(labeled(gmOnly, 'Clear all drawings')?.disabled).toBe(false);

      const mixed = create(true, false, { all: true, players: true }).buttons;
      expect(labeled(mixed, 'Clear player drawings')?.disabled).toBe(false);
      expect(labeled(mixed, 'Clear all drawings')?.disabled).toBe(false);

      expect(
        labeled(
          create(false, false, { all: true, players: false }).buttons,
          'Clear player drawings',
        )?.disabled,
      ).toBe(true);
    });

    it('asks for the three kinds of clearing separately', () => {
      const { fixture, buttons } = create(true, false, { all: true, players: true, mine: true });
      const asked: string[] = [];
      fixture.componentInstance.clearMyDrawings.subscribe(() => asked.push('mine'));
      fixture.componentInstance.clearPlayerDrawings.subscribe(() => asked.push('players'));
      fixture.componentInstance.clearAllDrawings.subscribe(() => asked.push('all'));

      labeled(buttons, 'Clear player drawings')!.click();
      labeled(buttons, 'Clear all drawings')!.click();
      labeled(buttons, 'Clear my drawings')!.click();

      expect(asked).toEqual(['players', 'all', 'mine']);
    });

    /** The draw palette, whose recently used colors the tests feed directly. */
    const drawPalette = (fixture: ReturnType<typeof create>['fixture']) =>
      fixture.debugElement.queryAll(By.directive(ColorPalette))[0]
        .componentInstance as ColorPalette;

    it('offers five preset colors on the first palette row and sets the color when one is clicked', () => {
      const { fixture } = create(true, true);
      const root = fixture.nativeElement as HTMLElement;

      const preset = swatches(root)
        .slice(0, 5)
        .map((b) => b.getAttribute('aria-label'));
      expect(preset).toEqual([
        'Use color #000000',
        'Use color #ffffff',
        'Use color #ff0000',
        'Use color #008000',
        'Use color #0000ff',
      ]);

      swatches(root)[2].click();
      expect(fixture.componentInstance.penColor()).toBe('#ff0000');
    });

    it('offers opacity for the drawing color', () => {
      const { fixture } = create(true, true);
      const root = fixture.nativeElement as HTMLElement;
      root.querySelector<HTMLButtonElement>('app-color-palette button.trigger')!.click();
      fixture.detectChanges();
      expect(root.querySelector('[role=dialog] input[aria-label="Opacity"]')).not.toBeNull();
    });

    it('uses the configured maximum pencil width', () => {
      const { fixture } = create(true, true);
      fixture.componentRef.setInput('maxPenWidth', 100);
      fixture.detectChanges();

      const width = (fixture.nativeElement as HTMLElement).querySelector(
        'input[type=range]',
      ) as HTMLInputElement;
      expect(width.max).toBe('100');
    });

    it('remembers the last five used colors on the second palette row, newest first', () => {
      const { fixture } = create(true, true);
      const root = fixture.nativeElement as HTMLElement;

      // Six different colors picked; only the five most recent are kept.
      for (const c of ['#111111', '#222222', '#333333', '#444444', '#555555', '#666666']) {
        drawPalette(fixture)['recordColor'](c);
      }
      fixture.detectChanges();

      const recent = swatches(root)
        .slice(5)
        .map((b) => b.getAttribute('aria-label')?.replace('Use color ', ''));
      expect(recent).toEqual(['#666666', '#555555', '#444444', '#333333', '#222222']);

      // Re-using a color moves it to the front without duplicating it.
      drawPalette(fixture)['recordColor']('#333333');
      fixture.detectChanges();
      const reordered = swatches(root)
        .slice(5)
        .map((b) => b.getAttribute('aria-label')?.replace('Use color ', ''));
      expect(reordered).toEqual(['#333333', '#666666', '#555555', '#444444', '#222222']);
    });

    it('seeds the second palette row with the starting color', () => {
      const { fixture } = create(true, true);
      const root = fixture.nativeElement as HTMLElement;
      // Five preset buttons plus the one starting color, and no empty places for the colors not used yet.
      expect(swatches(root)).toHaveLength(6);
      expect(root.querySelectorAll('.content .swatch.empty')).toHaveLength(0);
      expect(swatches(root)[5].title).toBe('Recently used: #ff3b30');
      const recent = swatches(root)
        .slice(5)
        .map((b) => b.getAttribute('aria-label')?.replace('Use color ', ''));
      expect(recent).toEqual(['#ff3b30']);
    });

    it('never keeps a preset color in the recent row', () => {
      const { fixture } = create(true, true);
      const root = fixture.nativeElement as HTMLElement;
      drawPalette(fixture)['recordColor']('#FF0000'); // a preset, in any case
      fixture.detectChanges();
      const recent = swatches(root)
        .slice(5)
        .map((b) => b.getAttribute('aria-label')?.replace('Use color ', ''));
      // Still only the (non-preset) starting color; the preset was ignored.
      expect(recent).toEqual(['#ff3b30']);
    });

    it('takes the freehand tool when a drawing color is picked and no draw tool was used yet', () => {
      const { fixture } = create(true, true);
      swatches(fixture.nativeElement)[2].click();
      expect(fixture.componentInstance.tool()).toBe('pen');
    });

    it('takes the last used draw tool when a drawing color is picked, also from the eraser', () => {
      const { fixture, buttons } = create(true, true);
      const root = fixture.nativeElement as HTMLElement;
      labeled(buttons, 'Grid line')!.click();
      fixture.detectChanges();
      labeled(buttons, 'Erase drawings')!.click();
      fixture.detectChanges();

      swatches(root)[1].click();
      expect(fixture.componentInstance.tool()).toBe('grid-line');

      // A draw tool already in hand is kept.
      labeled(buttons, 'Line')!.click();
      fixture.detectChanges();
      swatches(root)[0].click();
      expect(fixture.componentInstance.tool()).toBe('line');
    });
  });

  describe('arrow keys', () => {
    it('take the next drawing tool in the grid, also with another section shown', () => {
      const { fixture } = create(true, true, { all: true, players: true, mine: true });
      const toolbar = fixture.componentInstance;
      toolbar.tool.set('pen');
      expect(toolbar.arrowKey(1, 0, false)).toBe(true);
      expect(toolbar.tool()).toBe('line');
      toolbar.tool.set('eraser');
      toolbar.arrowKey(1, 0, false);
      expect(toolbar.tool()).toBe('part-eraser');
      toolbar.arrowKey(1, 0, false); // the clear buttons follow; nothing to take
      expect(toolbar.tool()).toBe('part-eraser');
      toolbar.arrowKey(0, 1, false); // the row below has only clear buttons
      expect(toolbar.tool()).toBe('part-eraser');
      toolbar.arrowKey(0, -1, false); // it is first in its row
      expect(toolbar.tool()).toBe('pen');
      toolbar.tool.set('eraser');
      toolbar.arrowKey(-1, 0, false);
      expect(toolbar.tool()).toBe('grid-line');
    });

    it('move up and down the rows of wall tools', () => {
      const toolbar = create(true, true).fixture.componentInstance;
      // Four a row: Select walls, Wall, Freehand wall, Rectangle room; Circle wall, Door, Secret door, Window; Erase
      // walls, Erase wall parts.
      toolbar.tool.set('room-wall');
      toolbar.arrowKey(0, 1, false);
      expect(toolbar.tool()).toBe('window');
      toolbar.arrowKey(1, 0, false);
      expect(toolbar.tool()).toBe('wall-eraser');
      toolbar.arrowKey(-1, 0, false);
      toolbar.arrowKey(0, -1, false);
      expect(toolbar.tool()).toBe('room-wall');
      toolbar.tool.set('door');
      toolbar.arrowKey(0, 1, false);
      expect(toolbar.tool()).toBe('wall-part-eraser');
      toolbar.arrowKey(0, -1, false);
      toolbar.arrowKey(0, -1, false);
      expect(toolbar.tool()).toBe('wall');
    });

    it('say with every eraser what Shift makes of it', () => {
      const { fixture } = create(true, true);
      const title = (buttons: HTMLButtonElement[], label: string) => labeled(buttons, label)!.title;
      const draw = open(fixture, 'Draw');
      expect(title(draw, 'Erase drawings')).toContain('hold Shift for Erase parts');
      expect(title(draw, 'Erase parts')).toContain('Hold Shift for Erase drawings');
      const walls = open(fixture, 'Walls');
      expect(title(walls, 'Erase walls')).toContain('hold Shift for Erase wall parts');
      expect(title(walls, 'Erase wall parts')).toContain('Hold Shift for Erase walls');
    });

    it('do nothing without a draw or wall tool in hand, or the right to use it', () => {
      const gm = create(true, true).fixture.componentInstance;
      expect(gm.arrowKey(1, 0, false)).toBe(false); // Move
      gm.tool.set('note');
      expect(gm.arrowKey(1, 0, true)).toBe(false);
      expect(gm.tool()).toBe('note');

      const player = create(false, false, { all: false, players: false }, false).fixture
        .componentInstance;
      player.tool.set('pen');
      expect(player.arrowKey(1, 0, false)).toBe(false);
    });

    it('step through the palette with Shift, taking the drawing tool back from the eraser', () => {
      const toolbar = create(true, true).fixture.componentInstance;
      toolbar.penColor.set('#000000');
      toolbar.tool.set('eraser');
      toolbar.arrowKey(1, 0, true);
      expect(toolbar.penColor()).toBe('#ffffff');
      expect(toolbar.tool()).toBe('pen');
      toolbar.arrowKey(0, 1, true); // to the recent row: the color first used
      expect(toolbar.penColor()).toBe('#ff3b30');
      toolbar.arrowKey(1, 0, true); // the rest of the row is empty
      expect(toolbar.penColor()).toBe('#ff3b30');
      toolbar.arrowKey(0, -1, true);
      expect(toolbar.penColor()).toBe('#000000');
    });

    it('change the color and width of the drawings selected with the line select tool', () => {
      localStorage.setItem('rrpg.toolbarSection', 'Draw');
      const { fixture } = create(true, true);
      const toolbar = fixture.componentInstance;
      const root = fixture.nativeElement as HTMLElement;
      const styled = vi.fn();
      toolbar.strokesStyled.subscribe(styled);
      toolbar.tool.set('line-select');
      fixture.componentRef.setInput('selectedStrokes', [
        { id: 'l1', color: '#000000', width: 4, points: [0, 0, 1, 1], playerDrawn: false },
      ]);
      fixture.detectChanges();

      const width = root.querySelector<HTMLInputElement>('input[type=range]')!;
      width.value = '9';
      width.dispatchEvent(new Event('input'));
      width.dispatchEvent(new Event('change'));
      expect(styled).toHaveBeenLastCalledWith({ width: 9 });
      const swatch = [
        ...root.querySelectorAll<HTMLButtonElement>('button[aria-label^="Use color"]'),
      ][0];
      swatch.click();
      expect(styled).toHaveBeenLastCalledWith({ color: expect.any(String) });
      expect(toolbar.tool()).toBe('line-select');

      // Without drawings selected, a color means drawing, and a width only the lines to come.
      fixture.componentRef.setInput('selectedStrokes', []);
      fixture.detectChanges();
      width.dispatchEvent(new Event('change'));
      swatch.click();
      expect(styled).toHaveBeenCalledTimes(2);
      expect(toolbar.tool()).toBe('pen');
      localStorage.removeItem('rrpg.toolbarSection');
    });

    it('change the look of the walls selected with the wall select tool, showing what they share', () => {
      localStorage.setItem('rrpg.toolbarSection', 'Walls');
      const { fixture } = create(true, true);
      const toolbar = fixture.componentInstance;
      const root = fixture.nativeElement as HTMLElement;
      const inGroup = (group: string, label: string) =>
        [
          ...root.querySelectorAll<HTMLInputElement>(`[aria-label="${group}"] input[type=radio]`),
        ].find((b) => b.getAttribute('aria-label')!.startsWith(label))!;
      const styled = vi.fn();
      toolbar.wallsStyled.subscribe(styled);
      const wall = (id: string, fields: Partial<Wall>): Wall => ({
        id,
        x1: 0,
        y1: 0,
        x2: 70,
        y2: 0,
        kind: 'WALL',
        doorOpen: false,
        revealed: false,
        color: '#000000',
        ...fields,
      });
      toolbar.tool.set('wall-select');
      fixture.componentRef.setInput('selectedWalls', [
        wall('a', { thickness: 'THICK', cap: 'BUTT' }),
        wall('b', { thickness: 'THICK', cap: 'SQUARE' }),
      ]);
      fixture.detectChanges();

      // What they share is shown as picked; where they differ, nothing is.
      expect(inGroup('Wall thickness', 'Thick').checked).toBe(true);
      expect(inGroup('Wall thickness', 'Thin').checked).toBe(false);
      expect(
        [...root.querySelectorAll<HTMLInputElement>('[aria-label="Wall ends"] input')].some(
          (b) => b.checked,
        ),
      ).toBe(false);

      // Picking changes them, and keeps the select tool in hand.
      inGroup('Wall thickness', 'Medium').click();
      inGroup('Wall ends', 'Wall ends round').click();
      expect(styled.mock.calls).toEqual([[{ thickness: 'MEDIUM' }], [{ cap: 'ROUND' }]]);
      expect(toolbar.tool()).toBe('wall-select');
      root.querySelector<HTMLButtonElement>('[aria-label="Use color #8b8680"]')!.click();
      expect(styled).toHaveBeenLastCalledWith({ color: '#8b8680' });
      expect(toolbar.tool()).toBe('wall-select');

      // Without walls selected, picking is for the walls to come, and takes up the wall tool.
      fixture.componentRef.setInput('selectedWalls', []);
      fixture.detectChanges();
      inGroup('Wall thickness', 'Thin').click();
      expect(styled).toHaveBeenCalledTimes(3);
      expect(toolbar.tool()).toBe('wall');
      localStorage.removeItem('rrpg.toolbarSection');
    });

    it('pick how walls end under their thickness, round at first, taking up the wall tool', () => {
      localStorage.setItem('rrpg.toolbarSection', 'Walls');
      const { fixture } = create(true, true);
      const toolbar = fixture.componentInstance;
      const root = fixture.nativeElement as HTMLElement;
      const groups = [...root.querySelectorAll('[role=radiogroup]')].map((g) =>
        g.getAttribute('aria-label'),
      );
      expect(groups.indexOf('Wall ends')).toBe(groups.indexOf('Wall thickness') + 1);
      const button = (label: string) =>
        [...root.querySelectorAll<HTMLInputElement>('[aria-label="Wall ends"] input')].find((b) =>
          b.getAttribute('aria-label')!.startsWith(label),
        )!;
      expect(toolbar.wallCap()).toBe('ROUND');
      expect(button('Wall ends round').checked).toBe(true);
      toolbar.tool.set('pen');

      button('Wall ends flat, right').click();
      fixture.detectChanges();

      expect(toolbar.wallCap()).toBe('BUTT');
      expect(button('Wall ends flat, right').checked).toBe(true);
      expect(button('Wall ends round').checked).toBe(false);
      expect(toolbar.tool()).toBe('wall');
      button('Wall ends flat, half').click();
      expect(toolbar.wallCap()).toBe('SQUARE');
      localStorage.removeItem('rrpg.toolbarSection');
    });

    it('pick how thick walls are drawn under the wall colors, thin at first, taking up the wall tool', () => {
      localStorage.setItem('rrpg.toolbarSection', 'Walls');
      const { fixture } = create(true, true);
      const toolbar = fixture.componentInstance;
      const root = fixture.nativeElement as HTMLElement;
      const button = (label: string) =>
        [...root.querySelectorAll<HTMLInputElement>('[aria-label="Wall thickness"] input')].find(
          (b) => b.getAttribute('aria-label')!.startsWith(label),
        )!;
      expect(toolbar.wallThickness()).toBe('THIN');
      expect(button('Thin').checked).toBe(true);
      toolbar.tool.set('pen');

      button('Thick').click();
      fixture.detectChanges();

      expect(toolbar.wallThickness()).toBe('THICK');
      expect(button('Thick').checked).toBe(true);
      expect(button('Thin').checked).toBe(false);
      expect(toolbar.tool()).toBe('wall');
      button('Medium').click();
      expect(toolbar.wallThickness()).toBe('MEDIUM');
      localStorage.removeItem('rrpg.toolbarSection');
    });

    it('step through the wall palette with Shift while building', () => {
      const toolbar = create(true, true).fixture.componentInstance;
      toolbar.tool.set('door');
      toolbar.arrowKey(1, 0, true);
      expect(toolbar.wallColor()).toBe('#8b8680');
      expect(toolbar.tool()).toBe('door');
    });

    it('keep the keyboard focus on the tool in hand when it is on a tool button', () => {
      localStorage.setItem('rrpg.toolbarSection', 'Draw');
      const { fixture } = create(true, true);
      const draw = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
        'button[aria-label="Draw"]',
      )!;
      draw.click();
      draw.focus();
      fixture.componentInstance.arrowKey(1, 0, false);
      expect(document.activeElement?.getAttribute('aria-label')).toBe('Line');
    });

    it('leave the arrows to a focused slider, which they move', () => {
      localStorage.setItem('rrpg.toolbarSection', 'Draw');
      const { fixture } = create(true, true);
      const toolbar = fixture.componentInstance;
      toolbar.tool.set('pen');
      const width = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(
        'input[type="range"]',
      )!;
      width.focus();
      expect(toolbar.arrowKey(1, 0, false)).toBe(false);
      expect(toolbar.tool()).toBe('pen');
      width.blur();
      expect(toolbar.arrowKey(1, 0, false)).toBe(true);
    });
  });

  describe('Walls section', () => {
    beforeEach(() => localStorage.setItem('rrpg.toolbarSection', 'Walls'));

    it('offers the GM a wall palette, defaulting to the first wall color', () => {
      const { fixture } = create(true, true);
      const wallSwatches = swatches(fixture.nativeElement);

      expect(wallSwatches.map((b) => b.getAttribute('title'))).toEqual([
        '#000000',
        '#8b8680',
        '#c19a49',
        '#6b4f2a',
        '#4a4f55',
      ]);
      expect(fixture.componentInstance.wallColor()).toBe('#000000');

      wallSwatches[3].click();
      expect(fixture.componentInstance.wallColor()).toBe('#6b4f2a');
      expect(fixture.componentInstance.penColor()).toBe('#ff3b30'); // the drawing color is separate
    });

    it('lets wall colors be see-through, down to not drawn at all, with an opacity slider', () => {
      const { fixture } = create(true, true);
      const root = fixture.nativeElement as HTMLElement;
      root.querySelector<HTMLButtonElement>('app-color-palette button.trigger')!.click();
      fixture.detectChanges();
      expect(root.querySelector('[role=dialog]')).not.toBeNull();
      expect(root.querySelector('[role=dialog] input[aria-label="Opacity"]')).not.toBeNull();
    });

    it('takes the last used wall tool when a wall color is picked', () => {
      const { fixture, buttons } = create(true, true);
      const wallSwatches = () => swatches(fixture.nativeElement);

      wallSwatches()[1].click();
      expect(fixture.componentInstance.tool()).toBe('wall');

      labeled(buttons, 'Door')!.click();
      fixture.detectChanges();
      labeled(buttons, 'Erase walls')!.click();
      fixture.detectChanges();
      wallSwatches()[2].click();
      expect(fixture.componentInstance.tool()).toBe('door');
    });
  });

  it('hides the drawing tools from players until the GM allows drawing', () => {
    localStorage.setItem('rrpg.toolbarSection', 'Draw');
    const noDrawing = create(false, false, { all: false, players: false }, false);
    expect(stripLabels(noDrawing.fixture.nativeElement)).toEqual(['Play section', 'Sheet section']);
    expect(
      noDrawing.buttons.map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim()),
    ).toEqual(['Move', 'Ruler', 'Fit view', ...TEMPLATE_LABELS]);

    // Select lines, Draw, Line, Grid line, Erase drawings, Erase parts, Clear my drawings, Clear player drawings, the color
    // picker, five preset swatches and the seeded starting-color swatch.
    expect(create(false, false, { all: false, players: false }, true).buttons).toHaveLength(15);
  });
});
