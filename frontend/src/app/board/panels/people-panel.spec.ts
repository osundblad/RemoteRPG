import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { Participant } from '../../core/models';
import { PeoplePanel } from './people-panel';

const people: Participant[] = [
  { id: 'g', displayName: 'Gwen', role: 'GM', connected: true },
  { id: 'a', displayName: 'Alice', role: 'PLAYER', connected: true },
  { id: 'b', displayName: 'Bob', role: 'PLAYER', connected: false },
];

describe('PeoplePanel', () => {
  function create(rejoinLink: ((p: Participant) => Promise<string>) | null) {
    const fixture = TestBed.createComponent(PeoplePanel);
    fixture.componentRef.setInput('participants', people);
    fixture.componentRef.setInput('rejoinLink', rejoinLink);
    fixture.detectChanges();
    return fixture;
  }

  const link = (p: Participant) => `link-for-${p.displayName}`;

  it('offers no controls to players', () => {
    const fixture = create(null);
    expect(fixture.nativeElement.querySelectorAll('button')).toHaveLength(0);
  });

  it('lets the GM copy a rejoin link for each player, but not for the GM', async () => {
    const written: string[] = [];
    vi.stubGlobal('navigator', { clipboard: { writeText: async (t: string) => written.push(t) } });
    const asked: string[] = [];
    const fixture = create(async (p) => {
      asked.push(p.id);
      return link(p);
    });
    const root = fixture.nativeElement as HTMLElement;
    const linkButtons = [...root.querySelectorAll('button')].filter((b) =>
      b.getAttribute('aria-label')?.startsWith('link for'),
    ) as HTMLButtonElement[];

    expect(linkButtons.map((b) => b.getAttribute('aria-label'))).toEqual([
      'link for Alice',
      'link for Bob',
    ]);
    linkButtons[0].click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(asked).toEqual(['a']);
    expect(written).toEqual(['link-for-Alice']);
    expect(linkButtons[0].textContent?.trim()).toBe('Copied');
    vi.unstubAllGlobals();
  });

  it('shows a green dot for a connected player and a trashcan for a disconnected one', () => {
    const removed: string[] = [];
    const fixture = create(async (p) => link(p));
    fixture.componentInstance.remove.subscribe((p) => removed.push(p.id));
    const root = fixture.nativeElement as HTMLElement;

    // Alice is connected: a dot, no trashcan. Bob is disconnected: a trashcan, no dot.
    expect(root.querySelectorAll('.dot')).toHaveLength(1);
    const trash = [...root.querySelectorAll('button')].find(
      (b) => b.getAttribute('aria-label') === 'remove Bob',
    ) as HTMLButtonElement;
    expect(trash).toBeTruthy();
    expect(root.querySelector('[aria-label="remove Alice"]')).toBeNull();

    trash.click();
    expect(removed).toEqual(['b']);
  });
});
