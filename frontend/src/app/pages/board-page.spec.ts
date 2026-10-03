import { describe, expect, it } from 'vitest';
import { Token } from '../core/models';
import { expandRange, tokenKey } from './board-page';

const base: Token = {
  id: 't',
  type: 'NPC',
  label: 'Orc',
  description: null,
  x: 0,
  y: 0,
  color: '#000000',
  ownerParticipantId: null,
  imageId: null,
  visionRadius: 6,
};

describe('expandRange', () => {
  it('expands an ascending [n-m] range into one name per number', () => {
    expect(expandRange('Orc [2-5]')).toEqual(['Orc 2', 'Orc 3', 'Orc 4', 'Orc 5']);
  });

  it('keeps text around the range and trims the result', () => {
    expect(expandRange('Guard [1-2] (north)')).toEqual(['Guard 1 (north)', 'Guard 2 (north)']);
  });

  it('leaves a plain name alone', () => {
    expect(expandRange('Goblin')).toEqual(['Goblin']);
  });

  it('ignores a descending or absurdly large range', () => {
    expect(expandRange('Orc [5-2]')).toEqual(['Orc [5-2]']);
    expect(expandRange('Orc [1-9999]')).toEqual(['Orc [1-9999]']);
  });
});

describe('tokenKey', () => {
  it('keys NPCs by name, case-insensitively', () => {
    expect(tokenKey({ ...base, type: 'NPC', label: 'Rat' })).toBe('NPC:name:rat');
  });

  it('keys an owned PC by its owner, so a renamed copy still counts as present', () => {
    expect(tokenKey({ ...base, type: 'PC', label: 'Aria', ownerParticipantId: 'p1' })).toBe(
      'PC:owner:p1',
    );
  });

  it('keys an unowned PC by name', () => {
    expect(tokenKey({ ...base, type: 'PC', label: 'Ghost', ownerParticipantId: null })).toBe(
      'PC:name:ghost',
    );
  });
});
