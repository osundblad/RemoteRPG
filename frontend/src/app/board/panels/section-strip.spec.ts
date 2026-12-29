import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { dataTransfer, dragEvent } from '../../../testing/drag-events';
import {
  inSavedOrder,
  loadSection,
  loadSectionOrder,
  saveSection,
  saveSectionOrder,
  SectionStrip,
  StripSection,
  withSectionMoved,
} from './section-strip';

const sections: StripSection[] = [
  { id: 'people', label: 'People', icon: 'people' },
  { id: 'rules', label: 'Rules', icon: 'rules' },
  { id: 'dice', label: 'Dice', icon: 'dice' },
];

function setup(reorderable = true) {
  const fixture = TestBed.createComponent(SectionStrip);
  fixture.componentRef.setInput('sections', sections);
  fixture.componentRef.setInput('active', 'people');
  fixture.componentRef.setInput('side', 'right');
  fixture.componentRef.setInput('reorderable', reorderable);
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const moves: { id: string; target: string; after: boolean }[] = [];
  fixture.componentInstance.moved.subscribe((m) => moves.push(m));
  const buttons = () => [...root.querySelectorAll<HTMLButtonElement>('button')];
  // Each icon is 40px high from y = 0, as far as the drop is concerned.
  buttons().forEach((b) => (b.getBoundingClientRect = () => ({ top: 0, height: 40 }) as DOMRect));
  const press = (button: HTMLElement, key: string, altKey: boolean) =>
    button.dispatchEvent(new KeyboardEvent('keydown', { key, altKey, cancelable: true }));
  return { fixture, root, moves, buttons, press };
}

describe('SectionStrip', () => {
  it('puts a section dragged onto another one before or after it', () => {
    const { moves, buttons } = setup();
    const [people, , dice] = buttons();
    expect(dice.getAttribute('draggable')).toBe('true');

    const data = dataTransfer();
    dice.dispatchEvent(dragEvent('dragstart', data, { clientY: 20 }));
    people.dispatchEvent(dragEvent('drop', data, { clientY: 10 }));
    const again = dataTransfer();
    people.dispatchEvent(dragEvent('dragstart', again, { clientY: 20 }));
    dice.dispatchEvent(dragEvent('drop', again, { clientY: 30 }));
    const onItself = dataTransfer();
    people.dispatchEvent(dragEvent('dragstart', onItself, { clientY: 20 }));
    people.dispatchEvent(dragEvent('drop', onItself, { clientY: 30 }));

    expect(moves).toEqual([
      { id: 'dice', target: 'people', after: false },
      { id: 'people', target: 'dice', after: true },
    ]);
  });

  it('keeps the drop line while the pointer moves onto the icon inside a section', () => {
    const { fixture, root, buttons } = setup();
    const [people, , dice] = buttons();
    const data = dataTransfer();
    dice.dispatchEvent(dragEvent('dragstart', data, { clientY: 20 }));
    people.dispatchEvent(dragEvent('dragover', data, { clientY: 10 }));
    fixture.detectChanges();
    expect(people.classList).toContain('drop-before');

    people.dispatchEvent(
      dragEvent('dragleave', data, {
        clientY: 10,
        relatedTarget: people.querySelector('app-icon'),
      }),
    );
    fixture.detectChanges();
    expect(people.classList).toContain('drop-before');

    people.dispatchEvent(dragEvent('dragleave', data, { clientY: 10, relatedTarget: root }));
    fixture.detectChanges();
    expect(people.classList).not.toContain('drop-before');
  });

  it('takes no sections dragged from the strip of the other panel', () => {
    const left = setup();
    const right = setup();
    const data = dataTransfer();
    left.buttons()[2].dispatchEvent(dragEvent('dragstart', data, { clientY: 20 }));
    const over = dragEvent('dragover', data, { clientY: 10 });
    right.buttons()[0].dispatchEvent(over);
    right.buttons()[0].dispatchEvent(dragEvent('drop', data, { clientY: 10 }));
    expect(over.defaultPrevented).toBe(false);
    expect(right.moves).toEqual([]);
  });

  it('moves the focused section with Alt+Up/Down, while the arrow keys alone move the focus', async () => {
    const { fixture, moves, buttons, press } = setup();
    const [people, rules] = buttons();
    people.focus();
    press(people, 'ArrowDown', false);
    expect(document.activeElement).toBe(rules);

    press(rules, 'ArrowUp', true);
    press(people, 'ArrowUp', true); // already first
    expect(moves).toEqual([{ id: 'rules', target: 'people', after: false }]);

    // The parent puts the sections in the new order; the focus stays on the moved one.
    fixture.componentRef.setInput('sections', [sections[1], sections[0], sections[2]]);
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve));
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Rules section');
  });

  it('keeps its order unless reorderable', () => {
    const { moves, buttons, press } = setup(false);
    const [people, rules] = buttons();
    expect(people.hasAttribute('draggable')).toBe(false);
    press(people, 'ArrowDown', true);
    const data = dataTransfer();
    rules.dispatchEvent(dragEvent('dragstart', data, { clientY: 20 }));
    people.dispatchEvent(dragEvent('drop', data, { clientY: 10 }));
    expect(moves).toEqual([]);
  });
});

describe('SectionStrip icons', () => {
  it('reports the icon clicked, and marks the section shown and the pinned one', () => {
    const { fixture, buttons } = setup();
    const picked: string[] = [];
    fixture.componentInstance.picked.subscribe((id) => picked.push(id));
    fixture.componentRef.setInput('pinned', 'dice');
    fixture.detectChanges();

    buttons()[1].click();

    expect(picked).toEqual(['rules']);
    expect(buttons().map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'true']);
    expect(buttons()[2].title).toBe('Dice (pinned below the other sections)');
    expect(buttons()[2].getAttribute('aria-description')).toBe('pinned');
  });

  it('shows how many new things a section has, as 9+ past nine', () => {
    const { fixture, root, buttons } = setup();
    fixture.componentRef.setInput('sections', [
      { ...sections[0], badge: 3 },
      { ...sections[1], badge: 12 },
      { ...sections[2], badge: 0 },
    ]);
    fixture.detectChanges();

    expect([...root.querySelectorAll('.badge')].map((b) => b.textContent)).toEqual(['3', '9+']);
    expect(buttons()[0].title).toBe('People (3 new)');
    expect(buttons()[1].getAttribute('aria-description')).toBe('12 new');
    expect(buttons()[2].getAttribute('aria-description')).toBeNull();
  });

  it('keeps the focus on the first or last icon at the ends of the strip', () => {
    const { root, buttons, press } = setup();
    document.body.append(root);
    buttons()[0].focus();

    press(buttons()[0], 'ArrowUp', false);
    expect(document.activeElement).toBe(buttons()[0]);
    press(buttons()[0], 'ArrowDown', false);
    press(buttons()[1], 'ArrowDown', false);
    press(buttons()[2], 'ArrowDown', false);
    expect(document.activeElement).toBe(buttons()[2]);
    root.remove();
  });

  it('names itself and says which edge it is on', () => {
    const { root } = setup();

    expect(root.getAttribute('role')).toBe('toolbar');
    expect(root.getAttribute('aria-label')).toBe('Sections');
    expect(root.classList).toContain('right');
  });
});

describe('remembered sections', () => {
  afterEach(() => localStorage.clear());

  it('remembers the section shown, or that the panel was hidden', () => {
    expect(loadSection('rrpg.test.section', 'people')).toBe('people');

    saveSection('rrpg.test.section', 'dice');
    expect(loadSection('rrpg.test.section', 'people')).toBe('dice');
    saveSection('rrpg.test.section', null);
    expect(loadSection('rrpg.test.section', 'people')).toBeNull();
  });

  it('remembers the order, keeping the sections the viewer does not have after those they followed', () => {
    expect(
      saveSectionOrder('rrpg.test.order', ['dice', 'people'], ['people', 'map', 'dice']),
    ).toEqual(['dice', 'people', 'map']);
    expect(saveSectionOrder('rrpg.test.order', ['b', 'a'], ['x', 'a', 'y', 'z', 'b'])).toEqual([
      ...['x', 'b', 'a', 'y', 'z'],
    ]);
    saveSectionOrder('rrpg.test.order', ['dice', 'people'], ['people', 'map', 'dice']);

    expect(loadSectionOrder('rrpg.test.order', ['people', 'dice'])).toEqual(['dice', 'people']);
  });

  it('reads no order from something that is not one', () => {
    localStorage.setItem('rrpg.test.order', '{"dice":1}');
    expect(loadSectionOrder('rrpg.test.order', ['dice'])).toEqual([]);
    localStorage.setItem('rrpg.test.order', 'not json');
    expect(loadSectionOrder('rrpg.test.order', ['dice'])).toEqual([]);
  });

  it('puts the sections in the order saved, a new one after the one it follows in their own order', () => {
    expect(inSavedOrder(['people', 'rules', 'dice', 'map'], ['dice', 'people'])).toEqual([
      'dice',
      'map',
      'people',
      'rules',
    ]);
    expect(inSavedOrder(['play', 'draw', 'notes'], ['notes', 'draw'])).toEqual([
      ...['play', 'notes', 'draw'],
    ]);
  });

  it('moves a section before or after another, and knows no section it does not have', () => {
    const order = ['people', 'rules', 'dice'];

    expect(withSectionMoved(order, 'dice', 'people', false)).toEqual(['dice', 'people', 'rules']);
    expect(withSectionMoved(order, 'people', 'dice', true)).toEqual(['rules', 'dice', 'people']);
    expect(withSectionMoved(order, 'map', 'people', false)).toBeNull();
  });
});
