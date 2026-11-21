import { describe, expect, it } from 'vitest';
import { inviteLink } from './invite-link';

describe('inviteLink', () => {
  it('opens the join form of this server with the code filled in', () => {
    expect(inviteLink('AB12CD')).toBe(`${location.origin}/#/join/AB12CD`);
  });
});
