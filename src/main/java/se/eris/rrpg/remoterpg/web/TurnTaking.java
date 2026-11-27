package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;

import java.util.Set;

/**
 * When a request about a campaign takes the campaign's turn (see {@code store.CampaignOrder}), by its method and body:
 * the one place that says, for {@link CampaignOrderFilter} and {@link UploadTurnInterceptor}.
 */
enum TurnTaking {

    /** Reading (GET, HEAD, OPTIONS) takes no turn. */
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

    private static final Set<String> READING = Set.of("GET", "HEAD", "OPTIONS");

    static TurnTaking of(HttpServletRequest request) {
        if (READING.contains(request.getMethod())) {
            return NONE;
        }
        return Multipart.is(request) ? ONCE_UPLOADED : ONCE_THE_BODY_IS_READ;
    }
}
