package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

import java.util.List;
import java.util.UUID;

/**
 * Tells the SPA whether hosting a game needs signing in, whether the current visitor may host, and (when signed in)
 * who they are and what they may do on the server: {@code role} is PENDING, USER, ADMIN or SUPERADMIN (see
 * AccessControl.md), null when not signed in. {@code email} is the user's email, or their name when they have none
 * (signed in only with Telegram). {@code providers} are the ways to sign in this server offers (GOOGLE, DISCORD,
 * TELEGRAM); {@code telegramBotId} opens Telegram's login page. {@code displayName} is the name the signed-in user is
 * shown by, used instead of asking for one when they create or join a campaign. {@code userId} is the signed-in user's
 * id, by which the admin page knows their own row (an email or a name may be another's, or change).
 * {@code signInMethods} are the ways the signed-in user signs in already, of the same names as {@code providers}: the
 * home page offers them the others to add; none when not signed in. {@code version} is the build the server runs
 * (see AppBuild), which ends the home page's account menu: told only to approved users (USER and up), not to an
 * account waiting for approval nor on a server that needs no sign-in; null otherwise (no secret, see AppBuild).
 * {@code removedSignIn} tells a browser that is signed out why it is, when the way it was signed in with was removed
 * from the account; null otherwise.
 */
public record AuthStatus(boolean loginRequired, boolean canHost, String email, String role, List<String> providers,
                         String telegramBotId, String displayName, UUID userId, List<String> signInMethods,
                         AppVersion version, @Nullable RemovedSignIn removedSignIn) {
}
