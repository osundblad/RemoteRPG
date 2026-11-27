package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;

import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import se.eris.rrpg.remoterpg.store.CampaignOrder;

/**
 * Handles a file upload that changes a campaign (a picture, a map or objects imported) in the campaign's turn (see
 * {@link CampaignOrder}), as {@link CampaignOrderFilter} does every other change: the events it sends then come in
 * the order the changes were made. The turn is taken only once the upload has arrived, as Spring reads the whole of it
 * before the handler is chosen, so a large file on a slow line holds up only its own request; it ends once the handler
 * is done and its events have been sent.
 */
@Component
public class UploadTurnInterceptor implements HandlerInterceptor {

    private static final Set<String> READING = Set.of("GET", "HEAD", "OPTIONS");
    /** The request attribute that holds the campaign whose turn this request took. */
    private static final String TAKEN = UploadTurnInterceptor.class.getName() + ".campaign";

    private final CampaignOrder order;

    public UploadTurnInterceptor(CampaignOrder order) {
        this.order = order;
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        String type = request.getContentType();
        if (READING.contains(request.getMethod()) || type == null
                || !type.toLowerCase(Locale.ROOT).startsWith("multipart/")) {
            return true;
        }
        UUID campaign = CampaignOrder.campaignOf(request.getRequestURI());
        if (campaign != null) {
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
