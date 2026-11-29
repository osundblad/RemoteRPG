import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { MaterialSelect } from './material-select';
import { MATERIAL_GROUPS, MATERIALS } from './materials';

function render(value: string | null, none: string | null = null) {
  const fixture = TestBed.createComponent(MaterialSelect);
  fixture.componentRef.setInput('label', 'Bank');
  fixture.componentRef.setInput('value', value);
  fixture.componentRef.setInput('none', none);
  fixture.detectChanges();
  const chosen: (string | null)[] = [];
  fixture.componentInstance.chosen.subscribe((id) => chosen.push(id));
  const select = (fixture.nativeElement as HTMLElement).querySelector('select')!;
  return { select, chosen };
}

describe('MaterialSelect', () => {
  it('offers every material in its group, the chosen one selected', () => {
    const { select } = render('sand');
    expect(select.getAttribute('aria-label')).toBe('Bank');
    expect(select.querySelectorAll('optgroup')).toHaveLength(MATERIAL_GROUPS.length);
    expect(select.querySelectorAll('option')).toHaveLength(MATERIALS.length);
    expect(select.value).toBe('sand');
  });

  it('offers none, when it may be, and gives null for it', () => {
    const { select, chosen } = render(null, 'None');
    expect(select.value).toBe('');
    expect(select.options[0].textContent).toBe('None');
    select.value = 'mud';
    select.dispatchEvent(new Event('change'));
    select.value = '';
    select.dispatchEvent(new Event('change'));
    expect(chosen).toEqual(['mud', null]);
  });
});
