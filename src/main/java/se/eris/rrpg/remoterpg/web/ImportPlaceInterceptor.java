package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import org.jspecify.annotations.Nullable;
import org.springframework.core.MethodParameter;
import org.springframework.http.MediaType;
import org.springframework.http.converter.HttpMessageConverter;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.web.bind.annotation.ControllerAdvice;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.mvc.method.annotation.ResponseBodyAdvice;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.security.GeneratorOwner;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.Principals;
import se.eris.rrpg.remoterpg.service.ImportPlaces;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.store.CampaignOrder;

import java.util.UUID;

/**
 * Has a file import ({@link FileImport}) wait for one of the {@link ImportPlaces} once its file has arrived, and gives
 * it back when the import is done, before the answer is sent: a client that reads slowly keeps no place. It comes
 * before {@link UploadTurnInterceptor}, so that an import that waits here does not have the campaign's turn, which its
 * players would wait for too, and before {@link BodyArrivedCheck}, which then checks that the request still counts as
 * it was let in.
 * <p>
 * An approved user counts for themselves, whichever campaign they import into. The game masters who are none (guests,
 * and those waiting for approval) of all the campaigns of one owner count as one, and so do those of all the campaigns
 * without an owner, or somebody could import as many files at once as they have guests; they do not count as the owner,
 * who need not wait for them. Anybody else may import nothing: their handler refuses them, without waiting.
 */
@ControllerAdvice
public class ImportPlaceInterceptor implements HandlerInterceptor, ResponseBodyAdvice<Object> {

    /** The request attribute that holds the place this request took. */
    private static final String TAKEN = ImportPlaceInterceptor.class.getName() + ".place";

    private final ImportPlaces places;
    private final GeneratorOwner owners;
    private final SessionService sessions;

    public ImportPlaceInterceptor(ImportPlaces places, GeneratorOwner owners, SessionService sessions) {
        this.places = places;
        this.owners = owners;
        this.sessions = sessions;
    }

    /** Whether the handler imports a file. */
    static boolean isImport(Object handler) {
        return handler instanceof HandlerMethod method && method.hasMethodAnnotation(FileImport.class);
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        if (isImport(handler)) {
            Importer importer = whoImports(request);
            if (importer != null) {
                request.setAttribute(TAKEN, places.take(importer.who(), importer.asking()));
            }
        }
        return true;
    }

    /** After an import that failed, or one that answers nothing; the others gave theirs back before. */
    @Override
    public void afterCompletion(HttpServletRequest request, HttpServletResponse response, Object handler,
                                @Nullable Exception e) {
        giveBack(request);
    }

    @Override
    public boolean supports(MethodParameter returnType, Class<? extends HttpMessageConverter<?>> converterType) {
        return true;
    }

    /** The handler is done, and its transaction ended: the place is given back before the answer is sent. */
    @Override
    public @Nullable Object beforeBodyWrite(@Nullable Object body, MethodParameter returnType, MediaType contentType,
                                            Class<? extends HttpMessageConverter<?>> converterType,
                                            ServerHttpRequest request, ServerHttpResponse response) {
        if (request instanceof ServletServerHttpRequest servlet) {
            giveBack(servlet.getServletRequest());
        }
        return body;
    }

    private static void giveBack(HttpServletRequest request) {
        if (request.getAttribute(TAKEN) instanceof ImportPlaces.Held held) {
            request.removeAttribute(TAKEN);
            held.close();
        }
    }

    /** Who the import counts for, and whose it is among those. */
    private record Importer(String who, String asking) {
    }

    /** Who imports; null for somebody who may import nothing. */
    private @Nullable Importer whoImports(HttpServletRequest request) {
        String owner = owners.of(request);
        if (GeneratorOwner.LOCAL.equals(owner)) {
            String browser = browserOf(request);
            return new Importer(browser, browser);
        }
        if (owner != null) {
            return new Importer(owner, owner);
        }
        UUID campaign = CampaignOrder.campaignOf(request.getRequestURI());
        ParticipantPrincipal login = Principals.find(request.getUserPrincipal()).orElse(null);
        if (campaign == null || login == null || login.role() != Role.GM || !login.sessionId().equals(campaign)) {
            return null;
        }
        // Read before the wait, in a transaction of its own; a campaign in memory needs no connection for it.
        UUID campaignsOwner = sessions.ownerOf(campaign);
        return new Importer(campaignsOwner == null ? "guests" : "guests of " + GeneratorOwner.ofUser(campaignsOwner),
                "member:" + login.participantId());
    }

    /** The browser, where nobody signs in: its session, or without one its address. */
    private static String browserOf(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        return session == null ? "address:" + request.getRemoteAddr() : "browser:" + session.getId();
    }
}
