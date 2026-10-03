import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { Participant } from '../../core/models';
import { PeoplePanel } from './people-panel';

const people: Participant[] = [
  { id: 'g', displayName: 'Gwen', role: 'GM' },
  { id: 'a', displayName: 'Alice', role: 'PLAYER' },
];

describe('PeoplePanel', () => {
  function create(rejoinLink: ((p: Participant) => Promise<string>) | null) {
    const fixture = TestBed.createComponent(PeoplePanel);
    fixture.componentRef.setInput('participants', people);
    fixture.componentRef.setInput('rejoinLink', rejoinLink);
    fixture.detectChanges();
    return fixture;
  }

  it('offers no rejoin links to players', () => {
    const fixture = create(null);
    expect(fixture.nativeElement.querySelectorAll('button')).toHaveLength(0);
  });

  it('lets the GM copy a rejoin link for each player, but not for the GM', async () => {
    const written: string[] = [];
    vi.stubGlobal('navigator', { clipboard: { writeText: async (t: string) => written.push(t) } });
    const asked: string[] = [];
    const fixture = create(async (p) => {
      asked.push(p.id);
      return `link-for-${p.displayName}`;
    });
    const buttons = fixture.nativeElement.querySelectorAll(
      'button',
    ) as NodeListOf<HTMLButtonElement>;

    expect(buttons).toHaveLength(1);
    expect(buttons[0].getAttribute('aria-label')).toBe('Copy rejoin link for Alice');
    buttons[0].click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(asked).toEqual(['a']);
    expect(written).toEqual(['link-for-Alice']);
    expect(buttons[0].textContent?.trim()).toBe('Copied');
    vi.unstubAllGlobals();
  });
});
