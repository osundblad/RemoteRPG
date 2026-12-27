package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import se.eris.rrpg.remoterpg.security.Principals;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.HeavyWork;

import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * When a request about a campaign takes the campaign's turn (see {@code store.CampaignOrder}), by its method and body:
 * the one place that says, for {@link CampaignOrderFilter} and {@link UploadTurnInterceptor}, of the requests whose
 * path names the campaign. A change from a campaign's row on the home page names the caller's place instead, so its
 * handler takes the turn itself, once it has found which campaign that is ({@link OwnCampaignController}'s
 * {@code inTurn}).
 */
enum TurnTaking {

    /**
     * Reading (GET, HEAD, OPTIONS) takes no turn. Nor do the rolls that change nothing of the campaign, only answer who
     * asked: they may take seconds, and wait for a place first ({@link HeavyWork}). What a journey may meet is one: its
     * line in the Dice log takes the turn once it is rolled ({@link JourneyController}).
     */
    NONE,
    /**
     * A change takes it once its body is read whole, before it is handled ({@link CampaignOrderFilter}): a client that
     * is slow to send the body holds up only its own request.
     */
    ONCE_THE_BODY_IS_READ,
    /**
     * A file upload takes it once the upload has arrived, which Spring reads before it chooses the handler
     * ({@link UploadTurnInterceptor}): a large file on a slow line holds up only its own request.
     */
    ONCE_UPLOADED;

    private static final Pattern ROLLS = Pattern.compile(
            "/api/sessions/[^/]+/((creatures|tables/[^/]+/forms/[^/]+)/roll|maps/[^/]+/journeys/encounters)");
    private static final Set<String> READING = Set.of("GET", "HEAD", "OPTIONS");

    static TurnTaking of(HttpServletRequest request) {
        if (READING.contains(request.getMethod())
                || request.getMethod().equals("POST") && ROLLS.matcher(request.getRequestURI()).matches()) {
            return NONE;
        }
        return Multipart.is(request) ? ONCE_UPLOADED : ONCE_THE_BODY_IS_READ;
    }

    /**
     * Whether the request may change the campaign at all, and so waits for its turn: its campaign login is one of the
     * campaign's, or the browser is signed in by an approved user (an admin, or a campaign's owner, acts on campaigns
     * they are not logged in to), as the sign-in is now (see {@link UserAccess#currentSignIn}). Anybody else is refused
     * by the handler, which they reach without waiting for the turn: a login of one campaign, or a sign-in still waiting
     * for approval or blocked, which anybody can have, cannot hold up another campaign's changes, nor the commands
     * waiting for that campaign's turn.
     */
    static boolean mayChange(HttpServletRequest request, UUID campaign, UserAccess users) {
        return Principals.find(request.getUserPrincipal()).map(login -> login.sessionId().equals(campaign))
                .orElse(false)
                || users.currentSignIn(request).filter(signedIn -> signedIn.role().canHost()).isPresent();
    }
}
