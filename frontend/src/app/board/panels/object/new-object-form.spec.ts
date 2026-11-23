import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { provideBoardActions } from '../../../../testing/board-actions';
import { NewObject, NewObjectForm } from './new-object-form';

describe('NewObjectForm', () => {
  function setup() {
    const actions = provideBoardActions();
    const fixture = TestBed.createComponent(NewObjectForm);
    fixture.componentRef.setInput('open', true);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const added: NewObject[] = [];
    actions.addObject.mockImplementation(async (o) => void added.push(o));
    const field = (text: string) =>
      [...el.querySelectorAll('label')]
        .find((l) => l.textContent?.trim().startsWith(text))
        ?.querySelector('input') as HTMLInputElement;
    const type = (input: HTMLInputElement, text: string) => {
      input.value = text;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    const add = () =>
      [...el.querySelectorAll('button')].find((b) =>
        b.textContent?.includes('Add to board'),
      ) as HTMLButtonElement;
    return { fixture, el, added, field, type, add };
  }

  it('shows nothing while closed, and keeps what was filled in for the next time it opens', () => {
    const { fixture, el, field, type } = setup();
    type(field('Name'), 'Pillar');
    type(field('Width'), '3');
    fixture.componentRef.setInput('open', false);
    fixture.detectChanges();
    expect(el.querySelector('fieldset')).toBeNull();

    fixture.componentRef.setInput('open', true);
    fixture.detectChanges();
    expect(field('Name').value).toBe('Pillar');
    expect(field('Width').value).toBe('3');
  });

  it('is filled in with an object to start with, and adds its description', () => {
    const { fixture, el, added, field, add } = setup();
    fixture.componentRef.setInput('start', {
      name: 'Well',
      description: 'Deep',
      width: 2,
      height: 2,
      round: true,
      color: '#112233',
    });
    fixture.detectChanges();
    expect(field('Name').value).toBe('Well');
    expect(field('Diameter').value).toBe('2');
    const description = el.querySelector('textarea')!;
    expect(description.value).toBe('Deep');
    description.value = ' Deep and dark ';
    description.dispatchEvent(new Event('input'));
    add().click();
    fixture.detectChanges();

    expect(added).toEqual([
      expect.objectContaining({
        name: 'Well',
        width: 2,
        height: 2,
        round: true,
        color: '#112233',
        description: 'Deep and dark',
      }),
    ]);
    expect(description.value).toBe('');
  });

  it('keeps the color of new objects when the one to start with has none', () => {
    const { fixture, added, add } = setup();
    fixture.componentRef.setInput('start', {
      name: null,
      description: null,
      width: 1,
      height: 3,
      round: false,
      color: null,
    });
    fixture.detectChanges();
    expect(add().disabled).toBe(true); // it has no name yet
    fixture.componentInstance['name'].set('Bench');
    fixture.detectChanges();
    add().click();

    expect(added[0]).toMatchObject({ height: 3, color: '#808080' });
    expect(added[0].description).toBeUndefined();
  });

  it('refuses a size outside the sizes allowed, and clears only the name after adding', () => {
    const { fixture, added, field, type, add } = setup();
    type(field('Name'), 'Crate');
    type(field('Height'), '60');
    expect(add().disabled).toBe(true);
    type(field('Height'), '1.234');
    add().click();
    fixture.detectChanges();
    expect(added).toEqual([expect.objectContaining({ name: 'Crate', width: 1, height: 1.23 })]);

    expect(field('Name').value).toBe('');
    expect(field('Height').value).toBe('1.234');
    expect(add().disabled).toBe(true);
  });
});
