import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { Icon } from './icon';
import { iconSvg, isIconName } from './icon-svg';
import { ICONS, IconName } from './icons';

/** An element and its children as tags with their attributes, sorted: what draws it, whoever made it. */
function shape(el: Element): unknown {
  const attributes = [...el.attributes]
    .filter((a) => !a.name.startsWith('_ng') && !a.name.startsWith('ng-'))
    .map((a) => `${a.name}=${a.value}`)
    .sort();
  return { tag: el.tagName.toLowerCase(), attributes, children: [...el.children].map(shape) };
}

/** The icon as the component draws it. */
function rendered(name: IconName, size: number): Element {
  const fixture = TestBed.createComponent(Icon);
  fixture.componentRef.setInput('name', name);
  fixture.componentRef.setInput('size', size);
  fixture.detectChanges();
  return (fixture.nativeElement as HTMLElement).querySelector('svg')!;
}

describe('iconSvg', () => {
  it('draws every icon as the icon component does', () => {
    for (const name of Object.keys(ICONS) as IconName[]) {
      expect(shape(iconSvg(name)), name).toEqual(shape(rendered(name, 18)));
    }
  });

  it('takes the size asked for, and hides from screen readers', () => {
    const svg = iconSvg('draw', 24);
    expect(svg.getAttribute('width')).toBe('24');
    expect(svg.getAttribute('height')).toBe('24');
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.namespaceURI).toBe('http://www.w3.org/2000/svg');
  });
});

describe('isIconName', () => {
  it('knows the shared icons, and nothing else', () => {
    expect(isIconName('draw')).toBe(true);
    expect(isIconName('no-such-icon')).toBe(false);
    expect(isIconName('toString')).toBe(false);
  });
});
