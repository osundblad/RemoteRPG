import { HttpErrorResponse } from '@angular/common/http';
import { describe, expect, it } from 'vitest';
import { MapState, Token } from '../core/models';
import { expandRange, importableTokens, uploadFailure } from './board-page';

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
  revealed: true,
  characterId: 't',
  rotation: 0,
  acted: false,
  states: [],
  wounds: [],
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

describe('importableTokens', () => {
  const token = (id: string, label: string, characterId: string): Token => ({
    ...base,
    id,
    label,
    characterId,
  });
  const map = (id: string, tokens: Token[]) => ({ id, name: `Map ${id}`, tokens }) as MapState;

  it('offers the characters of other maps that are not on the active one', () => {
    const maps = [
      map('a', [token('a1', 'Aria the Bold', 'aria')]),
      map('b', [token('b1', 'Aria', 'aria'), token('b2', 'Hireling', 'hireling')]),
    ];
    expect(importableTokens(maps, 'a')).toEqual([
      { id: 'b2', label: 'Hireling', type: 'NPC', mapName: 'Map b' },
    ]);
  });

  it('offers a character found on several maps once', () => {
    const maps = [
      map('a', []),
      map('b', [token('b1', 'Rat', 'rat')]),
      map('c', [token('c1', 'Rat', 'rat'), token('c2', 'Rat', 'other rat')]),
    ];
    expect(importableTokens(maps, 'a').map((t) => t.id)).toEqual(['b1', 'c2']);
  });
});

describe('uploadFailure', () => {
  it("gives the server's reason when it sent one", () => {
    const rejected = new HttpErrorResponse({
      status: 400,
      error: { message: 'Only PNG, JPEG, GIF and WebP images are supported' },
    });
    expect(uploadFailure('object image', rejected)).toBe(
      'Could not upload the object image: Only PNG, JPEG, GIF and WebP images are supported',
    );
  });

  it('explains a file that is too large, a server that is down and other failures', () => {
    expect(uploadFailure('token image', new HttpErrorResponse({ status: 413 }))).toBe(
      'Could not upload the token image: the file is larger than 100 MB',
    );
    expect(uploadFailure('token image', new HttpErrorResponse({ status: 0 }))).toBe(
      'Could not upload the token image: the server cannot be reached',
    );
    expect(uploadFailure('token image', new HttpErrorResponse({ status: 500 }))).toBe(
      'Could not upload the token image: the server answered 500',
    );
    expect(uploadFailure('object image', new Error('Not in a session'))).toBe(
      'Could not upload the object image: Not in a session',
    );
    expect(uploadFailure('object image', 'odd')).toBe('Could not upload the object image.');
  });
});
