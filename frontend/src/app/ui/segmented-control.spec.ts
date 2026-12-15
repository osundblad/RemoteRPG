import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { SegmentedControl, SegmentOption } from './segmented-control';

type Size = 'S' | 'M' | 'L';

const WORDS: readonly SegmentOption<Size>[] = [
  { value: 'S', label: 'Small size', text: 'Small', title: 'Small: for a goblin' },
  { value: 'M', label: 'Medium size', text: 'Medium', title: 'Medium: for a human' },
  { value: 'L', label: 'Large size', text: 'Large', title: 'Large: for an ogre' },
];
const BOTH: readonly SegmentOption<Size>[] = [
  { value: 'S', label: 'Flat top', text: 'Flat top', title: 'Flat top', icon: 'hex-flat' },
  { value: 'L', label: 'Pointy top', text: 'Pointy top', title: 'Pointy top', icon: 'hex-pointy' },
];
const ICONS: readonly SegmentOption<Size>[] = [
  { value: 'S', label: 'Thin', title: 'Thin walls', icon: 'wall-thin' },
  { value: 'L', label: 'Thick', title: 'Thick walls', icon: 'wall-thick' },
];

@Component({
  imports: [SegmentedControl],
  template: `
    <app-segmented-control
      label="Size"
      [options]="words"
      [value]="value()"
      (picked)="picks.push($event)"
    />
    <app-segmented-control label="Walls" [options]="icons" [value]="'S'" />
    <app-segmented-control label="Hexes" [options]="both" [value]="'S'" />
    <app-segmented-control label="Fitted" fitWords [options]="words" [value]="'S'" />
  `,
})
class Host {
  readonly words = WORDS;
  readonly icons = ICONS;
  readonly both = BOTH;
  readonly value = signal<Size | null>('M');
  readonly picks: Size[] = [];
}

function render() {
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const group = (label: string) => root.querySelector(`[role=radiogroup][aria-label="${label}"]`)!;
  const radios = (label: string) => [
    ...group(label).querySelectorAll<HTMLInputElement>('input[type=radio]'),
  ];
  return { fixture, root, group, radios };
}

describe('SegmentedControl', () => {
  it('is a group of radios named by their labels, each showing its few words and saying more on hover', () => {
    const { group, radios } = render();
    expect(radios('Size').map((r) => r.getAttribute('aria-label'))).toEqual([
      'Small size',
      'Medium size',
      'Large size',
    ]);
    const segments = [...group('Size').querySelectorAll('label.segment')];
    expect(segments.map((s) => s.textContent?.trim())).toEqual(['Small', 'Medium', 'Large']);
    expect(segments.map((s) => s.getAttribute('title'))).toEqual(WORDS.map((w) => w.title));
    // The radio is hidden, the segment shown.
    expect(radios('Size').every((r) => r.classList.contains('sr-only'))).toBe(true);
  });

  it('shows an icon in place of words where the choice has one', () => {
    const { group } = render();
    const segments = [...group('Walls').querySelectorAll('label.segment')];
    expect(segments.map((s) => s.querySelector('app-icon') !== null)).toEqual([true, true]);
    expect(segments.map((s) => s.textContent?.trim())).toEqual(['', '']);
  });

  it('shows the icon before the words where the choice has both', () => {
    const { group } = render();
    const segments = [...group('Hexes').querySelectorAll('label.segment')];
    expect(segments.map((s) => s.querySelector('app-icon') !== null)).toEqual([true, true]);
    expect(segments.map((s) => s.textContent?.trim())).toEqual(['Flat top', 'Pointy top']);
  });

  it('shows the value as picked, and none when there is none', () => {
    const { fixture, group, radios } = render();
    expect(radios('Size').map((r) => r.checked)).toEqual([false, true, false]);
    expect(
      [...group('Size').querySelectorAll('.segment.picked')].map((s) => s.textContent?.trim()),
    ).toEqual(['Medium']);

    fixture.componentInstance.value.set(null);
    fixture.detectChanges();
    expect(radios('Size').map((r) => r.checked)).toEqual([false, false, false]);
    expect(group('Size').querySelector('.segment.picked')).toBeNull();
  });

  it('reports a pick, and keeps showing the value until it comes back changed', () => {
    const { fixture, group, radios } = render();
    radios('Size')[2].click();
    fixture.detectChanges();

    expect(fixture.componentInstance.picks).toEqual(['L']);
    expect(group('Size').querySelector('.segment.picked')?.textContent?.trim()).toBe('Medium');

    fixture.componentInstance.value.set('L');
    fixture.detectChanges();
    expect(group('Size').querySelector('.segment.picked')?.textContent?.trim()).toBe('Large');
    // Picking the one picked reports nothing.
    radios('Size')[2].click();
    expect(fixture.componentInstance.picks).toEqual(['L']);
  });

  it('makes the segments of equal width, or as wide as their words where asked', () => {
    const { group } = render();
    const basis = (label: string) =>
      [...group(label).querySelectorAll('label.segment')].map((s) => getComputedStyle(s).flexBasis);
    expect(group('Size').classList).not.toContain('fit-words');
    expect(basis('Size')).toEqual(['0px', '0px', '0px']);
    expect(group('Fitted').classList).toContain('fit-words');
    expect(basis('Fitted')).toEqual(['auto', 'auto', 'auto']);
  });

  it('gives each control its own radio group, so the arrow keys keep to one', () => {
    const { radios } = render();
    const names = (label: string) => new Set(radios(label).map((r) => r.name));
    expect(names('Size').size).toBe(1);
    expect(names('Walls').size).toBe(1);
    expect([...names('Size')][0]).not.toBe([...names('Walls')][0]);
  });
});
