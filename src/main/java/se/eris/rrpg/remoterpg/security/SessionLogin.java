package se.eris.rrpg.remoterpg.security;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.service.Users;

import java.io.Serial;
import java.io.Serializable;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * The campaigns a browser is logged in to: every join or create adds a login to the HTTP session, so each browser tab
 * can be in a campaign of its own. A tab names its login (by participant id) in the {@value #HEADER} header, or the
 * {@value #PARAM} query parameter for the WebSocket; without one, the latest login is used.
 * <p>
 * Each login is an attribute of the session of its own ({@value #PREFIX} and the participant's id). Each request has a
 * copy of the session of its own, read when it starts, and only the attributes it changes are written when it ends:
 * two tabs logging in at once each add their own, rather than each writing the whole list as it read it, which would
 * keep only the one that ended last. (A lock here would not help: each request has its own copy.)
 * <p>
 * The session gets a new id when it gets its first campaign login, against session fixation (see
 * {@link #renewIdOnFirstLogin}), and not at the next ones: a request of another tab that read the session before would
 * write the old id back when it ends, and the browser, which has the new one, would lose its session. That leaves a
 * session somebody else planted once it holds their login (a guest's, say) to whoever logs in on it later; so in
 * production its cookie is named {@code __Host-SESSION} (see docker-compose.yaml), which browsers take only from this
 * host itself over HTTPS, for every path and no other domain: neither a sibling subdomain nor a plain-HTTP response can
 * plant one. A sign-in (Google, Discord or Telegram) moves the browser to a new session every time
 * ({@link #prepareForSignIn}): the session from before, whose id whoever used the browser then may have copied, ends,
 * and a request of it still under way writes nothing back as it ends, so that id holds none of the next person's
 * sign-in.
 * <p>
 * Each login is kept with how many times its participant's user had been blocked then, and works only while that is
 * still so (see {@link UserAccess}): blocking a user ends their logins on every browser, also one signed in as somebody
 * else, for good. A login that a superadmin's switch to a campaign made ({@link ParticipantPrincipal#visiting}) works
 * only while a superadmin is signed in on the browser: it ends with being one, and is not the next person's to use.
 */
@Slf4j
@Component
public class SessionLogin {

    private static final String HEADER = "X-Participant-Id";
    private static final String PARAM = "participant";
    /** Logins kept per browser; the oldest goes first. */
    private static final int MAX_LOGINS = 20;
    /** How long a session with a login or sign-in is kept while unused. */
    public static final Duration KEPT_LOGGED_IN = Duration.ofHours(12);

    /** What the attribute of each login is named, before the participant's id. */
    static final String PREFIX = SessionLogin.class.getName() + ".login.";
    /** The attribute the logins were kept in together, before each had its own; read, and moved on the next change. */
    static final String ALL_IN_ONE = SessionLogin.class.getName() + ".logins";

    /**
     * A login as kept in the session: the participant, when the browser logged in as them (for the order), and what it
     * was kept with ({@link UserAccess.KeptWith}): how many times the user of the place had been blocked then (0 in a
     * login kept before that was), and who that user was (null for a guest's place, and in a login kept before that
     * was). {@code visitMarked} is true when the login says for sure whether a superadmin's switch made it
     * ({@link ParticipantPrincipal#visiting}), as every login kept now does; null in one kept before that was, as a
     * switch made before switches were marked says nothing (see {@link #maybeUnmarkedVisit}).
     */
    record Kept(ParticipantPrincipal login, long at, int timesBlocked, UUID userId, @Nullable Boolean visitMarked)
            implements Serializable {
        @Serial
        private static final long serialVersionUID = 1L;

        /** A login kept now, which says for sure whether it is a switch's. */
        Kept(ParticipantPrincipal login, long at, int timesBlocked, @Nullable UUID userId) {
            this(login, at, timesBlocked, userId, Boolean.TRUE);
        }

        /** What the login was kept with. */
        UserAccess.@NonNull KeptWith keptWith() {
            return new UserAccess.KeptWith(userId, timesBlocked);
        }

        /**
         * Whether the login may be a superadmin's switch that says nothing of it: kept before switches were marked
         * for sure, in a guest's place (a switch to a user's place is that user's only while they are signed in) as
         * its game master, as a switch came in.
         */
        boolean maybeUnmarkedVisit() {
            return visitMarked == null && !login.visiting() && login.isGm() && !login.asPlayer() && userId == null;
        }

        /** The login as a superadmin's switch to the place. */
        Kept asVisit() {
            return new Kept(new ParticipantPrincipal(login.participantId(), login.sessionId(), login.role(), false,
                    true), at, timesBlocked, userId, visitMarked);
        }
    }

    private final UserAccess access;

    public SessionLogin(UserAccess access) {
        this.access = access;
    }

    /**
     * Logs the browser in as the participant, a login that works while the place is still the user's it is now (if
     * any), until that user is blocked: as a request let in by what the place is now.
     */
    public void login(ParticipantPrincipal principal, HttpServletRequest request) {
        login(principal, request, access.keptWithFor(principal.participantId()));
    }

    /**
     * Logs the browser in as the participant, as a request let in when the place was {@code letInWith}'s user's, who
     * had been blocked as many times as it says (by the browser's campaign login of the place, or its sign-in as its
     * user): a login that works only while that is still so, also when the user has been blocked and let back in, or
     * the place taken over, since the request was let in.
     */
    public void login(ParticipantPrincipal principal, HttpServletRequest request, UserAccess.KeptWith letInWith) {
        prepareForLogin(request);
        HttpSession session = request.getSession(true);
        moveAllInOne(session);
        List<Kept> logins = new ArrayList<>(stored(session));
        logins.removeIf(kept -> kept.login().participantId().equals(principal.participantId()));
        long latest = logins.stream().mapToLong(Kept::at).max().orElse(0);
        session.setAttribute(PREFIX + principal.participantId(),
                new Kept(principal, Math.max(System.currentTimeMillis(), latest + 1), letInWith.timesBlocked(),
                        letInWith.userId()));
        logins.stream().sorted(Comparator.comparingLong(Kept::at).reversed()).skip(MAX_LOGINS - 1)
                .forEach(oldest -> session.removeAttribute(PREFIX + oldest.login().participantId()));
    }

    /**
     * Readies the browser's HTTP session for a campaign login about to be kept in it: a new id when it is the first
     * login or sign-in ({@link #renewIdOnFirstLogin}), and kept {@link #KEPT_LOGGED_IN} while unused. A session without
     * one (a sign-in under way, which anybody can start) is kept only {@code server.servlet.session.timeout}, 30
     * minutes.
     */
    public static void prepareForLogin(HttpServletRequest request) {
        renewIdOnFirstLogin(request);
        request.getSession(true).setMaxInactiveInterval((int) KEPT_LOGGED_IN.toSeconds());
    }

    /**
     * Readies the browser's HTTP session for a sign-in (Google, Discord or Telegram) about to be kept in it: a new
     * session every time, with what the one before held, also when somebody is signed in there or it holds campaign
     * logins already; and kept {@link #KEPT_LOGGED_IN} while unused. The one before ends, rather than taking a new id:
     * a request of it under way would write the old id back as it ends (Spring Session keeps a session's id with its
     * data), and an id from before, which whoever used the browser then may have kept, would hold this sign-in.
     */
    public static void prepareForSignIn(HttpServletRequest request) {
        HttpSession before = request.getSession(false);
        if (before != null) {
            Map<String, Object> held = new LinkedHashMap<>();
            for (String name : Collections.list(before.getAttributeNames())) {
                try {
                    Object value = before.getAttribute(name);
                    if (value != null) {
                        held.put(name, value);
                    }
                } catch (RuntimeException unreadable) {
                    // One the app can no longer read (a class a later version dropped, say) is left behind, rather
                    // than every sign-in on the browser failing until the session runs out
                    log.warn("A session attribute could not be read at a sign-in, so it is left out: {}",
                            unreadable.getMessage());
                }
            }
            before.invalidate();
            HttpSession after = request.getSession(true);
            held.forEach(after::setAttribute);
        }
        request.getSession(true).setMaxInactiveInterval((int) KEPT_LOGGED_IN.toSeconds());
    }

    /**
     * Gives the browser's HTTP session a new id, against session fixation (someone who made the browser use a session
     * whose id they know, and then shares what is logged in to it), when it is not logged in nor signed in yet: once
     * it is, it had a new id then, which nobody else knows.
     */
    public static void renewIdOnFirstLogin(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session != null && !holdsLoginOrSignIn(session)) {
            request.changeSessionId();
        }
    }

    private static boolean holdsLoginOrSignIn(HttpSession session) {
        return session.getAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY) != null
                || holdsLogins(session);
    }

    /** Whether the session holds a campaign login, working or not (one of a campaign in the trash, say). */
    static boolean holdsLogins(HttpSession session) {
        return session.getAttribute(ALL_IN_ONE) != null
                || Collections.list(session.getAttributeNames()).stream().anyMatch(name -> name.startsWith(PREFIX));
    }

    /**
     * Logs one participant out. The HTTP session stays, with the browser's sign-in (Google, Discord or Telegram) if it
     * has one, also when this was its last login: only signing out ends it (see AccessControl.md).
     */
    public void logout(UUID participantId, HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session == null) {
            return;
        }
        moveAllInOne(session);
        session.removeAttribute(PREFIX + participantId);
    }

    /**
     * Ends the logins that a superadmin's switches to campaigns made, as somebody signs in on the browser, whoever they
     * are: the places they were to.
     */
    @NonNull List<UUID> endVisits(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session == null) {
            return List.of();
        }
        moveAllInOne(session);
        List<UUID> visited = marked(stored(session), request).stream().map(Kept::login)
                .filter(ParticipantPrincipal::visiting)
                .map(ParticipantPrincipal::participantId).toList();
        visited.forEach(participantId -> session.removeAttribute(PREFIX + participantId));
        return visited;
    }

    /**
     * Every login of the browser that still works, the latest first: its participant still exists, is still the place
     * of the user it was, and is no user who is blocked or has been since (see {@link UserAccess#working}).
     */
    public @NonNull List<ParticipantPrincipal> all(HttpServletRequest request) {
        return those(request, access::working, true);
    }

    /**
     * {@link #all}, with the logins of a superadmin's switches whoever is signed in now: those whose connections close
     * as the browser signs out, some of which may have been opened while a superadmin was.
     */
    public @NonNull List<ParticipantPrincipal> toSignOut(HttpServletRequest request) {
        return those(request, access::working, false);
    }

    /** The browser's logins to campaigns in the trash, which let it in nowhere but would once they are restored. */
    public @NonNull List<ParticipantPrincipal> inTrash(HttpServletRequest request) {
        return those(request, access::workingInTrash, true);
    }

    private @NonNull List<ParticipantPrincipal> those(HttpServletRequest request,
                                                      Function<Map<UUID, UserAccess.KeptWith>, Set<UUID>> which,
                                                      boolean visitsOnlyForASuperadmin) {
        HttpSession session = request.getSession(false);
        List<Kept> logins = session == null ? List.of() : marked(stored(session), request);
        if (visitsOnlyForASuperadmin) {
            logins = withoutVisits(logins, request);
        }
        if (logins.isEmpty()) {
            return List.of();
        }
        Set<UUID> working = working(logins, which);
        return logins.stream().filter(kept -> working.contains(kept.login().participantId()))
                .sorted(Comparator.comparingLong(Kept::at).reversed()).map(Kept::login)
                .toList();
    }

    /**
     * The participant of the browser's login that the request names (or the latest, when it names none), whether or not
     * it still works: one to a campaign in the trash works again once that is restored. Empty when it has no such login.
     */
    public Optional<UUID> named(HttpServletRequest request) {
        return selected(request).map(kept -> kept.login().participantId());
    }

    /**
     * The logins, with those that may be a superadmin's switch that says nothing of it
     * ({@link Kept#maybeUnmarkedVisit}) as switches while a superadmin is signed in on the browser: whoever switched
     * there, it is not the next person's to use, and does nothing that is the place's own. Without a superadmin signed
     * in, they are the guest's own, as they were before switches were marked.
     */
    private List<Kept> marked(List<Kept> logins, HttpServletRequest request) {
        if (logins.stream().noneMatch(Kept::maybeUnmarkedVisit) || !access.superadmin(request)) {
            return logins;
        }
        return logins.stream().map(kept -> kept.maybeUnmarkedVisit() ? kept.asVisit() : kept).toList();
    }

    /** The logins, without a superadmin's switches to campaigns when no superadmin is signed in on the browser. */
    private List<Kept> withoutVisits(List<Kept> logins, HttpServletRequest request) {
        if (logins.stream().noneMatch(kept -> kept.login().visiting()) || access.superadmin(request)) {
            return logins;
        }
        return logins.stream().filter(kept -> !kept.login().visiting()).toList();
    }

    /** What the browser's campaign login of the participant was kept with (as it is kept); empty when it has none. */
    public Optional<UserAccess.KeptWith> keptWith(HttpServletRequest request, UUID participantId) {
        HttpSession session = request.getSession(false);
        return (session == null ? List.<Kept>of() : stored(session)).stream()
                .filter(kept -> kept.login().participantId().equals(participantId))
                .map(Kept::keptWith)
                .findFirst();
    }

    /**
     * The login the request names, or the latest that still works when it names none (the home page, which is in no
     * campaign, and goes on when the one entered last is deleted); empty when it names one the browser lacks. Whether it
     * works is for {@link CampaignLoginFilter} to check, which reads its participant for that.
     */
    Optional<Kept> selected(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session == null) {
            return Optional.empty();
        }
        String named = request.getHeader(HEADER);
        if (named == null || named.isBlank()) {
            named = queryParameter(request.getQueryString());
        }
        if (named == null || named.isBlank()) {
            return latestWorking(marked(stored(session), request), request);
        }
        UUID participantId;
        try {
            participantId = UUID.fromString(named.trim());
        } catch (IllegalArgumentException e) {
            return Optional.empty();
        }
        return marked(stored(session), request).stream()
                .filter(kept -> kept.login().participantId().equals(participantId))
                .findFirst();
    }

    /** The latest login that still works; the latest when none does. */
    private Optional<Kept> latestWorking(List<Kept> logins, HttpServletRequest request) {
        Comparator<Kept> latest = Comparator.comparingLong(Kept::at);
        if (logins.size() > 1) {
            Set<UUID> working = working(withoutVisits(logins, request), access::working);
            latest = Comparator.<Kept, Boolean>comparing(kept -> working.contains(kept.login().participantId()))
                    .thenComparing(latest);
        }
        return logins.stream().max(latest);
    }

    private static Set<UUID> working(List<Kept> logins, Function<Map<UUID, UserAccess.KeptWith>, Set<UUID>> which) {
        return which.apply(logins.stream().collect(Collectors.toMap(
                kept -> kept.login().participantId(), Kept::keptWith, (first, _) -> first)));
    }

    /** Only from the query string: reading request parameters would parse a form or multipart body too early. */
    private static @Nullable String queryParameter(@Nullable String query) {
        if (query == null) {
            return null;
        }
        for (String pair : query.split("&")) {
            if (pair.startsWith(PARAM + "=")) {
                return URLDecoder.decode(pair.substring(PARAM.length() + 1), StandardCharsets.UTF_8);
            }
        }
        return null;
    }

    /** The session's logins, in no order; those kept all in one attribute come before every other. */
    private static List<Kept> stored(HttpSession session) {
        List<Kept> logins = new ArrayList<>(allInOne(session));
        for (String name : Collections.list(session.getAttributeNames())) {
            if (name.startsWith(PREFIX) && session.getAttribute(name) instanceof Kept kept) {
                logins.removeIf(old -> old.login().participantId().equals(kept.login().participantId()));
                logins.add(kept);
            }
        }
        return logins;
    }

    /** The logins kept all in one attribute, the oldest first, as before each had its own. */
    private static List<Kept> allInOne(HttpSession session) {
        if (!(session.getAttribute(ALL_IN_ONE) instanceof LinkedHashMap<?, ?> map)) {
            return List.of();
        }
        List<Kept> logins = new ArrayList<>();
        for (Map.Entry<?, ?> entry : map.entrySet()) {
            if (entry.getValue() instanceof ParticipantPrincipal login) {
                logins.add(new Kept(login, logins.size(), 0, null, null));
            }
        }
        return logins;
    }

    /** Gives each login kept all in one attribute an attribute of its own, older than every other. */
    private static void moveAllInOne(HttpSession session) {
        List<Kept> old = allInOne(session);
        if (session.getAttribute(ALL_IN_ONE) == null) {
            return;
        }
        for (Kept kept : old) {
            if (session.getAttribute(PREFIX + kept.login().participantId()) == null) {
                session.setAttribute(PREFIX + kept.login().participantId(), kept);
            }
        }
        session.removeAttribute(ALL_IN_ONE);
    }
}
