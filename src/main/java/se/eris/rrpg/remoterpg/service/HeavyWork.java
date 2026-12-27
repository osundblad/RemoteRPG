package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.security.GeneratorOwner;
import se.eris.rrpg.remoterpg.security.GeneratorUser;

import java.time.Duration;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;

/**
 * Bounds how much of the work that may take seconds is under way at once: reading and checking uploaded tables,
 * reading a project's tables, and rolling on them. Requests are on virtual threads, which share as many threads as
 * there are processors and keep theirs while they calculate, so without a bound a few such requests would keep
 * everybody else's waiting.
 * <p>
 * All users have {@link #IN_ALL} places together, and each at most half of them, counted by user, however many
 * browsers they use. A request past that waits, up to {@code rrpg.heavy-work-wait} (10 s unless set), and is then
 * refused with 429 Too Many Requests. It waits for the user's own place first, so that no user has more in the line for
 * everybody's than they may have under way. Whoever asks for a place has no transaction, so waits without a connection
 * to the database.
 */
@Component
public class HeavyWork {

    /** How many may be under way at once: half the processors, so that the rest are free for play. */
    static final int IN_ALL = Math.max(2, Runtime.getRuntime().availableProcessors() / 2);

    private final int perUser;
    private final Duration wait;
    private final Semaphore places;
    /** Those with work under way or waiting, by {@link #keyOf}; one is forgotten once they have none. */
    private final Map<String, User> users = new ConcurrentHashMap<>();

    @Autowired
    public HeavyWork(@Value("${rrpg.heavy-work-wait:10s}") Duration wait) {
        this(IN_ALL, IN_ALL / 2, wait);
    }

    HeavyWork(int inAll, int perUser, Duration wait) {
        this.perUser = perUser;
        this.wait = wait;
        this.places = new Semaphore(inAll, true);
    }

    /** Work that gives something, and may fail with {@code E}. */
    @FunctionalInterface
    public interface Work<T extends @Nullable Object, E extends Exception> {
        T done() throws E;
    }

    /** A user: the places they may still take, and how many of their requests hold this entry. */
    private final class User {
        private final Semaphore own = new Semaphore(perUser, true);
        /** Changed only in the map's own atomic steps for the user's key. */
        private int holders;
    }

    /**
     * What {@code work} gives, done with a place. It must not ask for another place, nor be asked for in a transaction.
     *
     * @throws ResponseStatusException 429 when none came in time; the work is not begun then
     */
    public <T extends @Nullable Object, E extends Exception> T of(GeneratorUser asking, Work<T, E> work) throws E {
        String key = keyOf(asking);
        User user = users.compute(key, (_, known) -> {
            User held = known == null ? new User() : known;
            held.holders++;
            return held;
        });
        long until = System.nanoTime() + wait.toNanos();
        try {
            take(user.own, until);
            try {
                take(places, until);
                try {
                    return work.done();
                } finally {
                    places.release();
                }
            } finally {
                user.own.release();
            }
        } finally {
            users.computeIfPresent(key, (_, held) -> --held.holders == 0 ? null : held);
        }
    }

    private static void take(Semaphore from, long until) {
        try {
            if (from.tryAcquire(Math.max(0, until - System.nanoTime()), TimeUnit.NANOSECONDS)) {
                return;
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                "Too many rolls and uploads under way; try again in a moment");
    }

    /**
     * Who the work counts for: the signed-in user. Without the sign-in gate, where everybody is the same owner, or for
     * one who may own no projects, the member of the campaign they are logged in to.
     */
    private static String keyOf(GeneratorUser asking) {
        String owner = asking.owner();
        return owner == null || owner.equals(GeneratorOwner.LOCAL)
                ? "member:" + (asking.actor() == null ? "" : asking.actor().participantId())
                : owner;
    }

    /** How many users have work under way or waiting. */
    int users() {
        return users.size();
    }

    /** How many wait for a place, their own or one of everybody's. */
    int waiting() {
        return places.getQueueLength() + users.values().stream().mapToInt(user -> user.own.getQueueLength()).sum();
    }
}
