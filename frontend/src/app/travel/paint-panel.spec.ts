import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { installPixiCanvas } from '../../testing/pixi-canvas';
import { Brush, FIRST_BRUSH } from './brush';
import { FOREST, HILLS, SEA } from './land-kinds';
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

  it('offers no vegetation for water', () => {
    const { root } = create({ terrain: SEA });
    expect(root.textContent).toContain('Nothing grows on water');
    expect(root.textContent).not.toContain('Broadleaf forest');
  });

  it('has rivers drawn or erased, and takes the brush again where a fill or pick makes no sense', () => {
    const { panel, root, pick } = create({ how: 'fill' });
    pick('Rivers');
    expect(panel.brush()).toMatchObject({ what: 'river', how: 'brush' });
    const labels = [...root.querySelectorAll('.tools button')].map((b) =>
      b.getAttribute('aria-label'),
    );
    expect(labels).toEqual(['Brush', 'Erase']);
    expect(root.querySelector('input[aria-label="7 hexes"]')).toBeNull();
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
    const { panel, root, click } = create({}, false);
    expect(root.textContent).toContain('Pick a tool above to paint');
    expect(root.querySelector('.tools .active')).toBeNull();
    click('Fill');
    expect(panel.inHand()).toBe(true);
    expect(root.querySelector('.tools .active')?.getAttribute('aria-label')).toBe('Fill');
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
    pick('Roads');
    expect(root.querySelector('.tool-caption')!.textContent).toContain('through the hexes');
    click('Along the sides');
    expect(panel.brush()).toMatchObject({ what: 'road', road: 'sides' });
    expect(root.querySelector('.tool-caption')!.textContent).toContain('bank of a river');
    click('Erase');
    expect(root.querySelector('[aria-label="How the road runs"]')).toBeNull();
  });
});
