/** The link that brings a player to the join form with the campaign's join code filled in. */
export function inviteLink(joinCode: string): string {
  return `${location.origin}/#/join/${joinCode}`;
}

/**
 * Copies the invite link for {@code joinCode}; true once it is on the clipboard. Where the browser does not let the
 * page copy, it shows the link for the user to copy instead, and gives false.
 */
export async function copyInviteLink(joinCode: string): Promise<boolean> {
  const link = inviteLink(joinCode);
  try {
    await navigator.clipboard.writeText(link);
    return true;
  } catch {
    prompt('Copy this invite link:', link);
    return false;
  }
}
