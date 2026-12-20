import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { CampaignWallsEditor } from './campaign-walls-editor';

describe('CampaignWallsEditor', () => {
  function setup(settings: Record<string, unknown> | null) {
    const updateSettings = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        ...provideBoardStore({
          board: signal(settings && { settings }),
          updateSettings,
        }),
      ],
    });
    const fixture = TestBed.createComponent(CampaignWallsEditor);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const slider = (label: string) =>
      [...root.querySelectorAll('label')]
        .find((l) => l.textContent?.includes(label))!
        .querySelector('input[type=range]') as HTMLInputElement;
    return { root, slider, updateSettings };
  }

  it('lets the GM set the door thickness for the campaign, sending only it', () => {
    const { slider, updateSettings } = setup({ doorThickness: 16 });
    const door = slider('Door thickness');
    expect(door.value).toBe('16');
    expect([door.min, door.max]).toEqual(['4', '40']);
    door.value = '28';
    door.dispatchEvent(new Event('input'));
    expect(updateSettings).toHaveBeenCalledExactlyOnceWith({ doorThickness: 28 });
  });

  it('lets the GM set how thick medium and thick walls are, 18 and 30 at first, sending only that', () => {
    const { slider, updateSettings } = setup({});
    expect(slider('Medium wall thickness').value).toBe('18');
    expect(slider('Thick wall thickness').value).toBe('30');
    expect(slider('Thick wall thickness').min).toBe('6');
    expect(slider('Thick wall thickness').max).toBe('80');

    slider('Medium wall thickness').value = '24';
    slider('Medium wall thickness').dispatchEvent(new Event('input'));
    slider('Thick wall thickness').value = '44';
    slider('Thick wall thickness').dispatchEvent(new Event('input'));

    expect(updateSettings).toHaveBeenCalledWith({ mediumWallThickness: 24 });
    expect(updateSettings).toHaveBeenCalledWith({ thickWallThickness: 44 });
  });

  it("shows the campaign's own thicknesses, each with what it does, and waits for the board", () => {
    const shown = setup({ doorThickness: 22, mediumWallThickness: 20, thickWallThickness: 50 });
    expect(shown.slider('Door thickness').value).toBe('22');
    expect(shown.slider('Medium wall thickness').value).toBe('20');
    expect(shown.slider('Thick wall thickness').value).toBe('50');
    expect(shown.root.querySelectorAll('app-info-tip')).toHaveLength(3);
    TestBed.resetTestingModule();

    const none = setup(null);
    expect([...none.root.querySelectorAll('input')].every((i) => i.disabled)).toBe(true);
    expect(none.slider('Door thickness').value).toBe('16');
  });
});
