import { describe, expect, it } from 'vitest';
import { BUILT_IN_LIMITS } from '../../core/limits';
import { LIMIT_GROUPS, LIMIT_TEXTS, limitFound, unitOf } from './limit-texts';

describe('the limits on their page', () => {
  it('are all there, each in one group with a name of its own', () => {
    const keys = LIMIT_GROUPS.flatMap((group) => Object.keys(group.limits));
    expect([...keys].sort()).toEqual(Object.keys(BUILT_IN_LIMITS).sort());
    const names = Object.values(LIMIT_TEXTS).map((text) => text.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it.each([
    ['tokensPerMap', 'tokensPerMap'],
    ['tokensPerMap', 'TOKEN map'],
    ['displayNameLength', 'player name'],
    ['tokenNameLength', 'pc name'],
    ['projectBytes', 'project size'],
    ['campaignTableBytes', 'derived values'],
    ['uploadBytes', 'size'],
    ['uploadBytes', ''],
  ] as const)('finds %s by "%s"', (key, query) => {
    expect(limitFound(key, query)).toBe(true);
  });

  it('does not find what has only one of the words', () => {
    expect(limitFound('tokensPerMap', 'token library')).toBe(false);
  });

  it('are told in characters, megabytes or just a number', () => {
    expect(unitOf('mapNameLength')).toBe('characters');
    expect(unitOf('uploadBytes')).toBe('MB');
    expect(unitOf('projectBytes')).toBe('MB');
    expect(unitOf('tokensPerMap')).toBe('');
  });
});
