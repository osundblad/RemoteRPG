package se.eris.rrpg.remoterpg.security;

import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.service.Users;

import java.util.UUID;

/**
 * What a request's campaign login was let in with, which {@link CampaignLoginFilter} keeps as the details of the
 * request's authentication: for what checks the login later without the browser's session, its WebSocket connection
 * from the handshake on (see {@link Principals#detailsOf}).
 *
 * @param keptWith       what the login was kept with ({@link SessionLogin.Kept#keptWith})
 * @param httpSessionId  the id the browser's HTTP session had; null for none
 * @param keptAt         when the login was kept ({@link SessionLogin.Kept#at})
 * @param signedInUserId the user signed in on the browser; null for none
 * @param visitor        for the login of a superadmin's switch to a campaign, the account the superadmin was signed in
 *                       with; null for any other login
 */
public record LoginDetails(UserAccess.KeptWith keptWith, @Nullable String httpSessionId, long keptAt,
                           @Nullable UUID signedInUserId, Users.@Nullable Account visitor) {
}
