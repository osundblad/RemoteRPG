package se.eris.rrpg.remoterpg.dto;

/**
 * Tells the SPA whether hosting a game needs a Google sign-in, whether the current visitor may host, and (when
 * signed in) which Google email they are and what they may do on the server: {@code role} is PENDING, USER, ADMIN or
 * SUPERADMIN (see AccessControl.md), null when not signed in.
 */
public record AuthStatus(boolean loginRequired, boolean canHost, String email, String role) {
}
