package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.SignInProvider;

/**
 * Why a browser is signed out: the way it was signed in with was removed from the account, by an admin or by the user.
 */
public record RemovedSignIn(SignInProvider provider, boolean byAdmin) {
}
