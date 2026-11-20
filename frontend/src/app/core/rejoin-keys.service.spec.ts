import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { RejoinKeysService } from './rejoin-keys.service';

describe('RejoinKeysService', () => {
  beforeEach(() => localStorage.clear());

  it('remembers who this browser was in a game, whatever the case of the join code', () => {
    const service = TestBed.inject(RejoinKeysService);
    expect(service.get('ABCD2345')).toBeNull();

    service.remember('abcd2345', { rejoinKey: 'k1', displayName: 'Alice', role: 'PLAYER' });

    expect(service.get(' ABCD2345 ')).toEqual({
      rejoinKey: 'k1',
      displayName: 'Alice',
      role: 'PLAYER',
    });
    expect(service.get('OTHERGAME')).toBeNull();
  });

  it('keeps several games apart and survives a new service instance', () => {
    const service = TestBed.inject(RejoinKeysService);
    service.remember('AAAA', { rejoinKey: 'a', displayName: 'Alice', role: 'PLAYER' });
    service.remember('BBBB', { rejoinKey: 'b', displayName: 'Gwen', role: 'GM' });

    // Same storage, as after a page reload.
    expect(new RejoinKeysService().get('AAAA')?.rejoinKey).toBe('a');
    expect(new RejoinKeysService().get('BBBB')?.role).toBe('GM');
  });

  it('copes with damaged storage', () => {
    localStorage.setItem('rrpg.rejoin', 'not json');
    expect(TestBed.inject(RejoinKeysService).get('AAAA')).toBeNull();
  });

  it('leaves out an entry that is not whole, and keeps the others when remembering', () => {
    localStorage.setItem(
      'rrpg.rejoin',
      JSON.stringify({
        AAAA: 'k1',
        BBBB: { rejoinKey: 'b', displayName: 'Gwen', role: 'KING' },
        CCCC: { rejoinKey: 'c', displayName: 'Carl', role: 'PLAYER' },
      }),
    );
    const service = TestBed.inject(RejoinKeysService);
    expect(service.get('AAAA')).toBeNull();
    expect(service.get('BBBB')).toBeNull();

    service.remember('DDDD', { rejoinKey: 'd', displayName: 'Dora', role: 'GM' });
    expect(service.get('CCCC')?.rejoinKey).toBe('c');
    expect(service.get('DDDD')?.rejoinKey).toBe('d');
  });

  it('forgets who this browser was in a campaign it left, and nothing else', () => {
    const service = TestBed.inject(RejoinKeysService);
    service.remember('AAAA', {
      rejoinKey: 'a',
      displayName: 'Alice',
      role: 'PLAYER',
      sessionId: 's1',
    });
    service.remember('BBBB', { rejoinKey: 'b', displayName: 'Gwen', role: 'GM', sessionId: 's2' });
    service.remember('CCCC', { rejoinKey: 'c', displayName: 'Old', role: 'PLAYER' }); // kept by an older version

    service.forgetSession('s1');

    expect(service.get('AAAA')).toBeNull();
    expect(service.get('BBBB')?.rejoinKey).toBe('b');
    expect(service.get('CCCC')?.rejoinKey).toBe('c');
  });
});
