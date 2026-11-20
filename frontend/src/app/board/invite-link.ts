/** The link that brings a player to the join form with the campaign's join code filled in. */
export function inviteLink(joinCode: string): string {
  return `${location.origin}/#/join/${joinCode}`;
}
