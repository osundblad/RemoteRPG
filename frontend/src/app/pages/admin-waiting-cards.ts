import { AdminUser } from '../core/models';

/** Somebody who waited for approval when they were first listed, as their card on the phone's Users page shows them. */
export interface WaitingCard {
  /** The user, as they are now; as they were last, once gone. */
  readonly user: AdminUser;
  /** Whether their account is deleted. */
  readonly gone: boolean;
}

/** Whether the user still waits for an admin. A superadmin never does, whatever is stored of them. */
export function isWaiting(user: AdminUser): boolean {
  return user.status === 'PENDING' && !user.superadmin;
}

/**
 * The cards for the users, after those shown before: a card keeps its place whatever became of its user, and somebody
 * new comes last, so that no card moves under a finger about to press Approve. Those new at once stand newest first.
 */
export function waitingCards(
  users: readonly AdminUser[],
  before: readonly WaitingCard[],
): WaitingCard[] {
  const now = new Map(users.map((user) => [user.id, user]));
  const shown = new Set(before.map((card) => card.user.id));
  const kept = before.map((card) => {
    const user = now.get(card.user.id);
    return user ? { user, gone: false } : { ...card, gone: true };
  });
  const added = users
    .filter((user) => isWaiting(user) && !shown.has(user.id))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .map((user) => ({ user, gone: false }));
  return [...kept, ...added];
}
