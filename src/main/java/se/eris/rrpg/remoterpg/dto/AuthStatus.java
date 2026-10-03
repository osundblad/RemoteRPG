package se.eris.rrpg.remoterpg.dto;

/**
 * Tells the SPA whether hosting a game needs a Google sign-in, whether the current visitor may host, and (when
 * signed in) which Google email they are.
 */
public record AuthStatus(boolean loginRequired, boolean canHost, String email) {
}
