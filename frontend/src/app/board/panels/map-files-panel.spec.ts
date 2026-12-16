import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { describe, expect, it } from 'vitest';
import { MapExportOptions, MapInfo } from '../../core/models';
import { provideBoardActions } from '../../../testing/board-actions';
import { forgetMapFolds, unfoldMapParts } from '../../../testing/map-folds';
import { MapExportDialog } from '../map-export-dialog';
import { MapFilesPanel } from './map-files-panel';

describe('MapFilesPanel', () => {
  function setup() {
    unfoldMapParts();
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
      [...el.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === text)!;
    const dialog = () => fixture.debugElement.query(By.directive(MapExportDialog));
    return { actions, fixture, button, dialog };
  }

  it('exports the selected map after the format is confirmed', () => {
    const { actions, fixture, button, dialog } = setup();
    const options = { format: 'rrpg' } as MapExportOptions;
    button('Export map...').click();
    fixture.detectChanges();
    dialog().componentInstance.confirmed.emit(options);
    expect(actions.exportMap).toHaveBeenCalledWith('m1', options);
    forgetMapFolds();
  });

  it('leaves importing to the Add map menu', () => {
    const { fixture, button } = setup();
    expect(fixture.nativeElement.textContent).not.toContain('Import');
    expect(button('Export map...')).toBeDefined();
    forgetMapFolds();
  });
});
