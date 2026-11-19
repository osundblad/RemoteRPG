import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardStore } from '../core/board.store';
import { SessionSettings } from '../core/models';
import { DEFAULT_PALETTES, SettingsService } from '../core/settings.service';
import { pickColor } from '../../testing/dom-helpers';
import { SettingsPage, unsavedSettingsGuard } from './settings-page';

const rules: SessionSettings = {
  playersMoveAnyPc: false,
  playersAddTokens: true,
  playersDraw: true,
  doorThickness: 16,
};

describe('SettingsPage', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  function create(isGm: boolean) {
    const updateSettings = vi.fn();
    const navigate = vi.fn(async () => true);
    TestBed.configureTestingModule({
      providers: [
        {
          provide: BoardStore,
          useValue: {
            isGm: signal(isGm),
            board: signal({ settings: rules, sessionName: 'Dragons' }),
            me: signal(null),
            updateSettings,
          },
        },
        { provide: Router, useValue: { navigate } },
      ],
    });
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
  const doorInput = (root: HTMLElement) =>
    [...root.querySelectorAll('label')]
      .find((l) => l.textContent?.includes('Door thickness'))
      ?.querySelector('input[type=range]') as HTMLInputElement | undefined;

  const tabLabels = (root: HTMLElement) =>
    [...root.querySelectorAll('[role=tab]')].map((t) => t.textContent?.trim());

  it('has a keyboard shortcuts tab, shown first, then draw and build, maps, tokens, misc and campaign', () => {
    const { root, tab } = create(true);
    expect(tabLabels(root)).toEqual([
      'Keyboard shortcuts',
      'Draw',
      'Maps',
      'Tokens',
      'Misc',
      'Campaign',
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

  it('puts the campaign states, hit points, stats, derived values, skills and gear editors on the campaign tab', () => {
    const { root, open } = create(true);
    open('Campaign');
    expect(headings(root)).toEqual([
      'PC/NPC states',
      'Hit points',
      'Stats',
      'Derived values',
      'Skills',
      'Gear',
    ]);
    expect(
      (root.querySelector('input[aria-label="Campaign name"]') as HTMLInputElement).value,
    ).toBe('Dragons');
    expect(root.querySelector('app-campaign-states-editor')).not.toBeNull();
    expect(root.querySelector('app-hit-locations-editor')).not.toBeNull();
    expect(root.querySelector('app-campaign-gear-editor')).not.toBeNull();
    expect(
      root.querySelectorAll('details.fold')[3].querySelector('app-campaign-derived-values-editor'),
    ).not.toBeNull();
    const folds = [...root.querySelectorAll<HTMLDetailsElement>('details.fold')];
    expect(folds.map((d) => d.open)).toEqual([false, false, false, false, false, false]);
    (folds[3].querySelector('summary') as HTMLElement).click();
    expect(folds.map((d) => d.open)).toEqual([false, false, false, true, false, false]);
  });

  it('opens again on the tab and with the folds it was left with, in this browser tab', () => {
    const first = create(true);
    first.open('Campaign');
    const folds = [...first.root.querySelectorAll<HTMLDetailsElement>('details.fold')];
    for (const i of [2, 3, 5]) {
      folds[i].open = true;
      folds[i].dispatchEvent(new Event('toggle'));
    }
    first.fixture.detectChanges();
    TestBed.resetTestingModule();

    const { root, tab } = create(true);
    expect(tab('Campaign').getAttribute('aria-selected')).toBe('true');
    expect(
      [...root.querySelectorAll<HTMLDetailsElement>('details.fold')].map((d) => d.open),
    ).toEqual([false, false, true, true, false, true]);
    expect(localStorage.getItem('rrpg.settingsView')).toBeNull();
  });

  it('opens on the first tab when the one it was left on is for the GM only', () => {
    sessionStorage.setItem('rrpg.settingsView', JSON.stringify({ tab: 'campaign', open: [] }));
    const { root, tab } = create(false);
    expect(tab('Keyboard shortcuts').getAttribute('aria-selected')).toBe('true');
    expect(root.querySelector('details.fold')).toBeNull();
  });

  it('hides the maps and campaign tabs from players and skips them with the arrow keys', () => {
    const { fixture, root, tab } = create(false);
    expect(tabLabels(root)).toEqual(['Keyboard shortcuts', 'Draw', 'Tokens', 'Misc']);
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
    expect(headings(root)).toEqual(['PC/NPC palette', 'Object palette']);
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

  it('shows players only the PC/NPC palette on the tokens tab', () => {
    const { root, open } = create(false);
    open('Tokens');
    expect(headings(root)).toEqual(['PC/NPC palette']);
  });

  it('shows the GM the walls shortcut but not the player-only one', () => {
    expect(rows(create(true).root)).toEqual([
      'Move',
      'Draw',
      'Fit to view',
      'Walls',
      'End line or wall / hold to erase',
      'Turn object left 15°',
      'Turn object right 15°',
      'Hold to rotate objects',
      'Mark selected PC/NPC as acted',
      'Update FoW',
      'Switch GM / player view',
    ]);
  });

  it('shows a player the GM-view shortcut but not the walls one', () => {
    expect(rows(create(false).root)).toEqual([
      'Move',
      'Draw',
      'Fit to view',
      'Show GM view',
      'End line or wall / hold to erase',
      'Turn object left 15°',
      'Turn object right 15°',
      'Hold to rotate objects',
      'Mark selected PC/NPC as acted',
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
  });

  it('puts the draw palette, pencil width, wall palette and door thickness on the draw tab', () => {
    const { root, open } = create(true);
    open('Draw');
    expect(headings(root)).toEqual(['Draw palette', 'Wall palette']);
    expect(root.querySelector('input[type=number]')?.closest('label')?.textContent).toContain(
      'Maximum pencil width',
    );
    expect(doorInput(root)).toBeDefined();
    expect(rows(root)).toEqual([]);
  });

  it('shows players only the draw palette and pencil width', () => {
    const { root, open } = create(false);
    open('Draw');
    expect(headings(root)).toEqual(['Draw palette']);
    expect(root.querySelector('input[type=number]')).not.toBeNull();
    expect(doorInput(root)).toBeUndefined();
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

  it('lets the draw palette hold see-through colors but keeps the wall palette solid', () => {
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
      '#65432180',
    );

    expect(settings.paletteColors()[0]).toBe('#12345680');
    expect(settings.wallPaletteColors()[0]).toBe('#654321');
  });

  it('lets the GM set the door thickness for the campaign, keeping the other rules', () => {
    const { root, open, updateSettings } = create(true);
    open('Draw');
    const thickness = doorInput(root)!;
    expect(thickness.value).toBe('16');
    thickness.value = '28';
    thickness.dispatchEvent(new Event('input'));
    expect(updateSettings).toHaveBeenCalledWith({ ...rules, doorThickness: 28 });
  });

  it('goes back to the board', () => {
    const { root, navigate } = create(false);
    (root.querySelector('[aria-label="Back to board"]') as HTMLButtonElement).click();
    expect(navigate).toHaveBeenCalledWith(['/board']);
  });

  describe('unsaved campaign changes', () => {
    function withUnsavedName() {
      const made = create(true);
      made.open('Campaign');
      const name = made.root.querySelector('input[aria-label="Campaign name"]') as HTMLInputElement;
      name.value = 'Dragons and more';
      name.dispatchEvent(new Event('input'));
      made.fixture.detectChanges();
      return made;
    }
    const guard = (page: SettingsPage) =>
      TestBed.runInInjectionContext(() =>
        unsavedSettingsGuard(page, null as never, null as never, null as never),
      );

    it('lets the user leave the page freely while everything is saved', () => {
      const confirm = vi.spyOn(window, 'confirm');
      const { fixture } = create(true);
      expect(fixture.componentInstance.hasUnsavedChanges()).toBe(false);
      expect(guard(fixture.componentInstance)).toBe(true);
      expect(confirm).not.toHaveBeenCalled();
      confirm.mockRestore();
    });

    it('asks before leaving the page with a section unsaved', () => {
      const { fixture } = withUnsavedName();
      expect(fixture.componentInstance.hasUnsavedChanges()).toBe(true);
      const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false);
      expect(guard(fixture.componentInstance)).toBe(false);
      confirm.mockReturnValueOnce(true);
      expect(guard(fixture.componentInstance)).toBe(true);
      expect(confirm).toHaveBeenCalledWith('Leave without saving the changes?');
      confirm.mockRestore();
    });

    it('asks before another tab takes the unsaved section away, and stays when told to', () => {
      const { fixture, tab } = withUnsavedName();
      const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false);
      tab('Misc').click();
      fixture.detectChanges();
      expect(tab('Campaign').getAttribute('aria-selected')).toBe('true');

      confirm.mockReturnValueOnce(true);
      tab('Misc').click();
      fixture.detectChanges();
      expect(tab('Misc').getAttribute('aria-selected')).toBe('true');
      expect(fixture.componentInstance.hasUnsavedChanges()).toBe(false); // the draft is gone with its tab
      confirm.mockRestore();
    });
  });
});
