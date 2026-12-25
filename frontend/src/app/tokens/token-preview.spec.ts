import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { GROUND_KEY, TokenPreview } from './token-preview';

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

  it('starts on black, and offers black, gray and white first, then brown and blue', () => {
    const { el, swatch, ground, fixture } = render();
    expect(ground()).toBe('rgb(0, 0, 0)');
    expect([...el.querySelectorAll('.swatch')].map((s) => s.getAttribute('aria-label'))).toEqual([
      'Use color #000000',
      'Use color #808080',
      'Use color #ffffff',
      'Use color #7a6a4f',
      'Use color #1f3b57',
    ]);
    swatch('#ffffff')!.click();
    fixture.detectChanges();
    expect(ground()).toBe('rgb(255, 255, 255)');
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
    expect(ground()).toBe('rgb(0, 0, 0)');
    expect(recent()).toEqual(['Use color #123456']);
  });
});
