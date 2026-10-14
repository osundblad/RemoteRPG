import {TestBed} from '@angular/core/testing';
import {describe, expect, it} from 'vitest';
import {ActionId} from '../core/settings.service';
import {SettingsDialog} from './settings-dialog';

describe('SettingsDialog', () => {
  function create(isGm: boolean) {
    const fixture = TestBed.createComponent(SettingsDialog);
    fixture.componentRef.setInput('open', true);
    fixture.componentRef.setInput('isGm', isGm);
    fixture.componentRef.setInput('shortcuts', {
      move: 'm',
      draw: 'd',
      fit: 'f',
      gmView: 'g',
      walls: 'w',
      endWall: ' ',
    });
    fixture.componentRef.setInput('paletteColors', [
      '#000000',
      '#ffffff',
      '#ff0000',
      '#008000',
      '#0000ff',
    ]);
    fixture.componentRef.setInput('maxPenWidth', 100);
    fixture.componentRef.setInput('doorThickness', 16);
    fixture.detectChanges();
    const shortcutChanges: { action: ActionId; key: string }[] = [];
    const paletteChanges: { index: number; color: string }[] = [];
    const maxPenWidthChanges: number[] = [];
    const doorThicknessChanges: number[] = [];
    fixture.componentInstance.shortcutChange.subscribe((e) => shortcutChanges.push(e));
    fixture.componentInstance.paletteColorChange.subscribe((e) => paletteChanges.push(e));
    fixture.componentInstance.maxPenWidthChange.subscribe((value) => maxPenWidthChanges.push(value));
    fixture.componentInstance.doorThicknessChange.subscribe((value) => doorThicknessChanges.push(value));
    return {
      fixture,
      root: fixture.nativeElement as HTMLElement,
      shortcutChanges,
      paletteChanges,
      maxPenWidthChanges,
      doorThicknessChanges,
    };
  }

  const doorInput = (root: HTMLElement) =>
    [...root.querySelectorAll('label')]
      .find((l) => l.textContent?.includes('Door thickness'))
      ?.querySelector('input[type=range]') as HTMLInputElement | undefined;

  const rows = (root: HTMLElement) =>
    [...root.querySelectorAll('.rows li')].map((li) =>
      li.querySelector('span')?.textContent?.trim(),
    );

  it('renders nothing while closed', () => {
    const fixture = TestBed.createComponent(SettingsDialog);
    fixture.componentRef.setInput('open', false);
    fixture.componentRef.setInput('isGm', true);
    fixture.componentRef.setInput('shortcuts', {
      move: 'm',
      draw: 'd',
      fit: 'f',
      gmView: 'g',
      walls: 'w',
      endWall: ' ',
    });
    fixture.componentRef.setInput('paletteColors', ['#000000']);
    fixture.componentRef.setInput('maxPenWidth', 100);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('[role=dialog]')).toBeNull();
  });

  it('shows the GM the walls shortcut but not the player-only one', () => {
    expect(rows(create(true).root)).toEqual([
      'Move',
      'Draw',
      'Fit to view',
      'Walls',
      'End line or wall drawing',
      'Update FoW',
    ]);
  });

  it('shows a player the GM-view shortcut but not the walls one', () => {
    expect(rows(create(false).root)).toEqual([
      'Move',
      'Draw',
      'Fit to view',
      'Show GM view',
      'End line or wall drawing',
    ]);
  });

  it('rebinds a shortcut from the next key press', () => {
    const {root, shortcutChanges} = create(true);
    const key = [...root.querySelectorAll('button.key')][0] as HTMLButtonElement;
    key.click(); // start capturing for "Move"
    key.dispatchEvent(new KeyboardEvent('keydown', {key: 'q', bubbles: true}));
    expect(shortcutChanges).toEqual([{action: 'move', key: 'q'}]);
  });

  it('emits palette color changes', () => {
    const {root, paletteChanges} = create(true);
    const picker = root.querySelectorAll('input[type=color]')[2] as HTMLInputElement;
    picker.value = '#123456';
    picker.dispatchEvent(new Event('input'));
    expect(paletteChanges).toEqual([{index: 2, color: '#123456'}]);
  });

  it('resets each palette from the button to its right, offered only when the colors differ from the defaults', () => {
    const {fixture, root} = create(true);
    fixture.componentRef.setInput('wallPaletteColors', ['#000000', '#8b8680', '#c19a49', '#6b4f2a', '#4a4f55']);
    fixture.detectChanges();
    let drawResets = 0;
    let wallResets = 0;
    fixture.componentInstance.paletteReset.subscribe(() => drawResets++);
    fixture.componentInstance.wallPaletteReset.subscribe(() => wallResets++);
    const drawReset = root.querySelector('[aria-label="Reset draw palette"]') as HTMLButtonElement;
    const wallReset = root.querySelector('[aria-label="Reset wall palette"]') as HTMLButtonElement;
    expect(drawReset.disabled).toBe(true);
    expect(wallReset.disabled).toBe(true);

    fixture.componentRef.setInput('paletteColors', ['#123456', '#ffffff', '#ff0000', '#008000', '#0000ff']);
    fixture.detectChanges();
    expect(drawReset.disabled).toBe(false);
    expect(wallReset.disabled).toBe(true);
    drawReset.click();
    expect(drawResets).toBe(1);
    expect(wallResets).toBe(0);
  });

  it('emits maximum pencil width changes', () => {
    const {root, maxPenWidthChanges} = create(true);
    const input = root.querySelector('input[type=number]') as HTMLInputElement;
    expect(input.value).toBe('100');

    input.value = '150';
    input.dispatchEvent(new Event('change'));
    expect(maxPenWidthChanges).toEqual([150]);
  });

  it('lets the GM set the door thickness', () => {
    const { root, doorThicknessChanges } = create(true);
    const thickness = doorInput(root)!;
    expect(thickness.value).toBe('16');
    const info = root.querySelector('#' + thickness.getAttribute('aria-describedby'));
    expect(info?.textContent?.trim()).toBe('How thick doors are drawn on the board, for everyone.');

    thickness.value = '28';
    thickness.dispatchEvent(new Event('input'));
    expect(doorThicknessChanges).toEqual([28]);
  });

  it('hides the door thickness control from players', () => {
    expect(doorInput(create(false).root)).toBeUndefined();
  });

  const headings = (root: HTMLElement) => [...root.querySelectorAll('h3')].map((h) => h.textContent?.trim());

  it('lets the GM set the wall palette, just above the door thickness', () => {
    const {fixture, root} = create(true);
    fixture.componentRef.setInput('wallPaletteColors', ['#000000', '#8b8680', '#c19a49', '#6b4f2a', '#4a4f55']);
    fixture.detectChanges();
    const changes: { index: number; color: string }[] = [];
    fixture.componentInstance.wallPaletteColorChange.subscribe((e) => changes.push(e));

    expect(headings(root)).toEqual(['Keyboard shortcuts', 'Draw palette', 'Wall palette']);
    const picker = root.querySelector('[aria-label="Wall palette color 4"]') as HTMLInputElement;
    expect(picker.value).toBe('#6b4f2a');
    const palette = root.querySelector('[role=group][aria-label="Wall palette"]')!;
    const info = root.querySelector('#' + palette.getAttribute('aria-describedby'));
    expect(info?.textContent?.trim()).toBe('The colors offered for walls, doors and secret doors.');
    picker.value = '#123456';
    picker.dispatchEvent(new Event('input'));
    expect(changes).toEqual([{index: 3, color: '#123456'}]);
  });

  it('shows players only the draw palette', () => {
    expect(headings(create(false).root)).toEqual(['Keyboard shortcuts', 'Draw palette']);
  });
});
