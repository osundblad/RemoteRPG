import { TestBed } from '@angular/core/testing';
import { ExperienceStepper } from './experience-stepper';

function setup(inputs: Record<string, unknown>) {
  const fixture = TestBed.createComponent(ExperienceStepper);
  for (const [name, value] of Object.entries(inputs)) {
    fixture.componentRef.setInput(name, value);
  }
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const button = (label: string) =>
    root.querySelector(`[aria-label="${label}"]`) as HTMLButtonElement | null;
  return { fixture, root, button };
}

describe('ExperienceStepper', () => {
  it('shows only − value +, naming the skill and owner only in the buttons’ names', () => {
    const { fixture, root, button } = setup({ value: 2, skill: 'Dodge', owner: 'Pip' });
    const steps: number[] = [];
    fixture.componentInstance.stepped.subscribe((s) => steps.push(s));
    expect(root.textContent?.replace(/\s+/g, ' ').trim()).toBe('− 2 +');
    expect(root.getAttribute('title')).toBeNull();
    button('Less experience in Dodge for Pip')!.click();
    button('More experience in Dodge for Pip')!.click();
    expect(steps).toEqual([-1, 1]);
  });

  it('says what each button does in its tooltip, as it has no words of its own', () => {
    const { button } = setup({ value: 2, skill: 'Dodge', owner: 'Pip' });
    expect(button('Less experience in Dodge for Pip')!.title).toBe(
      'Less experience in Dodge for Pip',
    );
    expect(button('More experience in Dodge for Pip')!.title).toBe(
      'More experience in Dodge for Pip',
    );
  });

  it('names held experience as such', () => {
    const { root, button } = setup({ value: 1, skill: 'Dodge', held: true });
    expect(root.classList).toContain('held');
    expect(button('Less held experience in Dodge')).not.toBeNull();
    expect(button('More held experience in Dodge')).not.toBeNull();
  });

  it('turns − off at 0', () => {
    const { fixture, button } = setup({ value: 0, skill: 'Dodge' });
    expect(button('Less experience in Dodge')!.disabled).toBe(true);
    fixture.componentRef.setInput('value', 3);
    fixture.detectChanges();
    expect(button('Less experience in Dodge')!.disabled).toBe(false);
  });
});
