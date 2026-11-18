package se.eris.rrpg.remoterpg.dto;

import java.util.List;

/**
 * Tells the SPA whether hosting a game needs signing in, whether the current visitor may host, and (when signed in)
 * who they are and what they may do on the server: {@code role} is PENDING, USER, ADMIN or SUPERADMIN (see
 * AccessControl.md), null when not signed in. {@code email} is the user's email, or their name when they have none
 * (signed in only with Telegram). {@code providers} are the ways to sign in this server offers (GOOGLE, DISCORD,
 * TELEGRAM); {@code telegramBotId} opens Telegram's login page. {@code displayName} is the name the signed-in user is
 * shown by, used instead of asking for one when they create or join a campaign.
 */
public record AuthStatus(boolean loginRequired, boolean canHost, String email, String role, List<String> providers,
                         String telegramBotId, String displayName) {
}
