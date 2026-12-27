package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.security.GeneratorOwner;
import se.eris.rrpg.remoterpg.security.GeneratorUser;
import se.eris.rrpg.remoterpg.security.LetIn;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.store.CampaignOrder;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;
import java.util.function.Function;

/**
 * Bounds how much of the work that may take seconds is under way at once: reading and checking uploaded tables,
 * reading a project's tables, and rolling on them. Requests are on virtual threads, which share as many threads as
 * there are processors and keep theirs while they calculate, so without a bound a few such requests would keep
 * everybody else's waiting.
 * <p>
 * All users have {@link Processors#ROLLS} places together, and each at most {@link Processors#EACH}, counted by user,
 * however many browsers they use; with one of them, the work takes one of the {@link Processors}, which the sheets'
 * derived values take too. The next free one goes to whoever has had places for the shortest time ({@link
 * SharedPlaces}). A request past that waits, up to {@code rrpg.heavy-work-wait} (10 s unless set), and is then
 * refused with 429 Too Many Requests. It waits for the user's own place first, so that no user has more in the line
 * for everybody's than they may have under way; and no more than {@value #MOST_OF_EACH} of a user's are under way or
 * waiting, as each keeps what it was sent in memory: one more is refused at once. One that waited is checked again
 * to count as it was let in ({@link LetIn}).
 * <p>
 * Whoever asks for a place has no transaction, so waits without a connection to the database. Nor should they have a
 * campaign's turn, which its players would wait for too: one that has is refused at once rather than wait.
 */
@Component
public class HeavyWork {

    /** How many of a user's requests may be under way or waiting. */
    static final int MOST_OF_EACH = 8;
    /** The owner of a campaign that has none. */
    private static final UUID NOBODY = new UUID(0, 0);

    private final int perUser;
    private final Duration wait;
    /** The places of this work, and then those it shares with the sheets. */
    private final SharedPlaces<String> places;
    private final Processors processors;
    private final Function<GeneratorUser, String> keyOf;
    private final BooleanSupplier hasTurn;
    private final Runnable stillLetIn;
    /** Those with work under way or waiting, by their key; one is forgotten once they have none. */
    private final Map<String, User> users = new ConcurrentHashMap<>();

    @Autowired
    public HeavyWork(@Value("${rrpg.heavy-work-wait:10s}") Duration wait, CampaignOrder order, PlayState state,
                     RrpgAuthProperties auth, LetIn letIn, Processors processors) {
        this(Processors.ROLLS, Processors.EACH, processors, wait,
                asking -> keyOf(asking, auth.requireSignIn(), state), order::hasTurn, () -> requireStillLetIn(letIn));
    }

    /**
     * @param inAll      how many may be under way at once, each user's at most {@code perUser}
     * @param processors the places it shares with other work
     * @param keyOf      who the work counts for
     * @param hasTurn    whether this thread has a campaign's turn
     * @param stillLetIn refuses a request that no longer counts as it was let in, once it has waited
     */
    HeavyWork(int inAll, int perUser, Processors processors, Duration wait, Function<GeneratorUser, String> keyOf,
              BooleanSupplier hasTurn, Runnable stillLetIn) {
        this.processors = processors;
        this.perUser = perUser;
        this.wait = wait;
        this.places = new SharedPlaces<>(inAll);
        this.keyOf = keyOf;
        this.hasTurn = hasTurn;
        this.stillLetIn = stillLetIn;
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
     * @throws ResponseStatusException 429 when none came in time, 401 when the request does not count any more once it
     *                                 has waited; the work is not begun then
     */
    public <T extends @Nullable Object, E extends Exception> T of(GeneratorUser asking, Work<T, E> work) throws E {
        String key = keyOf.apply(asking);
        User user = users.compute(key, (_, known) -> {
            User held = known == null ? new User() : known;
            if (held.holders == MOST_OF_EACH) {
                throw tooMany();
            }
            held.holders++;
            return held;
        });
        long until = System.nanoTime() + (hasTurn.getAsBoolean() ? 0 : wait.toNanos());
        try {
            boolean waited = !takeOwn(user, 0);
            if (waited && !takeOwn(user, until - System.nanoTime())) {
                throw tooMany();
            }
            try {
                SharedPlaces.Place place = places.takeWithin(key, Duration.ZERO);
                if (place == null) {
                    waited = true;
                    place = places.takeWithin(key, Duration.ofNanos(until - System.nanoTime()));
                    if (place == null) {
                        throw tooMany();
                    }
                }
                try {
                    Processors.Held processor = processors.takeWithin(key, Duration.ZERO);
                    if (processor == null) {
                        waited = true;
                        processor = processors.takeWithin(key, Duration.ofNanos(until - System.nanoTime()));
                        if (processor == null) {
                            throw tooMany();
                        }
                    }
                    try {
                        if (waited) {
                            stillLetIn.run();
                        }
                        return work.done();
                    } finally {
                        processors.giveBack(processor);
                    }
                } finally {
                    places.giveBack(place);
                }
            } finally {
                user.own.release();
            }
        } finally {
            users.computeIfPresent(key, (_, held) -> --held.holders == 0 ? null : held);
        }
    }

    /** Takes one of the user's own places within so many nanoseconds, in turn; false when none came. */
    private static boolean takeOwn(User user, long most) {
        try {
            return user.own.tryAcquire(Math.max(0, most), TimeUnit.NANOSECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        }
    }

    private static ResponseStatusException tooMany() {
        return new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                "Too many rolls and uploads under way; try again in a moment");
    }

    /**
     * Who the work counts for: the signed-in user. A game master who may own no projects (a guest, or one still waiting
     * for approval) counts for whoever owns the campaign they are logged in to, or somebody could have as many shares
     * as they have guests. Without the sign-in gate, where everybody is the same owner, each member counts for
     * themselves.
     */
    static String keyOf(GeneratorUser asking, boolean signIn, PlayState state) {
        String owner = asking.owner();
        if (owner != null && !owner.equals(GeneratorOwner.LOCAL)) {
            return owner;
        }
        ParticipantPrincipal actor = asking.actor();
        if (!signIn) {
            return "member:" + actor.participantId();
        }
        return campaignKeyOf(actor, state);
    }

    /** Who work for the campaign the member is logged in to counts for. */
    static String campaignKeyOf(ParticipantPrincipal actor, PlayState state) {
        UUID campaignOwner = state.ownerIfInMemory(actor.sessionId(), NOBODY);
        return keyOf(actor.sessionId(), NOBODY.equals(campaignOwner) ? null : campaignOwner);
    }

    /** Who work for a campaign counts for: its owner, or the campaign itself when it has none that is known. */
    static String keyOf(UUID campaignId, @Nullable UUID ownerUserId) {
        return ownerUserId == null ? "campaign:" + campaignId : GeneratorOwner.ofUser(ownerUserId);
    }

    private static void requireStillLetIn(LetIn letIn) {
        if (RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes request) {
            letIn.require(request.getRequest());
        }
    }

    /** How many users have work under way or waiting. */
    int users() {
        return users.size();
    }

    /** How many wait for a place, their own or one of everybody's. */
    int waiting() {
        return places.waiting() + users.values().stream().mapToInt(user -> user.own.getQueueLength()).sum();
    }
}
