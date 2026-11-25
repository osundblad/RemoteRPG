import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { describe, expect, it } from 'vitest';
import { MapExportOptions, MapInfo } from '../../core/models';
import { provideBoardActions } from '../../../testing/board-actions';
import { MapExportDialog } from '../map-export-dialog';
import { MapFilesPanel } from './map-files-panel';

describe('MapFilesPanel', () => {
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
});
