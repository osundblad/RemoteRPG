package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import se.eris.rrpg.remoterpg.ws.CampaignOrder;

import java.io.IOException;
import java.util.Set;
import java.util.UUID;

/**
 * Handles each change to a campaign made over HTTP (a sheet, the campaign's stats, its members...) in the campaign's
 * turn (see {@link CampaignOrder}), as the commands sent over the WebSocket are: the turn is taken before the request is
 * handled and ended after, once its events have been sent. Reading takes no turn, and nor does a file upload: it is
 * read while it is handled, and a large picture on a slow line would hold up the whole table.
 */
@Component
public class CampaignOrderFilter extends OncePerRequestFilter {

    private static final Set<String> READING = Set.of("GET", "HEAD", "OPTIONS");

    private final CampaignOrder order;

    public CampaignOrderFilter(CampaignOrder order) {
        this.order = order;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String type = request.getContentType();
        boolean upload = type != null && type.toLowerCase().startsWith("multipart/");
        UUID campaign = READING.contains(request.getMethod()) || upload ? null
                : CampaignOrder.campaignOf(request.getRequestURI());
        if (campaign == null) {
            chain.doFilter(request, response);
            return;
        }
        order.lock(campaign);
        try {
            chain.doFilter(request, response);
        } finally {
            order.unlock(campaign);
        }
    }
}
