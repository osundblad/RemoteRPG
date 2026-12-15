import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { GridShape, MapExportOptions } from '../core/models';
import { MapExportDialog } from './map-export-dialog';

describe('MapExportDialog', () => {
  function setup(
    map: {
      name: string;
      worldWidth: number;
      worldHeight: number;
      gridShape?: GridShape;
    } = { name: 'Cellar', worldWidth: 700, worldHeight: 455 },
  ) {
    const fixture = TestBed.createComponent(MapExportDialog);
    fixture.componentRef.setInput('map', map);
    const confirmed: MapExportOptions[] = [];
    let cancelled = 0;
    fixture.componentInstance.confirmed.subscribe((options) => confirmed.push(options));
    fixture.componentInstance.cancelled.subscribe(() => cancelled++);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const tick = (name: string) => {
      (el.querySelector(`input[name=${name}]`) as HTMLInputElement).click();
      fixture.detectChanges();
    };
    const choose = (name: string, value: string) => {
      const select = el.querySelector(`select[name=${name}]`) as HTMLSelectElement;
      select.value = value;
      select.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    };
    const press = (text: string) =>
      Array.from(el.querySelectorAll('button'))
        .find((b) => b.textContent?.trim() === text)!
        .click();
    return { fixture, el, tick, choose, press, confirmed, cancelled: () => cancelled };
  }
  const plain: MapExportOptions = {
    format: 'rrpg',
    npcs: false,
    pcs: false,
    hidden: false,
    roofs: false,
    drawings: false,
    pixelsPerSquare: 70,
    picture: 'image/png',
  };

  it('exports our own format without tokens, and says that it holds secrets', () => {
    const { el, press, confirmed } = setup();
    expect(el.querySelector('h2')?.textContent).toBe('Export Cellar');
    expect(el.textContent).toContain("the notes' GM text");
    expect(el.querySelector('input[name=roofs]')).toBeNull();

    press('Export');
    expect(confirmed).toEqual([plain]);
  });

  it('has the NPCs and the PCs when asked for', () => {
    const { el, tick, press, confirmed } = setup();
    expect(el.textContent).not.toContain('Without their character sheets');
    tick('npcs');
    expect(el.textContent).toContain('Without their character sheets');
    tick('pcs');
    press('Export');
    expect(confirmed).toEqual([{ ...plain, npcs: true, pcs: true }]);
  });

  it('exports Universal VTT with what its picture is to hold, as large as chosen', () => {
    const { el, tick, choose, press, confirmed } = setup();
    choose('format', 'vtt');
    expect(el.querySelector('input[name=npcs]')).toBeNull();
    expect(el.textContent).toContain('700 × 490 pixels');

    ['hidden', 'roofs', 'drawings'].forEach(tick);
    choose('pixels', '140');
    expect(el.textContent).toContain('1400 × 980 pixels');
    choose('picture', 'image/jpeg');
    press('Export');

    expect(confirmed).toEqual([
      {
        ...plain,
        format: 'vtt',
        hidden: true,
        roofs: true,
        drawings: true,
        pixelsPerSquare: 140,
        picture: 'image/jpeg',
      },
    ]);
  });

  it('keeps what is chosen while things on the map change', () => {
    const { fixture, el, choose, press, confirmed } = setup();
    choose('format', 'vtt');
    choose('pixels', '140');
    fixture.componentRef.setInput('map', { name: 'Cellar', worldWidth: 700, worldHeight: 455 });
    fixture.detectChanges();
    expect(el.textContent).toContain('1400 × 980 pixels');
    press('Export');
    expect(confirmed[0].pixelsPerSquare).toBe(140);
  });

  it('says that Universal VTT writes a hex map as squares', () => {
    const squares = setup();
    squares.choose('format', 'vtt');
    expect(squares.el.textContent).not.toContain('hexes');
    const hexes = setup({
      name: 'Wilds',
      worldWidth: 700,
      worldHeight: 455,
      gridShape: 'HEX_FLAT',
    });
    expect(hexes.el.textContent).not.toContain('written as squares');
    hexes.choose('format', 'vtt');
    expect(hexes.el.textContent).toContain(
      'Hex maps are written as squares; the format has no hexes.',
    );
  });

  it('exports nothing when cancelled', () => {
    const { press, confirmed, cancelled } = setup();
    press('Cancel');
    expect(cancelled()).toBe(1);
    expect(confirmed).toEqual([]);
  });
});
