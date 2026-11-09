import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { FoldSection } from './fold-section';

const SECTION_TYPE = 'application/x-rrpg-section';

/** jsdom has no DragEvent with a data transfer, so build one from a plain event. */
function dragEvent(type: string, data: Record<string, string>, clientY = 0): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, {
    clientY,
    dataTransfer: {
      types: Object.keys(data),
      getData: (key: string) => data[key] ?? '',
      setData: (key: string, value: string) => (data[key] = value),
      dropEffect: 'none',
      effectAllowed: 'all',
    },
  });
  return event;
}

function setup(reorderable: boolean) {
  const fixture = TestBed.createComponent(FoldSection);
  fixture.componentRef.setInput('heading', 'Tokens');
  fixture.componentRef.setInput('reorderable', reorderable);
  fixture.detectChanges();
  const host = fixture.nativeElement as HTMLElement;
  const dropped: { heading: string; after: boolean }[] = [];
  const nudged: number[] = [];
  fixture.componentInstance.sectionDropped.subscribe((d) => dropped.push(d));
  fixture.componentInstance.nudged.subscribe((n) => nudged.push(n));
  return { fixture, host, dropped, nudged };
}

describe('FoldSection', () => {
  it('puts its heading on the drag and takes drops of other sections', () => {
    const { fixture, host, dropped } = setup(true);
    const data: Record<string, string> = {};
    host.querySelector('summary')!.dispatchEvent(dragEvent('dragstart', data));
    expect(data[SECTION_TYPE]).toBe('Tokens');

    const over = dragEvent('dragover', { [SECTION_TYPE]: '' }, 0);
    host.dispatchEvent(over);
    fixture.detectChanges();
    expect(over.defaultPrevented).toBe(true);
    expect(host.classList.contains('drop-before')).toBe(true);

    host.dispatchEvent(dragEvent('drop', { [SECTION_TYPE]: 'People' }, 0));
    host.dispatchEvent(dragEvent('drop', { [SECTION_TYPE]: 'Tokens' }, 0));
    fixture.detectChanges();
    expect(dropped).toEqual([{ heading: 'People', after: false }]);
    expect(host.classList.contains('drop-before')).toBe(false);
  });

  it('moves with the arrow keys on its grip', () => {
    const { host, nudged } = setup(true);
    const grip = host.querySelector('[aria-label="Move Tokens section"]')!;
    grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
    grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    expect(nudged).toEqual([-1, 1]);
  });

  it('is neither draggable nor a drop target unless reorderable', () => {
    const { host, dropped } = setup(false);
    expect(host.querySelector('summary')!.hasAttribute('draggable')).toBe(false);
    expect(host.querySelector('.grip')).toBeNull();
    const over = dragEvent('dragover', { [SECTION_TYPE]: '' });
    host.dispatchEvent(over);
    expect(over.defaultPrevented).toBe(false);
    host.dispatchEvent(dragEvent('drop', { [SECTION_TYPE]: 'People' }));
    expect(dropped).toEqual([]);
  });
});
