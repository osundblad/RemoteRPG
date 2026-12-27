package se.eris.rrpg.remoterpg.security;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.session.Session;
import org.springframework.session.SessionRepository;
import org.springframework.session.web.http.SessionRepositoryFilter;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.store.DatabaseAway;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;

import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Collection;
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
 * The browser is moved to a new session when it gets its first campaign login, against session fixation (see
 * {@link #newSessionOnFirstLogin}), and not at the next ones: what a request of another tab that read the session
 * before changes as it ends (a login of its own, say) would be written to a session that has ended, and be lost.
 * (Two tabs whose first logins come at once are each moved to a session of their own, and the browser keeps the one
 * whose answer it got last, with that tab's login.) That leaves a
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
    /** Logins kept per browser; the oldest goes first, and its board connections close. */
    private static final int MAX_LOGINS = 20;
    /** How long a session with a login or sign-in is kept while unused. */
    public static final Duration KEPT_LOGGED_IN = Duration.ofHours(12);

    /** What the attribute of each login is named, before the participant's id. */
    static final String PREFIX = SessionLogin.class.getName() + ".login.";

    /**
     * A login as kept in the session: the participant, when the browser logged in as them (for the order), and what it
     * was kept with ({@link UserAccess.KeptWith}): how many times the user of the place had been blocked then (0 in a
     * login kept before that was), and who that user was (null for a guest's place, and in a login kept before that
     * was). {@code visitMarked} is true when the login says for sure whether a superadmin's switch made it
     * ({@link ParticipantPrincipal#visiting}), as every login kept now does; null in one kept before that was, as a
     * switch made before switches were marked says nothing (see {@link #maybeUnmarkedVisit}). {@code way} is the id of
     * the way to sign in it was made with ({@link UserAccess.KeptWith#way}).
     */
    record Kept(ParticipantPrincipal login, long at, int timesBlocked, @Nullable UUID userId,
                @Nullable Boolean visitMarked, @Nullable UUID way) {

        /** A login kept now, which says for sure whether it is a switch's. */
        Kept(ParticipantPrincipal login, long at, int timesBlocked, @Nullable UUID userId) {
            this(login, at, timesBlocked, userId, Boolean.TRUE);
        }

        /** A login that says nothing of the way to sign in it was made with. */
        Kept(ParticipantPrincipal login, long at, int timesBlocked, @Nullable UUID userId,
             @Nullable Boolean visitMarked) {
            this(login, at, timesBlocked, userId, visitMarked, null);
        }

        /** What the login was kept with. */
        UserAccess.@NonNull KeptWith keptWith() {
            return new UserAccess.KeptWith(userId, timesBlocked, way);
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
                    true), at, timesBlocked, userId, visitMarked, way);
        }

        /** The login as one made with the way to sign in. */
        Kept madeWith(UUID signedInWith) {
            return new Kept(login, at, timesBlocked, userId, visitMarked, signedInWith);
        }
    }

    private final UserAccess access;
    private final ParticipantSockets sockets;

    public SessionLogin(UserAccess access, ParticipantSockets sockets) {
        this.access = access;
        this.sockets = sockets;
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
        requireNotMoved(request); // once more: what was made for the login may have waited
        String browser = browserOf(request);
        prepareForLogin(request);
        HttpSession session = request.getSession(true);
        if (browser != null && !browser.equals(session.getId())) {
            // Moved to a new session: a login another request made in the one before has ended with it, as those of one
            // that had run out did
            AfterSessionSaved.run(request, () -> sockets.closeBrowser(browser));
        }
        List<Kept> logins = new ArrayList<>(stored(session));
        logins.removeIf(kept -> kept.login().participantId().equals(principal.participantId()));
        long latest = logins.stream().mapToLong(Kept::at).max().orElse(0);
        session.setAttribute(PREFIX + principal.participantId(),
                new Kept(principal, Math.max(System.currentTimeMillis(), latest + 1), letInWith.timesBlocked(),
                        letInWith.userId(), Boolean.TRUE, letInWith.way()));
        logins.stream().sorted(Comparator.comparingLong(Kept::at).reversed()).skip(MAX_LOGINS - 1)
                .forEach(oldest -> end(oldest.login().participantId(), session, request));
    }

    /**
     * Ends the browser's login of the participant, whether or not it works, and closes the connections opened with it
     * once the session is saved without it ({@link AfterSessionSaved}). Only this browser's: the participant's others
     * stay open, on their other devices, or somebody else's when the place is theirs by now.
     */
    private void end(UUID participantId, HttpSession session, HttpServletRequest request) {
        String browser = session.getId();
        session.removeAttribute(PREFIX + participantId);
        AfterSessionSaved.run(request, () -> sockets.closeLogin(browser, participantId));
    }

    /**
     * Closes every board connection of the browser once the request has ended, for them to open again as the browser
     * is logged in and signed in then. Called before the browser is moved to a new session, by whose id they are known.
     */
    void reopenConnections(HttpServletRequest request) {
        String browser = browserOf(request);
        if (browser != null) {
            AfterSessionSaved.run(request, () -> sockets.closeBrowser(browser));
        }
    }

    /** The id of the browser's session, or of the one its cookie names that has ended (run out, say); null for none. */
    private static @Nullable String browserOf(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        return session == null ? request.getRequestedSessionId() : session.getId();
    }

    /**
     * Refuses (409) a request that would log the browser in to a campaign when somebody has signed in on the browser
     * since the request came: a login made now would be lost with the session from before, or take the browser away from
     * the one signed in. Asked before anything is made for the login; a sign-in between that and the login refuses it
     * too ({@link #end(HttpServletRequest, HttpSession, Set, boolean)}).
     */
    public void requireNotMoved(HttpServletRequest request) {
        String browser = browserOf(request);
        KeptSessionRepository<?> kept = keptSessions(request);
        if (browser != null && kept != null && (request.getSession(false) == null
                ? kept.beingMovedBySignIn(browser) : kept.movedBySignIn(browser))) {
            throw overtaken();
        }
    }

    private static ResponseStatusException overtaken() {
        return new ResponseStatusException(HttpStatus.CONFLICT,
                "Somebody signed in here at the same moment. Try again.");
    }

    /**
     * Whether the campaign login of the participant, which the request's session had as it came, has been logged out
     * since, on the session its browser has
     * now ({@link SignedInRequests#sessionOf}); false where the sessions are not kept in memory.
     */
    static boolean loggedOut(HttpServletRequest request, @Nullable String browser, UUID participantId) {
        KeptSessionRepository<?> kept = keptSessions(request);
        HttpSession session = request.getSession(false);
        return browser != null && kept != null && session != null
                && session.getAttribute(PREFIX + participantId) != null
                && kept.lacks(browser, PREFIX + participantId);
    }

    /**
     * Ends the browser's session, with its sign-in and every campaign login, and closes the connections opened with
     * it; also when the session could not be ended, as the app then opens them again, and when it had ended already
     * (run out, say). False when somebody signed in on the browser at that moment, which took what the session held
     * along to a new one: the browser is still logged in then.
     */
    public boolean signOut(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        String browser = browserOf(request);
        if (browser == null) {
            return true;
        }
        KeptSessionRepository<?> kept = keptSessions(request);
        if (session != null && kept != null) {
            kept.endHere(List.of(browser));
            sockets.closeBrowser(browser); // before the database is asked, which may be slow
            invalidate(session, kept);
            return !tookAlong(kept, browser);
        }
        try {
            if (session != null) {
                session.invalidate();
            }
        } finally {
            sockets.closeBrowser(browser);
        }
        return !tookAlong(kept, browser);
    }

    /**
     * Ends the session at once, not as the request ends, and takes the browser's cookie away, also when the database
     * fails; but not the cookie of the new session a sign-in at this moment moved the browser to.
     */
    private static void invalidate(HttpSession session, KeptSessionRepository<?> kept) {
        String id = session.getId();
        try {
            kept.endForGood(id); // waits for a sign-in that is moving the browser
        } finally {
            if (!tookAlong(kept, id)) {
                session.invalidate();
            }
        }
    }

    /** Whether the browser of the session was moved to another just now, with a campaign login or a sign-in. */
    private static boolean tookAlong(@Nullable KeptSessionRepository<?> kept, String browser) {
        return kept != null && holdsLoginOrSignIn(kept.movedWith(browser));
    }

    /** The sessions the request's is from; null where they are not kept in memory, and no move is remembered. */
    private static @Nullable KeptSessionRepository<?> keptSessions(HttpServletRequest request) {
        return request.getAttribute(SessionRepositoryFilter.SESSION_REPOSITORY_ATTR)
                instanceof KeptSessionRepository<?> kept ? kept : null;
    }

    /**
     * Readies the browser's HTTP session for a campaign login about to be kept in it: a new session when it is the
     * first login or sign-in ({@link #newSessionOnFirstLogin}), and kept {@link #KEPT_LOGGED_IN} while unused. A
     * session without one (a sign-in under way, which anybody can start) is kept only
     * {@code server.servlet.session.timeout}, 30 minutes.
     */
    public static void prepareForLogin(HttpServletRequest request) {
        newSessionOnFirstLogin(request);
        request.getSession(true).setMaxInactiveInterval((int) KEPT_LOGGED_IN.toSeconds());
    }

    /**
     * Readies the browser's HTTP session for a sign-in (Google, Discord or Telegram) about to be kept in it: a new
     * session every time ({@link #moveToNewSession}), also when somebody is signed in there or it holds campaign
     * logins already; and kept {@link #KEPT_LOGGED_IN} while unused.
     */
    public static void prepareForSignIn(HttpServletRequest request) {
        moveToNewSession(request, true);
        request.getSession(true).setMaxInactiveInterval((int) KEPT_LOGGED_IN.toSeconds());
    }

    /**
     * Moves the browser to a new HTTP session, against session fixation (someone who made the browser use a session
     * whose id they know, and then shares what is logged in to it), when it is not logged in nor signed in yet: once
     * it is, it was moved to a new one then, whose id nobody else knows.
     */
    public static void newSessionOnFirstLogin(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session != null && !holdsLoginOrSignIn(session)) {
            moveToNewSession(request, false);
        }
    }

    /**
     * The names of what the browser's session holds now, as it is stored; none when it has ended. Of a session this
     * request made, which is not stored yet, the names of what it holds.
     */
    static Set<String> heldNow(HttpServletRequest request, HttpSession session) {
        if (session.isNew() || !(request.getAttribute(SessionRepositoryFilter.SESSION_REPOSITORY_ATTR)
                instanceof SessionRepository<?> sessions)) {
            return Set.copyOf(Collections.list(session.getAttributeNames()));
        }
        Session now = sessions.findById(session.getId());
        return now == null ? Set.of() : now.getAttributeNames();
    }

    /**
     * Ends the browser's session, of which {@code taking} is taken along to the next; the names of what it held as it
     * ended ({@link #heldNow}), null when it is kept in memory and another request had ended it. Where the sessions are
     * kept in memory, that is one step ({@link KeptSessionRepository#end}). A first campaign login that finds it ended
     * by a sign-in is refused (409): the browser is that one's now, and keeps its new cookie.
     */
    private static @Nullable Set<String> end(HttpServletRequest request, HttpSession session, Set<String> taking,
                                             boolean signIn) {
        KeptSessionRepository<?> kept = session.isNew() ? null : keptSessions(request);
        Set<String> held = kept != null ? kept.end(session.getId(), taking, signIn) : heldNow(request, session);
        if (!signIn && kept != null && kept.movedBySignIn(session.getId())) {
            throw overtaken();
        }
        session.invalidate();
        return held;
    }

    /**
     * Moves the browser to a new HTTP session with what the one before holds as it ends, if it has one, and what the
     * sign-in being made is kept with ({@link UserAccess#SIGN_IN_KEPT}). The one before ends, rather than taking a new
     * id: Spring Session keeps a session's id with its data, which every request of the session writes back as it
     * ends.
     * <p>
     * The one it is moved to is made by this request, so nobody has seen its id: none of the other sessions the
     * request's cookies name is taken in its place, however many cookies there are, and those are not ended. Should the
     * session handed out not be new all the same, it ends too, and the login or sign-in is refused.
     */
    private static void moveToNewSession(HttpServletRequest request, boolean signIn) {
        HttpSession before = request.getSession(false);
        if (before == null) {
            return;
        }
        Map<String, Object> held = new LinkedHashMap<>();
        for (String name : Collections.list(before.getAttributeNames())) {
            try {
                Object value = before.getAttribute(name);
                if (value != null) {
                    held.put(name, value);
                }
            } catch (RuntimeException unreadable) {
                // One that cannot be read (its session store failing on it, say) is left behind, rather
                // than every sign-in or first login on the browser failing until the session runs out
                log.warn("A session attribute could not be read for the browser's new session, so it is left out: {}",
                        unreadable.getMessage());
            }
        }
        String from = before.getId();
        Set<String> stillHeld = end(request, before, Set.copyOf(held.keySet()), signIn);
        if (stillHeld == null) {
            // Another sign-in at this moment took everything along, and has said where to
            newSession(request, held, Set.of());
            return;
        }
        KeptSessionRepository<?> kept = keptSessions(request);
        try {
            HttpSession after = newSession(request, held, stillHeld);
            if (kept != null) {
                kept.movedTo(from, after.getId());
            }
        } finally {
            if (kept != null) {
                AfterSessionSaved.later(request, () -> kept.moveAnswered(from)); // else it counts as under way
            }
        }
    }

    /** Makes the browser's new session, with what is {@code held} of the one before that this one held as it ended. */
    private static HttpSession newSession(HttpServletRequest request, Map<String, Object> held,
                                          Set<String> stillHeld) {
        held.keySet().removeIf(name -> !stillHeld.contains(name) && !name.equals(UserAccess.SIGN_IN_KEPT));
        // Spring Session looks no further among the request's cookies for a session, and makes one
        request.setAttribute(SessionRepositoryFilter.INVALID_SESSION_ID_ATTR, "true");
        HttpSession after = request.getSession(true);
        if (!after.isNew()) {
            after.invalidate();
            throw new IllegalStateException("The browser could not be moved to a new session");
        }
        held.forEach(after::setAttribute);
        return after;
    }

    private static boolean holdsLoginOrSignIn(HttpSession session) {
        return session.getAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY) != null
                || holdsLogins(session);
    }

    /**
     * Whether a session with attributes of these names holds a campaign login or a sign-in: such a session is kept in
     * memory ({@link KeptSessionRepository}).
     */
    static boolean holdsLoginOrSignIn(Collection<String> attributeNames) {
        return attributeNames.contains(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY)
                || attributeNames.stream().anyMatch(name -> name.startsWith(PREFIX));
    }

    /** Whether the session holds a campaign login, working or not (one of a campaign in the trash, say). */
    static boolean holdsLogins(HttpSession session) {
        return Collections.list(session.getAttributeNames()).stream().anyMatch(name -> name.startsWith(PREFIX));
    }

    /**
     * Logs one participant out, and closes this browser's connections as them. The HTTP session stays, with the
     * browser's sign-in (Google, Discord or Telegram) if it has one, also when this was its last login: only signing
     * out ends it (see AccessControl.md). False when somebody signed in on the browser at that moment, which took the
     * login along to a new session: the browser is still logged in then.
     */
    public boolean logout(UUID participantId, HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session == null) {
            return true;
        }
        KeptSessionRepository<?> kept = keptSessions(request);
        if (kept == null) {
            end(participantId, session, request);
            return true;
        }
        String browser = session.getId();
        String login = PREFIX + participantId;
        AfterSessionSaved.run(request, () -> sockets.closeLogin(browser, participantId));
        // Saved before the request is answered, for a sign-in at this moment to find it gone, or this to find it moved;
        // and not in the request's own copy, which would end a login made anew meanwhile as the request ends
        try {
            return kept.removeNow(browser, login) || !kept.movedWith(browser).contains(login);
        } catch (RuntimeException e) {
            if (!DatabaseAway.gaveNoConnection(e)) {
                session.removeAttribute(login); // tried once more as the request ends, but not to wait as long again
            }
            throw e;
        }
    }

    /**
     * Logs out the participant the request names ({@link #named}), as {@link #logout(UUID, HttpServletRequest)}; none
     * when the browser has no such login. One whose session has ended is logged out already, unless a sign-in took it
     * along: the connections opened with that session close.
     */
    public boolean logout(HttpServletRequest request) {
        if (request.getSession(false) != null) {
            return named(request).map(participantId -> logout(participantId, request)).orElse(true);
        }
        String browser = request.getRequestedSessionId();
        if (browser == null) {
            return true;
        }
        sockets.closeBrowser(browser);
        KeptSessionRepository<?> kept = keptSessions(request);
        if (kept == null) {
            return true;
        }
        String name = nameIn(request);
        Set<String> taken = kept.movedWith(browser);
        return name == null ? taken.stream().noneMatch(attribute -> attribute.startsWith(PREFIX))
                : participantId(name).filter(participantId -> taken.contains(PREFIX + participantId)).isEmpty();
    }

    /**
     * Ends the logins that a superadmin's switches to campaigns made, as somebody signs in on the browser, whoever they
     * are; whether there were any. Their connections close with the browser's others ({@link #reopenConnections}).
     */
    boolean endVisits(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session == null) {
            return false;
        }
        List<UUID> visited = marked(stored(session), request).stream().map(Kept::login)
                .filter(ParticipantPrincipal::visiting)
                .map(ParticipantPrincipal::participantId).toList();
        visited.forEach(participantId -> session.removeAttribute(PREFIX + participantId));
        return !visited.isEmpty();
    }

    /**
     * The browser's logins of the user's places that still work, as made with the way to sign in the user has just
     * signed in with there: they go on until that one is removed, not the one they were made with.
     */
    void madeWith(HttpServletRequest request, UUID userId, UUID way) {
        HttpSession session = request.getSession(false);
        if (session == null) {
            return;
        }
        List<Kept> theirs = stored(session).stream().filter(kept -> userId.equals(kept.userId())).toList();
        Set<UUID> working = theirs.isEmpty() ? Set.of() : working(theirs, access::working);
        theirs.stream().filter(kept -> working.contains(kept.login().participantId()))
                .forEach(kept -> session.setAttribute(PREFIX + kept.login().participantId(), kept.madeWith(way)));
    }

    /**
     * Every login of the browser that still works, the latest first: its participant still exists, is still the place
     * of the user it was, and is no user who is blocked or has been since (see {@link UserAccess#working}).
     */
    public @NonNull List<ParticipantPrincipal> all(HttpServletRequest request) {
        return those(request, access::working);
    }

    /** The browser's logins to campaigns in the trash, which let it in nowhere but would once they are restored. */
    public @NonNull List<ParticipantPrincipal> inTrash(HttpServletRequest request) {
        return those(request, access::workingInTrash);
    }

    private @NonNull List<ParticipantPrincipal> those(HttpServletRequest request,
                                                      Function<Map<UUID, UserAccess.KeptWith>, Set<UUID>> which) {
        HttpSession session = request.getSession(false);
        List<Kept> logins = session == null ? List.of()
                : withoutVisits(marked(stored(session), request), request);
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
        String named = nameIn(request);
        if (named == null) {
            return latestWorking(marked(stored(session), request), request);
        }
        return participantId(named).flatMap(participantId -> marked(stored(session), request).stream()
                .filter(kept -> kept.login().participantId().equals(participantId))
                .findFirst());
    }

    /** The id as it was sent; empty for one that is none. */
    private static Optional<UUID> participantId(String sent) {
        try {
            return Optional.of(UUID.fromString(sent));
        } catch (IllegalArgumentException e) {
            return Optional.empty();
        }
    }

    /** The participant's id the request names its login by, as it was sent; null when it names none. */
    private static @Nullable String nameIn(HttpServletRequest request) {
        String named = request.getHeader(HEADER);
        if (named == null || named.isBlank()) {
            named = queryParameter(request.getQueryString());
        }
        return named == null || named.isBlank() ? null : named.trim();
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

    /**
     * Only from the query string: reading request parameters would parse a form or multipart body too early. One that
     * cannot be decoded is given as it was sent, which is no participant's id: it names a login, though none there is.
     */
    private static @Nullable String queryParameter(@Nullable String query) {
        if (query == null) {
            return null;
        }
        for (String pair : query.split("&")) {
            if (pair.startsWith(PARAM + "=")) {
                String sent = pair.substring(PARAM.length() + 1);
                try {
                    return URLDecoder.decode(sent, StandardCharsets.UTF_8);
                } catch (IllegalArgumentException e) {
                    return sent;
                }
            }
        }
        return null;
    }

    /** The session's logins, in no order. */
    private static List<Kept> stored(HttpSession session) {
        List<Kept> logins = new ArrayList<>();
        for (String name : Collections.list(session.getAttributeNames())) {
            if (name.startsWith(PREFIX) && session.getAttribute(name) instanceof Kept kept) {
                logins.add(kept);
            }
        }
        return logins;
    }
}
