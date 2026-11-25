import { describe, expect, it } from 'vitest';
import { Token } from './models';
import { mayRemoveToken } from './token-rules';

describe('mayRemoveToken', () => {
  const owned = { ownerParticipantId: 'alice' } as Token;
  const nobodys = { ownerParticipantId: null } as Token;

  it.each([
    ['the GM', 'GM', 'gm', false, true, true],
    ['the owner, while players may add tokens', 'PLAYER', 'alice', true, true, false],
    ['the owner, while they may not', 'PLAYER', 'alice', false, false, false],
    ['another player', 'PLAYER', 'bob', true, false, false],
  ] as const)('%s', (_, role, participantId, playersAddTokens, own, others) => {
    const viewer = { role, participantId };
    expect(mayRemoveToken(owned, viewer, playersAddTokens)).toBe(own);
    expect(mayRemoveToken(nobodys, viewer, playersAddTokens)).toBe(others);
  });

  it('nobody before it is known who views', () => {
    expect(mayRemoveToken(nobodys, null, true)).toBe(false);
  });
});
