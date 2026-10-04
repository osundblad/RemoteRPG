import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { Participant } from '../../core/models';
import { PeoplePanel } from './people-panel';

const people: Participant[] = [
  { id: 'g', displayName: 'Gwen', role: 'GM', presence: 'CONNECTED' },
  { id: 'a', displayName: 'Alice', role: 'PLAYER', presence: 'CONNECTED' },
  { id: 'b', displayName: 'Bob', role: 'PLAYER', presence: 'AWAY' },
  { id: 'c', displayName: 'Cara', role: 'PLAYER', presence: 'DISCONNECTED' },
];

describe('PeoplePanel', () => {
  function create(opts: {
    selfId: string | null;
    isGm: boolean;
    rejoinLink?: ((p: Participant) => Promise<string>) | null;
  }) {
    const fixture = TestBed.createComponent(PeoplePanel);
    fixture.componentRef.setInput('participants', people);
    fixture.componentRef.setInput('selfId', opts.selfId);
    fixture.componentRef.setInput('isGm', opts.isGm);
    fixture.componentRef.setInput('rejoinLink', opts.rejoinLink ?? null);
    fixture.detectChanges();
    return fixture;
  }

  const link = (p: Participant) => `link-for-${p.displayName}`;

  function linkButtons(root: HTMLElement): HTMLButtonElement[] {
    return [...root.querySelectorAll('button')].filter((b) =>
      b.getAttribute('aria-label')?.startsWith('link for'),
    ) as HTMLButtonElement[];
  }

  it('shows a connection dot for everyone except self, coloured by presence', () => {
    const fixture = create({ selfId: 'a', isGm: false, rejoinLink: async (p) => link(p) });
    const root = fixture.nativeElement as HTMLElement;

    // Self (Alice) has no dot; the other three do.
    expect(root.querySelectorAll('.dot')).toHaveLength(3);
    // Gwen connected (plain), Bob away (yellow), Cara disconnected (grey).
    expect(root.querySelectorAll('.dot.away')).toHaveLength(1);
    expect(root.querySelectorAll('.dot.offline')).toHaveLength(1);
    expect(root.querySelector('[aria-label="Bob is away"]')).toBeTruthy();
    expect(root.querySelector('[aria-label="Cara is disconnected"]')).toBeTruthy();
    expect(root.querySelector('[aria-label="Gwen is connected"]')).toBeTruthy();
  });

  it('offers a self rejoin link to a player, and no controls for others', async () => {
    const written: string[] = [];
    vi.stubGlobal('navigator', { clipboard: { writeText: async (t: string) => written.push(t) } });
    const asked: string[] = [];
    const fixture = create({
      selfId: 'a',
      isGm: false,
      rejoinLink: async (p) => {
        asked.push(p.id);
        return link(p);
      },
    });
    const root = fixture.nativeElement as HTMLElement;

    // Only the self (Alice) row has a link button; no remove buttons for a player.
    const buttons = linkButtons(root);
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(['link for Alice']);
    expect(root.querySelector('[aria-label^="remove"]')).toBeNull();

    buttons[0].click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(asked).toEqual(['a']);
    expect(written).toEqual(['link-for-Alice']);
    expect(buttons[0].textContent?.trim()).toBe('Copied');
    vi.unstubAllGlobals();
  });

  it('lets the GM copy a link for themselves and every player, and remove disconnected players', () => {
    const removed: string[] = [];
    const fixture = create({ selfId: 'g', isGm: true, rejoinLink: async (p) => link(p) });
    fixture.componentInstance.remove.subscribe((p) => removed.push(p.id));
    const root = fixture.nativeElement as HTMLElement;

    // A link button for the GM (self) and for each player.
    expect(linkButtons(root).map((b) => b.getAttribute('aria-label'))).toEqual([
      'link for Gwen',
      'link for Alice',
      'link for Bob',
      'link for Cara',
    ]);
    // Dots for the three others (not the GM's own row).
    expect(root.querySelectorAll('.dot')).toHaveLength(3);
    // Only the disconnected player (Cara) can be removed.
    expect(root.querySelector('[aria-label="remove Alice"]')).toBeNull();
    expect(root.querySelector('[aria-label="remove Bob"]')).toBeNull();
    const trash = root.querySelector('[aria-label="remove Cara"]') as HTMLButtonElement;
    expect(trash).toBeTruthy();

    trash.click();
    expect(removed).toEqual(['c']);
  });
});
