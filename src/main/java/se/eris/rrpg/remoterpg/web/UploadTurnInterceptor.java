package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.HandlerInterceptor;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.store.CampaignOrder;

import java.time.Duration;
import java.util.UUID;

/**
 * Handles a file upload that changes a campaign (a picture, a map or objects imported) in the campaign's turn (see
 * {@link CampaignOrder}), as {@link CampaignOrderFilter} does every other change: the events it sends then come in
 * the order the changes were made. The turn is taken only once the upload has arrived, as Spring reads the whole of it
 * before the handler is chosen, so a large file on a slow line holds up only its own request; it ends once the handler
 * is done and its events have been sent. Only an upload that may change the campaign waits for its turn (see
 * {@link TurnTaking#mayChange}).
 * <p>
 * A file import ({@link FileImport}), which has one of the few places for them meanwhile, waits for the turn no longer
 * than for its place, {@code rrpg.imports.wait} (10 s unless set), and is then refused with 429 Too Many Requests.
 */
@Component
public class UploadTurnInterceptor implements HandlerInterceptor {

    /** The request attribute that holds the campaign whose turn this request took. */
    private static final String TAKEN = UploadTurnInterceptor.class.getName() + ".campaign";

    private final CampaignOrder order;
    private final UserAccess users;
    /** How long an import waits for the turn. */
    private final Duration importWait;

    public UploadTurnInterceptor(CampaignOrder order, UserAccess users,
                                 @Value("${rrpg.imports.wait:10s}") Duration importWait) {
        this.importWait = importWait;
        this.order = order;
        this.users = users;
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        if (TurnTaking.of(request) != TurnTaking.ONCE_UPLOADED) {
            return true;
        }
        UUID campaign = CampaignOrder.campaignOf(request.getRequestURI());
        if (campaign != null && TurnTaking.mayChange(request, campaign, users)) {
            if (!ImportPlaceInterceptor.isImport(handler)) {
                order.lock(campaign);
            } else if (!order.tryLock(campaign, importWait)) {
                throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                        "The campaign is busy; try again in a moment");
            }
            request.setAttribute(TAKEN, campaign);
        }
        return true;
    }

    @Override
    public void afterCompletion(HttpServletRequest request, HttpServletResponse response, Object handler,
                                Exception failure) {
        if (request.getAttribute(TAKEN) instanceof UUID campaign) {
            request.removeAttribute(TAKEN);
            order.unlock(campaign);
        }
    }
}
