import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_BACKGROUND_PALETTE } from '../core/settings.service';
import { DEFAULT_GROUND, GROUND_KEY, TokenPreview } from './token-preview';

function render() {
  const fixture = TestBed.createComponent(TokenPreview);
  fixture.componentRef.setInput('src', 'blob:orc');
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const swatch = (color: string) =>
    el.querySelector<HTMLButtonElement>(`[aria-label="Use color ${color}"]`);
  return {
    fixture,
    el,
    swatch,
    /** The color behind the tokens. */
    ground: () => el.querySelector<HTMLElement>('.ground')!.style.backgroundColor,
    recent: () => [...el.querySelectorAll('.recent')].map((r) => r.getAttribute('aria-label')),
    /** Picks a color by its hex value, as in the board's palettes. */
    pick: (color: string) => {
      el.querySelector<HTMLButtonElement>('app-color-picker .trigger')!.click();
      fixture.detectChanges();
      const hex = el.querySelector<HTMLInputElement>('.hex')!;
      hex.value = color;
      hex.dispatchEvent(new Event('change'));
      el.querySelector<HTMLButtonElement>('app-color-picker .trigger')!.click();
      fixture.detectChanges();
    },
  };
}

describe('TokenPreview', () => {
  beforeEach(() => localStorage.clear());

  it('shows the token alone, without a rim, at the size it has on the board and twice as large', () => {
    const { el, fixture } = render();
    const tokens = [...el.querySelectorAll<HTMLElement>('.token')];
    expect(tokens.map((t) => t.style.width)).toEqual(['52px', '104px']);
    expect(tokens.map((t) => t.style.height)).toEqual(['52px', '104px']);
    expect(tokens.map((t) => t.style.border)).toEqual(['', '']);
    expect([...el.querySelectorAll('img')].map((i) => i.alt)).toEqual([
      'The token',
      'The token, twice as large',
    ]);
    fixture.componentRef.setInput('src', null);
    fixture.detectChanges();
    expect(el.querySelector('img')).toBeNull();
  });

  it('offers the colors of the background palette behind the token', () => {
    const { swatch, ground, fixture } = render();
    expect(ground()).toBe('rgb(109, 115, 88)');
    for (const color of DEFAULT_BACKGROUND_PALETTE) {
      expect(swatch(color)).not.toBeNull();
    }
    swatch('#000000')!.click();
    fixture.detectChanges();
    expect(ground()).toBe('rgb(0, 0, 0)');
  });

  it('remembers the color and the five used last for the next visit', () => {
    const first = render();
    const picked = ['#111111', '#222222', '#333333', '#444444', '#555555'];
    picked.forEach(first.pick);
    first.fixture.destroy();

    const next = render();
    expect(next.ground()).toBe('rgb(85, 85, 85)');
    expect(next.recent()).toEqual([...picked].reverse().map((color) => `Use color ${color}`));
  });

  it('leaves out what is kept and is no color', () => {
    localStorage.setItem(GROUND_KEY, '{"color":"url(x)","recent":["#123456",7,"red"]}');
    const { ground, recent } = render();
    expect(ground()).toBe('rgb(109, 115, 88)');
    expect(recent()).toContain('Use color #123456');
    expect(recent()).toEqual([`Use color ${DEFAULT_GROUND}`, 'Use color #123456']);
  });
});
