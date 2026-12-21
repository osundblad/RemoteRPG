import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { GettingStartedMemory, recordOf } from './getting-started-memory';

describe('GettingStartedMemory', () => {
  afterEach(() => localStorage.clear());

  it('keeps what the card remembers per campaign in this browser, and nothing before a campaign is opened', () => {
    const memory = TestBed.inject(GettingStartedMemory);
    memory.update({ ready: true });
    expect(memory.record().ready).toBe(true);
    expect(localStorage.length).toBe(0); // no campaign yet: kept for the page's life only

    memory.open('s1');
    expect(memory.record().ready).toBe(false);
    memory.update({ skipped: ['map'], triedPlayerView: true });
    memory.open('s2');
    expect(memory.record().skipped).toEqual([]);
    memory.open('s1');
    expect(memory.record()).toMatchObject({ skipped: ['map'], triedPlayerView: true });
  });

  it('says whether every step was done when the board was opened, which the rest of the visit does not change', () => {
    const memory = TestBed.inject(GettingStartedMemory);
    memory.open('s1');
    expect(memory.allSetWhenOpened()).toBe(false);
    memory.update({ allSet: true });
    expect(memory.allSetWhenOpened()).toBe(false); // the card says All set and stays for this visit
    memory.open('s1');
    expect(memory.allSetWhenOpened()).toBe(true);
  });

  it('forgets what it cannot read, field by field', () => {
    localStorage.setItem('rrpg.gettingStarted.s1', 'not json');
    const memory = TestBed.inject(GettingStartedMemory);
    memory.open('s1');
    expect(memory.record().ready).toBe(false);

    expect(
      recordOf({
        skipped: ['map', 'pcs', 3],
        skippedPlayers: ['p-a', null],
        ready: 'yes',
        exploreOpen: true,
        allSet: 1,
      }),
    ).toEqual({
      skipped: ['map'],
      skippedPlayers: ['p-a'],
      ready: false,
      exploreOpen: true,
      triedPlayerView: false,
      allSet: false,
    });
  });
});
