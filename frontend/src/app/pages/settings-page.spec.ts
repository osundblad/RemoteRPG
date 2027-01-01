import { signal, WritableSignal } from '@angular/core';
import { provideBoardStore } from '../../testing/board-store';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withHashLocation } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardStore } from '../core/board.store';
import { SessionInfo, SessionSettings } from '../core/models';
import { DEFAULT_PALETTES, SettingsService } from '../core/settings.service';
import { pickColor } from '../../testing/dom-helpers';
import { AuthService } from '../core/auth.service';
import { SettingsPage } from './settings-page';

const rules: SessionSettings = {
  playersMoveAnyPc: false,
  playersAddTokens: true,
  playersDraw: true,
  doorThickness: 16,
  tokenSnap: 'FREE',
};

describe('SettingsPage', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  /**
   * Sets up the page's world: in a campaign (as its GM or a player) or in none, and whether the user may run games of
   * their own (outside a campaign that decides the GM's tabs).
   */
  function configure(isGm: boolean, inCampaign = true, canHost = true) {
    const updateSettings = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        ...provideBoardStore({
          isGm: signal(isGm),
          board: signal({ settings: rules, sessionName: 'Dragons' }),
          me: signal(inCampaign ? ({ sessionId: 's' } as SessionInfo) : null),
          updateSettings,
        }),
        provideRouter([], withHashLocation()),
        ...(canHost ? [] : [{ provide: AuthService, useValue: { canHost: signal(false) } }]),
      ],
    });
    return updateSettings;
  }

  function create(isGm: boolean, inCampaign = true) {
    return mount(configure(isGm, inCampaign));
  }

  /** Settings as the home page's account menu opens it, with the tab's store in a campaign or not. */
  async function createFromHome(options: {
    inCampaign?: boolean;
    isGm?: boolean;
    canHost?: boolean;
  }) {
    const updateSettings = configure(
      options.isGm ?? false,
      options.inCampaign ?? false,
      options.canHost ?? true,
    );
    await TestBed.inject(Router).navigateByUrl('/?from=home');
    return mount(updateSettings);
  }

  function mount(updateSettings: ReturnType<typeof vi.fn>) {
    const navigate = vi.fn(async () => true);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockImplementation(navigate);
    const fixture = TestBed.createComponent(SettingsPage);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const tab = (label: string) =>
      [...root.querySelectorAll('[role=tab]')].find(
        (t) => t.textContent?.trim() === label,
      ) as HTMLButtonElement;
    const open = (label: string) => {
      tab(label).click();
      fixture.detectChanges();
    };
    return {
      fixture,
      root,
      tab,
      open,
      updateSettings,
      navigate,
      settings: TestBed.inject(SettingsService),
    };
  }

  const rows = (root: HTMLElement) =>
    [...root.querySelectorAll('.rows li')].map((li) =>
      li.querySelector('span')?.textContent?.trim(),
    );
  const headings = (root: HTMLElement) =>
    [...root.querySelectorAll('h2')].map((h) => h.textContent?.trim());
  const backLink = (root: HTMLElement) => root.querySelector('a.back');

  const tabLabels = (root: HTMLElement) =>
    [...root.querySelectorAll('[role=tab]')].map((t) => t.textContent?.trim());

  it('has a keyboard shortcuts tab, shown first, then draw and build, maps, tokens, new campaigns and misc', () => {
    const { root, tab } = create(true);
    expect(tabLabels(root)).toEqual([
      'Keyboard shortcuts',
      'Draw',
      'Maps',
      'Tokens',
      'New campaigns',
      'Misc',
    ]);
    expect(tab('Keyboard shortcuts').getAttribute('aria-selected')).toBe('true');
    expect(tab('Draw').getAttribute('aria-selected')).toBe('false');
    expect(root.querySelector('[role=tabpanel]')?.getAttribute('aria-labelledby')).toBe(
      tab('Keyboard shortcuts').id,
    );
    expect(rows(root)).toContain('Move');
    expect(root.querySelector('app-palette-editor')).toBeNull();
  });

  it('moves between the tabs with the arrow keys', () => {
    const { fixture, tab } = create(true);
    tab('Keyboard shortcuts').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
    );
    fixture.detectChanges();
    expect(tab('Draw').getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tab('Draw'));
  });

  it('opens again on the tab it was left on, in this browser tab', () => {
    const first = create(true);
    first.open('Tokens');
    TestBed.resetTestingModule();

    const { tab } = create(true);
    expect(tab('Tokens').getAttribute('aria-selected')).toBe('true');
    expect(localStorage.getItem('rrpg.settingsView')).toBeNull();
  });

  it('opens on the first tab when the one it was left on is for the GM only, or gone', () => {
    sessionStorage.setItem('rrpg.settingsView', JSON.stringify({ tab: 'maps' }));
    expect(create(false).tab('Keyboard shortcuts').getAttribute('aria-selected')).toBe('true');
    TestBed.resetTestingModule();
    sessionStorage.setItem('rrpg.settingsView', JSON.stringify({ tab: 'campaign' }));
    expect(create(true).tab('Keyboard shortcuts').getAttribute('aria-selected')).toBe('true');
  });

  it('sends the GM to the Campaign page for what is set up for the whole campaign, which players are not told about', () => {
    const gm = create(true).root.querySelector('.campaign-link a');
    expect(gm?.getAttribute('href')).toBe('#/campaign');
    TestBed.resetTestingModule();
    expect(create(false).root.querySelector('.campaign-link')).toBeNull();
  });

  it('hides the maps tab from players and skips it with the arrow keys', () => {
    const { fixture, root, tab } = create(false);
    expect(tabLabels(root)).toEqual([
      'Keyboard shortcuts',
      'Draw',
      'Tokens',
      'New campaigns',
      'Misc',
    ]);
    tab('Keyboard shortcuts').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }),
    );
    fixture.detectChanges();
    expect(tab('Misc').getAttribute('aria-selected')).toBe('true');
  });

  it('sets on the misc tab what selecting on the board does to the side panel, showing its section by default', () => {
    const { fixture, root, open, settings } = create(false);
    open('Misc');
    const radios = [...root.querySelectorAll<HTMLInputElement>('input[type=radio]')];
    expect(radios.map((r) => r.parentElement?.textContent?.trim())).toEqual([
      'Show its section, and open the side panel if it is hidden',
      'Show its section only while the side panel is open',
      'Leave the side panel as it is',
    ]);
    expect(radios.map((r) => r.checked)).toEqual([true, false, false]);

    radios[2].click();
    fixture.detectChanges();
    expect(settings.selectionFollow()).toBe('never');
    expect(JSON.parse(localStorage.getItem('rrpg.settings')!).selectionFollow).toBe('never');
  });

  it('turns ping on long click off and on again on the misc tab, for players too; on by default', () => {
    for (const isGm of [true, false]) {
      const { fixture, root, open, settings } = create(isGm);
      open('Misc');
      const box = root.querySelector<HTMLInputElement>('[aria-label="Ping on long click"]')!;
      expect(box.checked).toBe(true);

      box.click();
      fixture.detectChanges();
      expect(settings.pingOnHold()).toBe(false);
      expect(JSON.parse(localStorage.getItem('rrpg.settings')!).pingOnHold).toBe(false);

      box.click();
      fixture.detectChanges();
      expect(settings.pingOnHold()).toBe(true);
      TestBed.resetTestingModule();
    }
  });

  it('has uploads show the picture tool on the misc tab, for players too; off by default', () => {
    for (const isGm of [true, false]) {
      localStorage.clear();
      const { root, open, settings } = create(isGm);
      open('Misc');
      const box = root.querySelector<HTMLInputElement>(
        '[aria-label="Show the picture tool when I upload a picture"]',
      )!;
      expect(box.checked).toBe(false);
      box.click();
      expect(settings.pictureToolAtUploads()).toBe(true);
      TestBed.resetTestingModule();
    }
  });

  it('puts the background and grid palettes on the maps tab', () => {
    const { fixture, root, open, settings } = create(true);
    open('Maps');
    expect(headings(root)).toEqual(['Background palette', 'Grid palette']);
    pickColor(
      fixture,
      root.querySelector('[aria-label="Grid palette color 4"]') as HTMLButtonElement,
      '#0a0b0c',
    );
    expect(settings.gridPaletteColors()[3]).toBe('#0a0b0c');
    expect(JSON.parse(localStorage.getItem('rrpg.settings')!).gridPaletteColors[3]).toBe('#0a0b0c');
    pickColor(
      fixture,
      root.querySelector('[aria-label="Background palette color 2"]') as HTMLButtonElement,
      '#102030',
    );
    expect(settings.backgroundPaletteColors()[1]).toBe('#102030');
  });

  it('puts the PC/NPC and object palettes on the tokens tab', () => {
    const { fixture, root, open, settings } = create(true);
    open('Tokens');
    expect(headings(root)).toEqual(['PC/NPC palette', 'Move distances', 'Object palette']);
    pickColor(
      fixture,
      root.querySelector('[aria-label="PC/NPC palette color 1"]') as HTMLButtonElement,
      '#aa0000',
    );
    pickColor(
      fixture,
      root.querySelector('[aria-label="Object palette color 5"]') as HTMLButtonElement,
      '#00aa00',
    );
    expect(settings.tokenPaletteColors()[0]).toBe('#aa0000');
    expect(settings.objectPaletteColors()[4]).toBe('#00aa00');
    expect(JSON.parse(localStorage.getItem('rrpg.settings')!).tokenPaletteColors[0]).toBe(
      '#aa0000',
    );

    (root.querySelector('[aria-label="Reset PC/NPC palette"]') as HTMLButtonElement).click();
    expect(settings.tokenPaletteColors()).toEqual([...DEFAULT_PALETTES.token]);
    expect(settings.objectPaletteColors()[4]).toBe('#00aa00');
  });

  it('sets how strongly partly covered PC/NPC names show on the tokens tab, for players too; 30% at first', () => {
    for (const isGm of [true, false]) {
      const { fixture, root, open, settings } = create(isGm);
      open('Tokens');
      const label = [...root.querySelectorAll('label')].find((l) =>
        l.textContent?.includes('Partly covered PC/NPC names'),
      )!;
      const slider = label.querySelector<HTMLInputElement>('input[type=range]')!;
      expect([slider.min, slider.max, slider.step, slider.value]).toEqual(['0', '100', '5', '30']);
      expect(label.textContent).toContain('30%');

      slider.value = '0';
      slider.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(settings.fadedNameOpacity()).toBe(0);
      expect(label.textContent).toContain('0%');
      expect(JSON.parse(localStorage.getItem('rrpg.settings')!).fadedNameOpacity).toBe(0);
      TestBed.resetTestingModule();
      localStorage.clear();
    }
  });

  it('picks which move distances show on the tokens tab, for players too; Off at first', () => {
    for (const isGm of [true, false]) {
      const { fixture, root, open, settings } = create(isGm);
      open('Tokens');
      const group = [...root.querySelectorAll('fieldset')].find((f) =>
        f.querySelector('legend')?.textContent?.includes('Move distances'),
      )!;
      expect(group.textContent).toContain('A dragged PC or NPC shows how far it went');
      const radios = [...group.querySelectorAll<HTMLInputElement>('input[type=radio]')];
      expect(radios.map((r) => r.closest('label')?.textContent?.trim())).toEqual([
        'Off',
        'Mine: my own drags',
        "All: every drag I see, the others' too",
      ]);
      expect(radios.map((r) => r.checked)).toEqual([true, false, false]);

      radios[1].click();
      fixture.detectChanges();
      expect(settings.moveDistances()).toBe('OWN');
      expect(JSON.parse(localStorage.getItem('rrpg.settings')!).moveDistances).toBe('OWN');
      TestBed.resetTestingModule();
      localStorage.clear();
    }
  });

  it('shows players only the PC/NPC palette on the tokens tab, besides the move distances', () => {
    const { root, open } = create(false);
    open('Tokens');
    expect(headings(root)).toEqual(['PC/NPC palette', 'Move distances']);
  });

  it('shows the GM the walls shortcut but not the player-only one', () => {
    expect(rows(create(true).root)).toEqual([
      'Move',
      'Ruler / hold to measure in any tool',
      'Draw tools (the one used last)',
      'Fit to view',
      'Center on the selected PC/NPC or object',
      'Wall tools (the one used last)',
      'Floor tools (the one used last)',
      'End line, wall or floor / hold to erase / waypoint while dragging a token',
      'Turn object left 15° (selected walls too; Shift: a quarter turn)',
      'Turn object right 15° (selected walls too; Shift: a quarter turn)',
      'Hold to rotate objects',
      'Lock or unlock object',
      'Mark selected PC/NPC as acted',
      'Raise the selected PC/NPC a square (Shift: 5)',
      'Lower the selected PC/NPC a square (Shift: 5)',
      'Fight: end the turn (with Shift: back one turn, GM)',
      'Fight: hold the turn',
      'Update FoW',
      'Switch GM / player view',
      'Hand-drawn picture of the view',
    ]);
  });

  it('shows a player the GM-view shortcut but not the walls one', () => {
    expect(rows(create(false).root)).toEqual([
      'Move',
      'Ruler / hold to measure in any tool',
      'Draw tools (the one used last)',
      'Fit to view',
      'Center on the selected PC/NPC or object',
      'Show GM view',
      'End line, wall or floor / hold to erase / waypoint while dragging a token',
      'Turn object left 15° (selected walls too; Shift: a quarter turn)',
      'Turn object right 15° (selected walls too; Shift: a quarter turn)',
      'Hold to rotate objects',
      'Mark selected PC/NPC as acted',
      'Raise the selected PC/NPC a square (Shift: 5)',
      'Lower the selected PC/NPC a square (Shift: 5)',
      'Fight: end the turn (with Shift: back one turn, GM)',
      'Fight: hold the turn',
    ]);
  });

  it('rebinds a shortcut from the next key press, and Escape cancels it', () => {
    const { fixture, root, settings } = create(true);
    const key = root.querySelector('button.key') as HTMLButtonElement;
    key.click();
    fixture.detectChanges();
    expect(key.textContent?.trim()).toBe('Press a key...');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(key.textContent?.trim()).toBe('M');

    key.click();
    key.dispatchEvent(new KeyboardEvent('keydown', { key: 'q', bubbles: true }));
    expect(settings.shortcuts().move).toBe('q');

    // Page Up and Page Down too, but no other named key.
    key.click();
    key.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    key.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }));
    fixture.detectChanges();
    expect(settings.shortcuts().move).toBe('pagedown');
    expect(key.textContent?.trim()).toBe('Page Down');
  });

  it('puts the draw palette, pencil width, eraser colors and wall palette on the draw tab, no campaign settings', () => {
    const { root, open } = create(true);
    open('Draw');
    expect(headings(root)).toEqual(['Draw palette', 'Eraser colors', 'Wall palette']);
    expect(root.querySelector('input[type=number]')?.closest('label')?.textContent).toContain(
      'Maximum pencil width',
    );
    expect(root.querySelector('input[type=range]')).toBeNull(); // door and wall thickness: the Campaign page's
    expect(rows(root)).toEqual([]);
  });

  it('shows players only the draw palette, pencil width and the color of what they can erase', () => {
    const { root, open } = create(false);
    open('Draw');
    expect(headings(root)).toEqual(['Draw palette', 'Eraser colors']);
    expect(root.querySelector('[aria-label="What would be erased"]')).not.toBeNull();
    expect(root.querySelector('[aria-label="Wall parts a drag would erase"]')).toBeNull();
    expect(root.querySelector('input[type=number]')).not.toBeNull();
  });

  it('saves palette colors and the maximum pencil width', () => {
    const { fixture, root, open, settings } = create(true);
    open('Draw');
    pickColor(
      fixture,
      root.querySelector('[aria-label="Draw palette color 3"]') as HTMLButtonElement,
      '#123456',
    );
    pickColor(
      fixture,
      root.querySelector('[aria-label="Wall palette color 4"]') as HTMLButtonElement,
      '#654321',
    );
    const width = root.querySelector('input[type=number]') as HTMLInputElement;
    width.value = '150';
    width.dispatchEvent(new Event('change'));

    expect(settings.paletteColors()[2]).toBe('#123456');
    expect(settings.wallPaletteColors()[3]).toBe('#654321');
    expect(settings.maxPenWidth()).toBe(150);
  });

  it('changes each eraser color, solid only, and puts the default back', () => {
    const { fixture, root, open, settings } = create(true);
    open('Draw');
    const button = (label: string) =>
      root.querySelector(`[aria-label="${label}"]`) as HTMLButtonElement;
    const reset = () => button('Reset color: Wall parts a drag would erase');
    expect(reset().disabled).toBe(true);

    pickColor(fixture, button('Wall parts a drag would erase'), '#12345680');
    fixture.detectChanges();
    expect(settings.eraseColors()).toEqual({ whole: '#ff4d4d', part: '#123456' });
    expect(button('Reset color: What would be erased').disabled).toBe(true);

    reset().click();
    fixture.detectChanges();
    expect(settings.eraseColors()).toEqual({ whole: '#ff4d4d', part: '#00e5ff' });
    expect(reset().disabled).toBe(true);

    pickColor(fixture, button('What would be erased'), '#654321');
    expect(settings.eraseColors()).toEqual({ whole: '#654321', part: '#00e5ff' });
  });

  it('lets the draw and wall palettes hold see-through colors but keeps the grid palette solid', () => {
    const { fixture, root, open, settings } = create(true);
    open('Draw');
    pickColor(
      fixture,
      root.querySelector('[aria-label="Draw palette color 1"]') as HTMLButtonElement,
      '#12345680',
    );
    pickColor(
      fixture,
      root.querySelector('[aria-label="Wall palette color 1"]') as HTMLButtonElement,
      '#65432100',
    );
    open('Maps');
    pickColor(
      fixture,
      root.querySelector('[aria-label="Grid palette color 1"]') as HTMLButtonElement,
      '#65432180',
    );

    expect(settings.paletteColors()[0]).toBe('#12345680');
    expect(settings.wallPaletteColors()[0]).toBe('#65432100');
    expect(settings.gridPaletteColors()[0]).toBe('#654321');
  });

  it('links back to the board of the campaign the tab is in', () => {
    const { fixture, root } = create(false, false);
    (TestBed.inject(BoardStore).me as WritableSignal<SessionInfo | null>).set({
      sessionId: 's',
    } as SessionInfo);
    fixture.detectChanges();
    expect(root.querySelector('a[aria-label="Back to board"]')?.getAttribute('href')).toBe(
      '#/board',
    );
  });

  describe('opened from the home page', () => {
    it('is for no campaign: back home, nothing of the campaign the tab was last in', async () => {
      const { root, tabs } = await fromHomeView({ inCampaign: true, isGm: true });
      expect(backLink(root)?.getAttribute('href')).toBe('#/');
      expect(backLink(root)?.getAttribute('aria-label')).toBe('Back to the home page');
      expect(root.querySelector('.campaign-link')).toBeNull();
      expect(tabs).toContain('New campaigns');
    });

    it('opens on New campaigns, with every tab, for someone who may run a game, a player in the last campaign too', async () => {
      const { root, tab, open, tabs } = await fromHomeView({ inCampaign: true, isGm: false });
      expect(tabs).toEqual([
        'Keyboard shortcuts',
        'Draw',
        'Maps',
        'Tokens',
        'New campaigns',
        'Misc',
      ]);
      expect(tab('New campaigns').getAttribute('aria-selected')).toBe('true');
      expect(root.querySelector('app-new-campaign-tools')).not.toBeNull();
      open('Keyboard shortcuts');
      expect(rows(root)).toContain('Wall tools (the one used last)');
      expect(rows(root)).toContain('Show GM view');
      open('Draw');
      expect(headings(root)).toEqual(['Draw palette', 'Eraser colors', 'Wall palette']);
    });

    it("shows someone who may not run games only a player's tabs, opening on the shortcuts", async () => {
      const { root, tab, open, tabs } = await fromHomeView({ canHost: false });
      expect(tabs).toEqual(['Keyboard shortcuts', 'Draw', 'Tokens', 'Misc']);
      expect(tab('Keyboard shortcuts').getAttribute('aria-selected')).toBe('true');
      expect(rows(root)).not.toContain('Wall tools (the one used last)');
      expect(rows(root)).toContain('Show GM view');
      open('Draw');
      expect(headings(root)).toEqual(['Draw palette', 'Eraser colors']);
    });

    it('follows the address when only its query changes, the page staying', async () => {
      const { fixture, root } = create(true);
      expect(root.querySelector('.campaign-link')).not.toBeNull();
      await TestBed.inject(Router).navigateByUrl('/?from=home');
      fixture.detectChanges();
      expect(root.querySelector('.campaign-link')).toBeNull();
      expect(backLink(root)?.getAttribute('href')).toBe('#/');
    });

    async function fromHomeView(options: {
      inCampaign?: boolean;
      isGm?: boolean;
      canHost?: boolean;
    }) {
      const view = await createFromHome(options);
      return { ...view, tabs: tabLabels(view.root) };
    }
  });

  it('opens with no campaign too (a reload whose campaign is gone), going back home', () => {
    const { root } = create(true, false);
    expect(backLink(root)?.getAttribute('href')).toBe('#/');
    expect(root.querySelector('.campaign-link')).toBeNull();
    expect(tabLabels(root)).toContain('Maps'); // may run games of their own
  });
});
