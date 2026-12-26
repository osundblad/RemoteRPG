import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { clicksWhileHeld } from '../../../../testing/held-enter';
import { SheetSkills, SkillRow } from './sheet-skills';

@Component({
  imports: [SheetSkills],
  template: `
    <app-sheet-skills
      [rows]="rows()"
      [skillValue]="value"
      [rolls]="rolls()"
      (rolled)="rolled.push($event)"
    />
    <ng-template #value let-skill
      ><b>{{ skill.value }}%</b></ng-template
    >
  `,
})
class Host {
  readonly rows = input.required<SkillRow[]>();
  readonly rolls = input(false);
  readonly rolled: string[] = [];
}

function skill(name: string, value: number): SkillRow {
  return {
    name,
    shown: name.replace('{weapon}', 'Sword'),
    base: value,
    value,
    change: 0,
    title: '',
  };
}

describe('SheetSkills', () => {
  it('lists each skill by its shown name, with its value as the sheet shows it', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentRef.setInput('rows', [skill('Dodge', 40), skill('Attack with {weapon}', 55)]);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;

    expect(
      [...root.querySelectorAll('[aria-label=Skills] li')].map((li) => [
        li.querySelector('.skill-name')?.textContent,
        li.querySelector('b')?.textContent,
      ]),
    ).toEqual([
      ['Dodge', '40%'],
      ['Attack with Sword', '55%'],
    ]);
  });

  it('rolls a skill by its name when its shown name is clicked, where the sheet rolls', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentRef.setInput('rows', [skill('Attack with {weapon}', 55)]);
    fixture.componentRef.setInput('rolls', true);
    fixture.detectChanges();
    const roll = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      'button.roll',
    )!;

    expect(roll.textContent?.trim()).toBe('Attack with Sword');
    expect(roll.title).toBe('Roll Attack with Sword (55)');
    roll.click();

    expect(fixture.componentInstance.rolled).toEqual(['Attack with {weapon}']);
    expect(clicksWhileHeld(roll)).toBe(false);
  });
});
