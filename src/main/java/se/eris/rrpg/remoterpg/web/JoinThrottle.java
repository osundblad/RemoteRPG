package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.util.WebUtils;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.SessionLogin;
import se.eris.rrpg.remoterpg.security.UserAccess;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Function;
import java.util.function.Supplier;
import java.util.stream.Collectors;

/**
 * Limits guessing join codes. Wrong codes within the window are counted three ways, and an attempt is refused (429)
 * while any of them is used up:
 * <ul>
 *     <li>per browser, {@code max-failures} (10): a player who mistypes waits, nobody else does;</li>
 *     <li>per address, also {@code max-failures}, except addresses that stand for many people
 *     ({@code shared-addresses}): behind Docker Desktop on a Mac every player arrives from its gateway, and counting
 *     that address would let one person's typos lock everybody out;</li>
 *     <li>for the whole server, {@code max-failures-total} (300): however the guesses are spread over browsers and
 *     addresses, guessing a code (one of 31<sup>8</sup>) stays out of reach.</li>
 * </ul>
 * A browser is told apart by a value it sends with every join, its CSRF cookie: it costs the server nothing to keep,
 * and a guesser who changes it still meets the other two limits. Joining with a right code is never counted, so a
 * table of players behind one address is not held up.
 * <p>
 * The server's limit does not hold up a browser that someone is known on: one signed in, or whose HTTP session has a
 * campaign login. Otherwise anybody could stop every join for a while, with wrong codes from browsers of their own
 * (behind Docker every browser comes from one shared address, and the cookie is the browser's to choose). Such a
 * browser is counted, instead of by its cookie, by who it is known as: its user and the campaign of each of its
 * campaign logins, which cannot be had anew as a cookie can. Its wrong codes still count towards the server's limit for
 * the others. A login counts as its campaign, not as its participant: with one right code anybody can make as many new
 * participants as they like, while a new campaign takes another right code (or a sign-in that may host), so all the
 * participants made with one code share its {@code max-failures}.
 * <p>
 * Known browsers have a server-wide limit of their own, {@code max-failures-known-total} (300), so that guessing with
 * the logins of many campaigns, or many users, still meets a limit. The others' wrong codes do not count towards it,
 * so they still cannot stop a known browser's joins.
 */
@Component
public class JoinThrottle {

    /** The cookie that tells a browser apart: the CSRF cookie, which the app sends with every join. */
    static final String BROWSER_COOKIE = "XSRF-TOKEN";

    private final int maxFailures;
    private final int maxFailuresTotal;
    private final int maxFailuresKnownTotal;
    private final Set<String> sharedAddresses;
    private final Duration window;
    private final Clock clock;
    /**
     * The recent wrong codes per browser, per address, per user and per campaign of a login ("b:", "a:", "u:" and
     * "c:" before the key), oldest first.
     */
    private final Map<String, Deque<Instant>> failures = new ConcurrentHashMap<>();
    /** The recent wrong codes of the whole server. */
    private final Deque<Instant> total = new ArrayDeque<>();
    /** The recent wrong codes of the browsers someone is known on, of the whole server. */
    private final Deque<Instant> knownTotal = new ArrayDeque<>();
    /** Who a request's browser is known as (see {@link #knownAs}); empty for nobody. */
    private final Function<HttpServletRequest, List<String>> known;

    @Autowired
    public JoinThrottle(@Value("${rrpg.join.max-failures:10}") int maxFailures,
                        @Value("${rrpg.join.max-failures-total:300}") int maxFailuresTotal,
                        @Value("${rrpg.join.max-failures-known-total:300}") int maxFailuresKnownTotal,
                        @Value("${rrpg.join.shared-addresses:}") Set<String> sharedAddresses,
                        @Value("${rrpg.join.window:10m}") Duration window, SessionLogin logins, UserAccess users) {
        this(maxFailures, maxFailuresTotal, maxFailuresKnownTotal, sharedAddresses, window, Clock.systemUTC(),
                request -> knownAs(users.currentUserId(request), logins.all(request)));
    }

    JoinThrottle(int maxFailures, int maxFailuresTotal, Set<String> sharedAddresses, Duration window, Clock clock) {
        this(maxFailures, maxFailuresTotal, maxFailuresTotal, sharedAddresses, window, clock, _ -> List.of());
    }

    JoinThrottle(int maxFailures, int maxFailuresTotal, int maxFailuresKnownTotal, Set<String> sharedAddresses,
                 Duration window, Clock clock, Function<HttpServletRequest, List<String>> known) {
        this.known = known;
        this.maxFailures = maxFailures;
        this.maxFailuresTotal = maxFailuresTotal;
        this.maxFailuresKnownTotal = maxFailuresKnownTotal;
        this.sharedAddresses = sharedAddresses.stream().map(String::strip).filter(a -> !a.isEmpty())
                .collect(Collectors.toUnmodifiableSet());
        this.window = window;
        this.clock = clock;
    }

    /**
     * Starts a join attempt from the browser (null when it sent nothing to tell it by) at the address, counted as a
     * wrong code until {@link Attempt#cleared} says it was not one; refuses with 429 Too Many Requests while one of the
     * limits is used up. Counting first, in one step with the check, keeps many guesses sent at once from all passing
     * the check before any of them is counted.
     */
    public Attempt attempt(String browser, String address) {
        return attempt(browser == null || browser.isBlank() ? List.of() : List.of("b:" + browser), address, true);
    }

    /**
     * Starts a join attempt from a browser told apart by the keys (none when there is nothing to tell it by) at the
     * address, as {@link #attempt(String, String)} does; the server's limit holds it up only when {@code limited}
     * (it is no browser someone is known on), though it counts towards that limit either way. One that is not limited
     * so is held up by, and counted towards, the server's limit of the browsers someone is known on.
     */
    Attempt attempt(List<String> keys, String address, boolean limited) {
        synchronized (total) {
            Instant now = clock.instant();
            forgetOld(total, now);
            forgetOld(knownTotal, now);
            if (limited ? total.size() >= maxFailuresTotal : knownTotal.size() >= maxFailuresKnownTotal) {
                throw tooMany("Too many wrong invitation codes have been tried lately; try again in a few minutes");
            }
            List<Deque<Instant>> counted = new ArrayList<>();
            keys.forEach(key -> counted.add(failures.computeIfAbsent(key, _ -> new ArrayDeque<>())));
            if (address != null && !sharedAddresses.contains(address)) {
                counted.add(failures.computeIfAbsent("a:" + address, _ -> new ArrayDeque<>()));
            }
            for (Deque<Instant> recent : counted) {
                forgetOld(recent, now);
                if (recent.size() >= maxFailures) {
                    throw tooMany("Too many wrong invitation codes; try again in a few minutes");
                }
            }
            counted.add(total);
            if (!limited) {
                counted.add(knownTotal);
            }
            counted.forEach(recent -> recent.addLast(now));
            return new Attempt(counted, now);
        }
    }

    /**
     * The keys a browser someone is known on is counted by: its user's id, and the campaign of each campaign login
     * (once, however many logins of it there are).
     */
    static List<String> knownAs(Optional<UUID> user, List<ParticipantPrincipal> logins) {
        List<String> keys = new ArrayList<>();
        user.ifPresent(id -> keys.add("u:" + id));
        logins.stream().map(login -> "c:" + login.sessionId()).distinct().forEach(keys::add);
        return keys;
    }

    /**
     * Does what is asked with a join code as one attempt from the request's browser and address: only a wrong code (a
     * 404) counts, not a right one nor a request that failed for another reason. Refuses with 429 as {@link #attempt}
     * does, without doing it; a browser someone is known on is counted as who it is known as, and the server's limit
     * does not hold it up (see the class comment).
     */
    public <T> T guard(HttpServletRequest request, Supplier<T> withCode) {
        List<String> knownAs = known.apply(request);
        Attempt attempt = knownAs.isEmpty() ? attempt(browserOf(request), request.getRemoteAddr())
                : attempt(knownAs, request.getRemoteAddr(), false);
        boolean wrongCode = false;
        try {
            return withCode.get();
        } catch (ResponseStatusException e) {
            wrongCode = e.getStatusCode().value() == HttpStatus.NOT_FOUND.value();
            throw e;
        } finally {
            if (!wrongCode) {
                attempt.cleared();
            }
        }
    }

    /** What tells the request's browser apart: its {@value #BROWSER_COOKIE} cookie; null when it sent none. */
    static String browserOf(HttpServletRequest request) {
        Cookie cookie = WebUtils.getCookie(request, BROWSER_COOKIE);
        return cookie == null ? null : cookie.getValue();
    }

    private static ResponseStatusException tooMany(String message) {
        return new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, message);
    }

    /** A join attempt, counted as a wrong code unless it is cleared. */
    public final class Attempt {
        private final List<Deque<Instant>> counted;
        private final Instant at;

        private Attempt(List<Deque<Instant>> counted, Instant at) {
            this.counted = counted;
            this.at = at;
        }

        /** The code was right (or the request failed for another reason): it no longer counts. */
        public void cleared() {
            synchronized (total) {
                counted.forEach(recent -> recent.removeFirstOccurrence(at));
            }
        }
    }

    /** Forgets browsers and addresses whose wrong codes are all out of the window, so the map does not keep growing. */
    @Scheduled(fixedRate = 60_000)
    public void sweep() {
        synchronized (total) {
            Instant now = clock.instant();
            forgetOld(total, now);
            forgetOld(knownTotal, now);
            failures.values().removeIf(recent -> {
                forgetOld(recent, now);
                return recent.isEmpty();
            });
        }
    }

    /** How many browsers and addresses have recent wrong codes. */
    int clients() {
        return failures.size();
    }

    private void forgetOld(Deque<Instant> recent, Instant now) {
        Instant cutoff = now.minus(window);
        while (!recent.isEmpty() && !recent.peekFirst().isAfter(cutoff)) {
            recent.removeFirst();
        }
    }
}
