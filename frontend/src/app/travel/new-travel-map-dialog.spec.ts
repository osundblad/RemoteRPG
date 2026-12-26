import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { NewTravelMapDialog } from './new-travel-map-dialog';

describe('NewTravelMapDialog', () => {
  function create() {
    const fixture = TestBed.createComponent(NewTravelMapDialog);
    const confirmed = vi.fn();
    fixture.componentInstance.confirmed.subscribe(confirmed);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const type = (name: string, value: string) => {
      const input = root.querySelector<HTMLInputElement>(`input[name=${name}]`)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    const make = () => root.querySelector<HTMLButtonElement>('button.primary')!;
    return { fixture, root, confirmed, type, make };
  }

  it('asks for a map of 30 by 20 flat hexes of plain unless told otherwise', () => {
    const { confirmed, make } = create();
    make().click();
    expect(confirmed).toHaveBeenCalledWith({
      name: '',
      travel: { columns: 30, rows: 20, shape: 'HEX_FLAT', terrain: 'PLAIN' },
    });
  });

  it('gives what was chosen', () => {
    const { root, confirmed, type, make } = create();
    type('travelMapName', ' The north ');
    type('columns', '100');
    type('rows', '5');
    root.querySelector<HTMLInputElement>('input[aria-label="Pointy top"]')!.click();
    root.querySelector<HTMLInputElement>('input[aria-label="Sea"]')!.click();
    make().click();
    expect(confirmed).toHaveBeenCalledWith({
      name: 'The north',
      travel: { columns: 100, rows: 5, shape: 'HEX_POINTY', terrain: 'SEA' },
    });
  });

  it.each(['4', '101', '7.5', ''])('makes no map of %s hexes across', (columns) => {
    const { type, make } = create();
    type('columns', columns);
    expect(make().disabled).toBe(true);
  });
});
