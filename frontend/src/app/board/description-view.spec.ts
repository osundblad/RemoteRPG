import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DescriptionView } from './description-view';

function render(text: string): HTMLElement {
  const fixture = TestBed.createComponent(DescriptionView);
  fixture.componentRef.setInput('text', text);
  fixture.detectChanges();
  document.body.appendChild(fixture.nativeElement);
  return fixture.nativeElement as HTMLElement;
}

describe('DescriptionView', () => {
  // The test DOM has no browser defaults: give paragraphs the margins a browser gives them.
  let browserDefaults: HTMLStyleElement;
  beforeEach(() => {
    browserDefaults = document.createElement('style');
    browserDefaults.textContent = 'p { margin: 16px 0; }';
    document.head.appendChild(browserDefaults);
  });
  afterEach(() => browserDefaults.remove());

  it('leaves no room above the first paragraph or below the last', () => {
    const [first, middle, last] = [...render('First\n\nMiddle\n\nLast').querySelectorAll('p')];
    expect(parseFloat(getComputedStyle(first).marginTop)).toBe(0);
    expect(getComputedStyle(middle).marginTop).toBe('16px');
    expect(parseFloat(getComputedStyle(last).marginBottom)).toBe(0);
  });

  it('keeps pictures within its width', () => {
    const img = render('![map](data:image/png;base64,AA==)').querySelector('img')!;
    expect(getComputedStyle(img).maxWidth).toBe('100%');
  });
});
