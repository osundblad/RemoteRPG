package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.store.CampaignOrder;

import java.util.UUID;

/**
 * Handles a file upload that changes a campaign (a picture, a map or objects imported) in the campaign's turn (see
 * {@link CampaignOrder}), as {@link CampaignOrderFilter} does every other change: the events it sends then come in
 * the order the changes were made. The turn is taken only once the upload has arrived, as Spring reads the whole of it
 * before the handler is chosen, so a large file on a slow line holds up only its own request; it ends once the handler
 * is done and its events have been sent. Only an upload that may change the campaign waits for its turn (see
 * {@link TurnTaking#mayChange}).
 */
@Component
public class UploadTurnInterceptor implements HandlerInterceptor {

    /** The request attribute that holds the campaign whose turn this request took. */
    private static final String TAKEN = UploadTurnInterceptor.class.getName() + ".campaign";

    private final CampaignOrder order;
    private final UserAccess users;

    public UploadTurnInterceptor(CampaignOrder order, UserAccess users) {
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
            order.lock(campaign);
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
