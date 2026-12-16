import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MapExportOptions, MapInfo, MapObject, Wall } from '../../core/models';
import { provideBoardActions, providedBoardActions } from '../../../testing/board-actions';
import { forgetMapFolds, unfoldMapParts } from '../../../testing/map-folds';
import { NoticeService } from '../../ui/notices';
import { MapExportDialog } from '../map-export-dialog';
import { VttImportDialog } from '../vtt-import-dialog';
import { MapFilesPanel } from './map-files-panel';

/** What was told in notices, kind and words. */
function told(): string[] {
  return TestBed.inject(NoticeService)
    .notices()
    .map((n) => `${n.kind}: ${n.text}`);
}

describe('MapFilesPanel', () => {
  beforeEach(unfoldMapParts);
  afterEach(forgetMapFolds);

  function setup() {
    const actions = provideBoardActions();
    const fixture = TestBed.createComponent(MapFilesPanel);
    fixture.componentRef.setInput('map', {
      id: 'm1',
      name: 'Cellar',
      worldWidth: 700,
      worldHeight: 700,
    } as MapInfo);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const button = (text: string) =>
      [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;
    const dialog = () => fixture.debugElement.query(By.directive(MapExportDialog));
    const settle = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
    };
    return { actions, fixture, el, button, dialog, settle };
  }
  const options = { format: 'rrpg' } as MapExportOptions;

  it('asks how before it exports the map shown, once at a time', async () => {
    const { actions, fixture, button, dialog, settle } = setup();
    let finish: (done: boolean) => void = () => undefined;
    actions.exportMap.mockReturnValue(new Promise((resolve) => (finish = resolve)));

    button('Export map...').click();
    fixture.detectChanges();
    expect(actions.exportMap).not.toHaveBeenCalled();
    dialog().componentInstance.confirmed.emit(options);
    fixture.detectChanges();

    expect(actions.exportMap).toHaveBeenCalledWith('m1', options);
    expect(dialog()).toBeNull();
    expect(button('Exporting...').disabled).toBe(true);
    finish(true);
    await settle();
    expect(button('Export map...').disabled).toBe(false);
  });

  it('exports nothing when cancelled', () => {
    const { actions, fixture, button, dialog } = setup();
    button('Export map...').click();
    fixture.detectChanges();
    dialog().componentInstance.cancelled.emit();
    fixture.detectChanges();
    expect(dialog()).toBeNull();
    expect(actions.exportMap).not.toHaveBeenCalled();
  });

  it('imports the file chosen, and lets the same one be chosen again', async () => {
    const { actions, el, fixture, button, settle } = setup();
    let finish: (done: boolean) => void = () => undefined;
    actions.importMap.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const file = new File(['x'], 'Cellar.rrpgmap.zip');
    const input = el.querySelector('input[type=file]') as HTMLInputElement;
    const choose = (files: File[]) => {
      Object.defineProperty(input, 'files', { value: files, configurable: true });
      input.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    };

    choose([]);
    expect(actions.importMap).not.toHaveBeenCalled();
    choose([file]);
    expect(actions.importMap).toHaveBeenCalledWith(file);
    expect(input.value).toBe('');
    expect(button('Importing...').disabled).toBe(true);
    finish(false);
    await settle();
    expect(button('Import map...').disabled).toBe(false);
  });

  describe('dd2vtt import', () => {
    const cellar = { id: 'm1', name: 'Cellar', worldWidth: 700, worldHeight: 700 } as MapInfo;
    const wall = { id: 'a', kind: 'WALL', x1: 0, y1: 0, x2: 70, y2: 0 } as Wall;
    const options = {
      obstacles: true,
      keepWalls: false,
      color: '#000000',
      lights: true,
      keepLights: false,
      keepFloors: true,
    };
    const buttonIn = (el: HTMLElement, text: string) =>
      [...el.querySelectorAll('button')].find((b) => b.textContent?.includes(text))!;

    function choose(walls: Wall[] = []) {
      provideBoardActions();
      const fixture = TestBed.createComponent(MapFilesPanel);
      fixture.componentRef.setInput('map', { ...cellar, walls });
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;
      const input = el.querySelector('input[name="vttFile"]') as HTMLInputElement;
      const file = new File(['{}'], 'cave.dd2vtt');
      Object.defineProperty(input, 'files', { value: [file], configurable: true });
      Object.defineProperty(input, 'value', { value: 'cave.dd2vtt', writable: true });
      input.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      const dialog = () => fixture.debugElement.query(By.directive(VttImportDialog));
      const confirm = async () => {
        (dialog().componentInstance as VttImportDialog).confirmed.emit(options);
        await fixture.whenStable();
        fixture.detectChanges();
      };
      return { fixture, el, file, input, dialog, confirm };
    }

    it('comes after Import map..., which a hint tells it from', () => {
      const { el } = setup();
      const body = el.querySelector('.section-body')!;
      expect([...body.querySelectorAll('button')].map((b) => b.textContent?.trim())).toEqual([
        'Export map...',
        'Import map...',
        'Import dd2vtt into this map...',
      ]);
      expect(el.querySelector('.hint')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
        'Import map... adds a new map. Import dd2vtt into this map... takes a map from Dungeondraft or ' +
          "another map maker, and replaces this map's picture, walls, doors and lights.",
      );
    });

    it('asks how to import the file chosen, telling whether the map has walls', () => {
      const { dialog, input } = choose([wall]);

      expect(dialog().componentInstance.fileName()).toBe('cave.dd2vtt');
      expect(dialog().componentInstance.hasWalls()).toBe(true);
      expect(input.value).toBe(''); // so the same file can be chosen again
      expect(providedBoardActions().importVtt).not.toHaveBeenCalled();
      TestBed.resetTestingModule();
      expect(choose().dialog().componentInstance.hasWalls()).toBe(false);
    });

    it('offers to remove obstacles on the map without walls, and lights on it', () => {
      const { fixture, dialog } = choose();
      const pillar = {
        blocksVision: true,
        visionLimit: null,
        imageId: null,
        overheadImageId: null,
        light: null,
        color: '#ffffff00',
      } as unknown as MapObject;
      fixture.componentRef.setInput('map', { ...cellar, walls: [], objects: [pillar] });
      fixture.detectChanges();

      expect(dialog().componentInstance.hasWalls()).toBe(true);
      expect(dialog().componentInstance.hasLights()).toBe(false);
    });

    it('imports it on the map shown, and says what there was', async () => {
      const { el, file, dialog, confirm } = choose();
      providedBoardActions().importVtt.mockResolvedValue({
        walls: 70,
        obstacles: 35,
        doors: 1,
        windows: 2,
        lights: 17,
        lightsLeftOut: 2,
      });

      await confirm();

      expect(providedBoardActions().importVtt).toHaveBeenCalledWith('m1', file, options);
      expect(dialog()).toBeNull();
      expect(told()).toEqual([
        'success: Imported 70 walls, 35 obstacles, 1 door, 2 windows and 17 lights. 2 lights had no place on the map.',
      ]);
      expect(buttonIn(el, 'Import dd2vtt').disabled).toBe(false);
    });

    it('cannot import another one meanwhile', async () => {
      const { el, fixture, confirm } = choose();
      let finish: (none: null) => void = () => undefined;
      providedBoardActions().importVtt.mockReturnValue(new Promise((r) => (finish = r)));

      await confirm();
      expect(buttonIn(el, 'Importing').disabled).toBe(true);
      expect(buttonIn(el, 'Import map').disabled).toBe(false); // the other import is another thing

      finish(null);
      await Promise.resolve();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(buttonIn(el, 'Import dd2vtt').disabled).toBe(false);
      expect(told()).toEqual([]); // it failed, which the board says
    });

    it('keeps the question and the answer while things on the map change', async () => {
      const { fixture, dialog, confirm } = choose();
      fixture.componentRef.setInput('map', { ...cellar });
      fixture.detectChanges();
      expect(dialog()).not.toBeNull();

      providedBoardActions().importVtt.mockResolvedValue({
        walls: 2,
        obstacles: 0,
        doors: 1,
        windows: 0,
        lights: 1,
        lightsLeftOut: 0,
      });
      await confirm();
      expect(told()).toEqual(['success: Imported 2 walls, 1 door and 1 light.']);
    });

    it('drops the question when another map is shown', () => {
      const { fixture, dialog } = choose();
      fixture.componentRef.setInput('map', { ...cellar, id: 'm2' });
      fixture.detectChanges();
      expect(dialog()).toBeNull();
    });

    it('asks about a file chosen elsewhere, after the one being imported', async () => {
      const { fixture, dialog, confirm } = choose();
      let finish: (none: null) => void = () => undefined;
      providedBoardActions().importVtt.mockReturnValue(new Promise((r) => (finish = r)));
      await confirm();

      fixture.componentRef.setInput('vttFile', new File(['{}'], 'crypt.dd2vtt'));
      fixture.detectChanges();
      expect(dialog()).toBeNull();

      finish(null);
      await Promise.resolve();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(dialog().componentInstance.fileName()).toBe('crypt.dd2vtt');
      expect(fixture.componentInstance.vttFile()).toBeNull();
    });

    it('asks about a file chosen elsewhere while Map file is folded', () => {
      forgetMapFolds();
      const { fixture, el } = setup();
      expect(el.querySelector('app-sheet-section')?.getAttribute('aria-label')).toBe('Map file');
      expect(el.querySelector('.section-body')).toBeNull();

      fixture.componentRef.setInput('vttFile', new File(['{}'], 'crypt.dd2vtt'));
      fixture.detectChanges();
      expect(
        fixture.debugElement.query(By.directive(VttImportDialog)).componentInstance.fileName(),
      ).toBe('crypt.dd2vtt');
    });

    it('does nothing when the dialog is cancelled', () => {
      const { fixture, dialog } = choose();
      dialog().componentInstance.cancelled.emit();
      fixture.detectChanges();
      expect(dialog()).toBeNull();
      expect(providedBoardActions().importVtt).not.toHaveBeenCalled();
    });
  });
});
