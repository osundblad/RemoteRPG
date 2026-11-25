import { SessionInfo, Token } from './models';

/** The GM removes any token; a player only one they own, and only while players may add tokens. */
export function mayRemoveToken(
  token: Token,
  viewer: Pick<SessionInfo, 'role' | 'participantId'> | null,
  playersAddTokens: boolean,
): boolean {
  return (
    viewer?.role === 'GM' ||
    (!!viewer && playersAddTokens && token.ownerParticipantId === viewer.participantId)
  );
}
