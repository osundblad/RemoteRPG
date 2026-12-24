import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { mapObject } from '../../../../testing/pixi-board';
import type { MapObject } from '../../../core/models';
import { ObjectStairsFields } from './object-stairs-fields';

const foot = mapObject({ id: 'foot', name: 'Foot', stairs: { up: { tag: 'A' } } });
const top = mapObject({ id: 'top', name: 'Top', stairs: { down: { tag: 'A' } } });
const crate = mapObject({ id: 'crate', name: 'Crate' });

describe('ObjectStairsFields', () => {
  function create(object: MapObject, objects: MapObject[] = [foot, top, crate]) {
    const fixture = TestBed.createComponent(ObjectStairsFields);
    const root = fixture.nativeElement as HTMLElement;
    fixture.componentRef.setInput('object', object);
    fixture.componentRef.setInput('objects', objects);
    const changed = vi.fn();
    const shown = vi.fn();
    fixture.componentInstance.stairsChange.subscribe(changed);
    fixture.componentInstance.shown.subscribe(shown);
    fixture.detectChanges();
    const field = (name: string) => root.querySelector<HTMLInputElement>(`[name=${name}]`)!;
    const type = (name: string, value: string) => {
      field(name).value = value;
      field(name).dispatchEvent(new Event('change'));
      fixture.detectChanges();
    };
    const text = (selector: string) =>
      root.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim();
    return { fixture, root, changed, shown, field, type, text };
  }

  it('shows the tags and where each leads, with Show for the other stairs', () => {
    const { root, field, text, shown } = create(foot);

    expect([field('upTag').value, field('downTag').value]).toEqual(['A', '']);
    expect(text('.match')).toBe('Leads to Top down A. Show');
    root.querySelector<HTMLButtonElement>('.match button')!.click();
    expect(shown).toHaveBeenCalledExactlyOnceWith(top);
  });

  it('says when a tag has no match, and when both go the same way', () => {
    expect(create(foot, [foot]).text('.match')).toBe('No other stairs on this map have tag A.');
    const other = { ...top, stairs: { up: { tag: 'a' } } };
    expect(create(foot, [foot, other]).text('.match')).toBe(
      'Leads to Top up a. Both stairs with tag A go up. Show',
    );
  });

  it('reports a tag when its field is left, trimmed, keeping the other one', () => {
    const { type, changed } = create(foot);

    type('downTag', ' B ');
    expect(changed).toHaveBeenLastCalledWith({ up: { tag: 'A' }, down: { tag: 'B' } });
    type('upTag', ' A ');
    expect(changed).toHaveBeenCalledOnce();
  });

  it('keeps where a way is walked when its tag is changed', () => {
    const walked = { x: -0.25, y: 0.1 };
    const { type, changed } = create({ ...foot, stairs: { up: { tag: 'A', ...walked } } });

    type('downTag', 'B');
    expect(changed).toHaveBeenLastCalledWith({ up: { tag: 'A', ...walked }, down: { tag: 'B' } });
    type('upTag', 'C');
    expect(changed.mock.lastCall![0].up).toEqual({ tag: 'C', ...walked });
  });

  it('reports an object without a tag left as no stairs', () => {
    const { type, changed } = create(foot);

    type('upTag', '');

    expect(changed).toHaveBeenCalledExactlyOnceWith({});
  });

  it('refuses a tag two others share, and the same tag both ways, putting the old one back', () => {
    const { fixture, type, changed, field, text } = create(crate);
    type('upTag', 'a');
    expect(text('.error')).toBe('Tag a already joins Foot up A and Top down A. Use another tag.');
    expect(field('upTag').value).toBe('');

    fixture.componentRef.setInput('object', foot);
    fixture.detectChanges();
    expect(text('.error')).toBeUndefined(); // forgotten with the object
    type('downTag', 'A');
    expect(text('.error')).toBe('Up and down need different tags.');
    expect(changed).not.toHaveBeenCalled();
  });

  it('says that a letter in the picture stays, once a tag is changed', () => {
    const { root, type } = create({ ...foot, imageId: 'flight' });
    expect(root.textContent).not.toContain('letter');

    type('upTag', 'C');

    expect(root.textContent).toContain('A letter drawn in the picture stays as it is.');
  });
});
