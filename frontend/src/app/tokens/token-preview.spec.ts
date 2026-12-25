import { TestBed } from '@angular/core/testing';
import { expect, it } from 'vitest';
import { TokenPreview } from './token-preview';

it('shows the token as a PC and as an NPC, as the board draws them and twice as large', () => {
  const fixture = TestBed.createComponent(TokenPreview);
  fixture.componentRef.setInput('src', 'blob:orc');
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;

  const discs = [...el.querySelectorAll<HTMLElement>('.disc')].map((d) => [
    d.style.width,
    d.style.borderWidth,
  ]);
  expect(discs).toEqual([
    ['52px', '4px'],
    ['52px', '4px'],
    ['104px', '8px'],
    ['104px', '8px'],
  ]);
  expect([...el.querySelectorAll('img')].map((i) => i.alt).slice(0, 2)).toEqual([
    'The token as a PC',
    'The token as an NPC',
  ]);
  fixture.componentRef.setInput('src', null);
  fixture.detectChanges();
  expect(el.querySelector('img')).toBeNull();
});
