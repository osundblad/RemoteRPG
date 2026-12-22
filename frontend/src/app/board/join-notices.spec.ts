import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { Participant, Token } from '../core/models';
import { JoinNotices, PcGiven } from './join-notices';

const pia = { id: 'p-pia', displayName: 'Pia', role: 'PLAYER' } as Participant;
const ola = { id: 'p-ola', displayName: 'Ola', role: 'PLAYER' } as Participant;
const ada = { id: 't-ada', label: 'Ada', type: 'PC', ownerParticipantId: null } as Token;

function setup(players: Participant[], freePcs: Token[]) {
  const fixture = TestBed.createComponent(JoinNotices);
  fixture.componentRef.setInput('players', players);
  fixture.componentRef.setInput('freePcs', freePcs);
  fixture.detectChanges();
  const given: PcGiven[] = [];
  const newFor: string[] = [];
  const dismissed: string[] = [];
  fixture.componentInstance.pcGiven.subscribe((g) => given.push(g));
  fixture.componentInstance.newPcFor.subscribe((id) => newFor.push(id));
  fixture.componentInstance.dismissed.subscribe((id) => dismissed.push(id));
  const root = fixture.nativeElement as HTMLElement;
  const choose = (player: string, value: string) => {
    const select = root.querySelector<HTMLSelectElement>(
      `select[aria-label="Give ${player} a PC"]`,
    )!;
    select.value = value;
    select.dispatchEvent(new Event('change'));
  };
  return { root, given, newFor, dismissed, choose };
}

describe('JoinNotices', () => {
  it('says who joined, one notice each, offering the free PCs and a new one', () => {
    const { root } = setup([pia, ola], [ada]);
    const notices = [...root.querySelectorAll('[role=status]')];
    expect(notices.map((n) => n.querySelector('span')?.textContent?.trim())).toEqual([
      'Pia joined.',
      'Ola joined.',
    ]);
    const options = [...notices[0].querySelectorAll('option')].map((o) => o.textContent?.trim());
    expect(options).toEqual(['Give a PC...', 'Ada', 'New PC for Pia']);
  });

  it('says when the player who joined is an admin of the server, with the shield by their name', () => {
    const { root } = setup([{ ...pia, admin: true }, ola], []);
    const notices = [...root.querySelectorAll('[role=status]')];

    expect(
      notices.map((n) => n.querySelector('span')?.textContent?.replace(/\s+/g, ' ').trim()),
    ).toEqual(['Pia joined. They are an admin of this server.', 'Ola joined.']);
    expect(notices.map((n) => !!n.querySelector('app-admin-mark'))).toEqual([true, false]);
  });

  it('gives a free PC, asks for a new one, or puts the notice away', () => {
    const { root, given, newFor, dismissed, choose } = setup([pia, ola], [ada]);
    choose('Pia', 't-ada');
    choose('Ola', 'new');
    root.querySelector<HTMLButtonElement>('[aria-label="Put away the notice about Pia"]')!.click();

    expect(given).toEqual([{ participantId: 'p-pia', tokenId: 't-ada' }]);
    expect(newFor).toEqual(['p-ola']);
    expect(dismissed).toEqual(['p-pia']);
  });

  it('puts a notice away with a close icon that has a tooltip', () => {
    const { root } = setup([pia], []);
    const close = root.querySelector<HTMLButtonElement>(
      '[aria-label="Put away the notice about Pia"]',
    )!;
    expect(close.title).toBe('Put this notice away');
    expect(close.querySelector('app-icon')).not.toBeNull();
    expect(close.textContent?.trim()).toBe('');
  });
});
