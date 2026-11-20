import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { Stepper } from './stepper';

function setup(inputs: Record<string, unknown>) {
  const fixture = TestBed.createComponent(Stepper);
  for (const [name, value] of Object.entries({ less: 'Less', more: 'More', ...inputs })) {
    fixture.componentRef.setInput(name, value);
  }
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const asked: number[] = [];
  fixture.componentInstance.valueChange.subscribe((value) => asked.push(value));
  const button = (label: string) =>
    root.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement;
  const set = (name: string, value: unknown) => {
    fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
  };
  return { root, asked, button, set };
}

describe('Stepper', () => {
  it('shows − value + with a true minus sign, and asks for one less or one more', () => {
    const { root, asked, button } = setup({ value: 2 });
    expect(root.textContent?.replace(/\s+/g, ' ').trim()).toBe('− 2 +');
    button('Less').click();
    button('More').click();
    expect(asked).toEqual([1, 3]);
  });

  it('says what each button does in its name and its tooltip, as it has no words of its own', () => {
    const { button } = setup({
      value: 2,
      less: 'Less experience in Dodge',
      more: 'More experience in Dodge',
    });
    expect(button('Less experience in Dodge').title).toBe('Less experience in Dodge');
    expect(button('More experience in Dodge').title).toBe('More experience in Dodge');
  });

  it('turns − off at the lowest value, 0 unless given, and + at the highest, if any', () => {
    const { asked, button, set } = setup({ value: 0 });
    expect(button('Less').disabled).toBe(true);
    expect(button('More').disabled).toBe(false);
    set('value', 1_000_000);
    expect(button('More').disabled).toBe(false);

    set('min', 1);
    set('max', 12);
    set('value', 1);
    expect(button('Less').disabled).toBe(true);
    set('value', 12);
    expect(button('Less').disabled).toBe(false);
    expect(button('More').disabled).toBe(true);
    button('More').click();
    expect(asked).toEqual([]);
  });

  it('names the value it shows, set off in the accent colour when asked', () => {
    const { root, set } = setup({ value: 3, label: 'Experience in Dodge' });
    expect(root.querySelector('[aria-label="Experience in Dodge"]')?.textContent).toBe('3');
    expect(root.classList).not.toContain('accent');
    set('accent', true);
    expect(root.classList).toContain('accent');
  });

  it('shows the content it is given between the buttons instead of the value', () => {
    @Component({
      imports: [Stepper],
      template: `<app-stepper [value]="value()" [max]="12" less="Lower" more="Raise"
        ><span class="shown">{{ value() }}/12</span></app-stepper
      >`,
    })
    class Host {
      readonly value = signal(3);
    }
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.textContent?.replace(/\s+/g, ' ').trim()).toBe('− 3/12 +');
    expect(root.querySelector('.count')).toBeNull();
  });
});
