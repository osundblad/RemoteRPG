package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.HandlerInterceptor;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.security.GeneratorOwner;
import se.eris.rrpg.remoterpg.security.GeneratorUser;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.Principals;
import se.eris.rrpg.remoterpg.service.ImportPlaces;
import se.eris.rrpg.remoterpg.store.CampaignOrder;

import java.util.UUID;

/**
 * Has a file import ({@link FileImport}) wait for one of the {@link ImportPlaces} once its file has arrived, and gives
 * it back when the import is done. It comes before {@link UploadTurnInterceptor}, so that an import that waits here
 * does not have the campaign's turn, which its players would wait for too, and before {@link BodyArrivedCheck}, which
 * then checks that the request still counts as it was let in.
 * <p>
 * Only who may import takes a place; anybody else is refused by the handler, without waiting.
 */
@Component
public class ImportPlaceInterceptor implements HandlerInterceptor {

    /** The request attribute that holds the place this request took. */
    private static final String TAKEN = ImportPlaceInterceptor.class.getName() + ".place";

    private final ImportPlaces places;
    private final GeneratorOwner owners;

    public ImportPlaceInterceptor(ImportPlaces places, GeneratorOwner owners) {
        this.places = places;
        this.owners = owners;
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        if (handler instanceof HandlerMethod method && method.hasMethodAnnotation(FileImport.class)) {
            String who = whoImports(request);
            if (who != null) {
                request.setAttribute(TAKEN, places.take(who));
            }
        }
        return true;
    }

    @Override
    public void afterCompletion(HttpServletRequest request, HttpServletResponse response, Object handler,
                                @Nullable Exception e) {
        if (request.getAttribute(TAKEN) instanceof ImportPlaces.Held held) {
            request.removeAttribute(TAKEN);
            held.close();
        }
    }

    /**
     * Who the import counts for: an approved user for themselves, and the campaign's game master without an account as
     * {@link ImportPlaces#keyOf} says; null for anybody else, who may import nothing.
     */
    private @Nullable String whoImports(HttpServletRequest request) {
        String owner = owners.of(request);
        UUID campaign = CampaignOrder.campaignOf(request.getRequestURI());
        ParticipantPrincipal login = Principals.find(request.getUserPrincipal()).orElse(null);
        if (login != null && login.role() == Role.GM && login.sessionId().equals(campaign)) {
            return places.keyOf(new GeneratorUser(login, owner));
        }
        return GeneratorOwner.LOCAL.equals(owner) ? browserOf(request) : owner;
    }

    /** The browser, where nobody signs in: its session, or without one its address. */
    private static String browserOf(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        return session == null ? "address:" + request.getRemoteAddr() : "browser:" + session.getId();
    }
}
