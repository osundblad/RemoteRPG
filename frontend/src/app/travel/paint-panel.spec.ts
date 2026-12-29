import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { installPixiCanvas } from '../../testing/pixi-canvas';
import { Brush, FIRST_BRUSH } from './brush';
import { ARCHIPELAGO, FOREST, HILLS, NO_VEGETATION, REEF, SEA } from './land-kinds';
import { PaintPanel } from './paint-panel';

installPixiCanvas(); // jsdom has no canvas to draw the palette on

describe('PaintPanel', () => {
  function create(brush: Partial<Brush> = {}, inHand = true) {
    const fixture = TestBed.createComponent(PaintPanel);
    fixture.componentRef.setInput('brush', { ...FIRST_BRUSH, ...brush });
    fixture.componentRef.setInput('inHand', inHand);
    fixture.componentRef.setInput('shape', 'HEX_FLAT');
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const click = (name: string, within = '') => {
      [...root.querySelectorAll<HTMLButtonElement>(`${within} button`)]
        .find((b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === name)!
        .click();
      fixture.detectChanges();
    };
    const pick = (label: string) => {
      root.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!.click();
      fixture.detectChanges();
    };
    return { fixture, panel: fixture.componentInstance, root, click, pick };
  }

  it('picks a terrain and a vegetation to paint together, each to be left as it is', () => {
    const { panel, click } = create();
    click('Hills', '[aria-labelledby=paint-terrain]');
    click('Broadleaf forest', '[aria-labelledby=paint-vegetation]');
    expect(panel.brush()).toMatchObject({ terrain: HILLS, vegetation: FOREST });

    click('Leave as is', '[aria-labelledby=paint-terrain]');
    expect(panel.brush()).toMatchObject({ terrain: null, vegetation: FOREST });
  });

  it('offers the vegetation that goes with the terrain: a reef in water, the rest on land and islands', () => {
    const offered = (terrain: number | null) => {
      TestBed.resetTestingModule();
      const { root } = create({ terrain, vegetation: FOREST });
      const swatches = [...root.querySelectorAll('[aria-labelledby=paint-vegetation] .swatch')];
      const codes = swatches
        .map((swatch) => swatch.querySelector('canvas')?.dataset['vegetation'])
        .filter((code) => code !== undefined)
        .map(Number);
      const active = swatches.find((swatch) => swatch.classList.contains('active'));
      return { codes, active: active?.textContent?.trim() };
    };
    expect(offered(SEA)).toEqual({ codes: [NO_VEGETATION, REEF], active: 'None' });
    expect(offered(HILLS).codes).not.toContain(REEF);
    for (const terrain of [ARCHIPELAGO, null]) {
      expect(offered(terrain).codes).toEqual(expect.arrayContaining([FOREST, REEF]));
      expect(offered(terrain).active).toBe('Broadleaf forest');
    }
  });

  const hows = (root: HTMLElement) =>
    [...root.querySelectorAll('[aria-label="How to paint"] input')].map((i) =>
      i.getAttribute('aria-label'),
    );

  it('has a tool for each thing to paint, and how to as a setting that goes with it', () => {
    const { panel, root, click } = create({ how: 'fill' });
    expect(
      [...root.querySelectorAll('.tools button')].map((b) => b.getAttribute('aria-label')),
    ).toEqual(['Land', 'Height', 'Rivers', 'Roads', 'Sites']);
    expect(hows(root)).toEqual(['Brush', 'Fill', 'Pick up', 'Erase']);
    click('Rivers');
    expect(panel.brush()).toMatchObject({ what: 'river', how: 'brush' });
    expect(hows(root)).toEqual(['Draw', 'Erase']);
    expect(root.querySelector('input[aria-label="7 hexes"]')).toBeNull();
  });

  it('begins with the brush whatever is taken up, so that no eraser comes along', () => {
    const { panel, click, pick } = create({ what: 'river' });
    pick('Erase');
    expect(panel.brush().how).toBe('erase');
    click('Roads');
    expect(panel.brush()).toMatchObject({ what: 'road', how: 'brush' });
  });

  it('has sites dragged, added or deleted, with nothing to paint them with', () => {
    const { root, click, pick } = create();
    click('Sites');
    expect(hows(root)).toEqual(['Move or add', 'Erase']);
    expect(root.querySelector('.tool-caption')!.textContent).toContain('drag one to move it');
    expect(root.querySelector('.palette')).toBeNull();
    pick('Erase');
    expect(root.querySelector('.tool-caption')!.textContent).toContain('delete it');
  });

  it('erases land in the brush’s size, with no palette in the way, and names the key for it', () => {
    const { root, pick } = create();
    pick('Erase');
    expect(root.querySelector('.palette')).toBeNull();
    expect(root.querySelector('input[aria-label="7 hexes"]')).not.toBeNull();
    const erase = root.querySelector('input[aria-label=Erase]')!.closest('label')!;
    expect(erase.title).toContain('hold Space');
  });

  it('takes a height in meters within its limits, or the usual one', () => {
    const { panel, root, click } = create({ what: 'height' });
    const type = (value: string) => {
      const input = root.querySelector<HTMLInputElement>('input[name=height]')!;
      input.value = value;
      input.dispatchEvent(new Event('change'));
    };
    type('850');
    expect(panel.brush().height).toBe(850);
    type('99999');
    expect(panel.brush().height).toBe(12_000);
    click('Usual height');
    expect(panel.brush().height).toBeNull();
    type('');
    expect(panel.brush().height).toBeNull();
  });

  it('is taken in hand by any choice, and says so until then', () => {
    const { panel, root, pick } = create({}, false);
    expect(root.textContent).toContain('Pick a tool above');
    expect(root.querySelector('.tools .active')).toBeNull();
    pick('Fill');
    expect(panel.inHand()).toBe(true);
    expect(root.querySelector('.tools .active')?.getAttribute('aria-label')).toBe('Land');
  });

  it('says that the map is hidden while the players do not see it', () => {
    const { fixture, root } = create();
    expect(root.textContent).not.toContain('stays hidden');
    fixture.componentRef.setInput('unseen', true);
    fixture.detectChanges();
    expect(root.textContent).toContain('stays hidden');
  });

  it('draws roads through the hexes, or along their sides when asked to', () => {
    const { panel, root, click, pick } = create();
    expect(root.querySelector('[aria-label="How the road runs"]')).toBeNull();
    click('Roads');
    expect(root.querySelector('.tool-caption')!.textContent).toContain('press in a hex');
    pick('Along the sides');
    expect(panel.brush()).toMatchObject({ what: 'road', road: 'sides' });
    expect(root.querySelector('.tool-caption')!.textContent).toContain('press near a side');
    pick('Erase');
    expect(root.querySelector('[aria-label="How the road runs"]')).toBeNull();
  });
});
