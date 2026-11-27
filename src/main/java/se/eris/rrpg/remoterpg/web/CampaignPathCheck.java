package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.HandlerMapping;
import se.eris.rrpg.remoterpg.store.CampaignOrder;

import java.util.Map;
import java.util.UUID;

/**
 * Refuses, with 404, a request whose campaign ({@code {sessionId}} in its path) is not written as {@link CampaignOrder}
 * reads it from the path: Spring reads more spellings of an id as the same one (digits left out, spaces around it,
 * {@code ;} after it, letters escaped as {@code %61}, which {@link RequestBodyLimit} refuses before this), and with one
 * of those a change would skip the campaign's turn, which {@link CampaignOrderFilter} and
 * {@link UploadTurnInterceptor} take for the campaign they find in the path as it was sent.
 */
@Component
public class CampaignPathCheck implements HandlerInterceptor {

    /** The path variable that names the campaign, in every route that has one. */
    static final String CAMPAIGN = "sessionId";

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        if (!written(request)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Session not found");
        }
        return true;
    }

    /** Whether the request's campaign, if it names one, is the one found in its path as it was sent. */
    static boolean written(HttpServletRequest request) {
        if (!(request.getAttribute(HandlerMapping.URI_TEMPLATE_VARIABLES_ATTRIBUTE) instanceof Map<?, ?> variables)
                || !(variables.get(CAMPAIGN) instanceof String named)) {
            return true;
        }
        UUID campaign = CampaignOrder.campaignOf(request.getRequestURI());
        return campaign != null && campaign.toString().equalsIgnoreCase(named);
    }
}
