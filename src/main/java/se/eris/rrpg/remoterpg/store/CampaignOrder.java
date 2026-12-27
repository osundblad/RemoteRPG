package se.eris.rrpg.remoterpg.store;

import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.ReentrantLock;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Handles the changes to one campaign one at a time, each with the events it sends, so everybody gets the events in the
 * order the changes were saved. Otherwise a change saved first could be sent last (two players dropping the same PC):
 * each request sends its events after its own transaction ends, on threads of its own, and every client would then show
 * what was saved first. One campaign's commands take milliseconds, so waiting for each other is not felt. Different
 * campaigns have turns of their own, and a change waiting for one holds no thread another's needs: the WebSocket's
 * commands wait on virtual threads (see {@code config.WebSocketConfig}), as the HTTP requests do
 * ({@code spring.threads.virtual.enabled}), so the commands waiting for one busy campaign do not take the threads
 * that another campaign's would be handled on.
 * <p>
 * The commands sent over the WebSocket take the campaign's turn in {@code ws.CampaignOrderInterceptor}, the changes
 * made over HTTP in {@code web.CampaignOrderFilter} (uploads in {@code web.UploadTurnInterceptor}), and every
 * transaction that changes the play state in its {@link UnitOfWork}. The turns are kept in this server's memory: with
 * more than one server a campaign's players would have to be on the same one (see "One instance" in CLAUDE.md).
 */
@Component
public class CampaignOrder {

    /**
     * The campaign a WebSocket destination or a URL path is about: only one that starts as those of a campaign do, as
     * others hold ids of other things (a planned session's: /api/me/logins/{id}/schedule/sessions/{id}).
     */
    private static final Pattern CAMPAIGN = Pattern.compile(
            "^(?:/app/session|/api/sessions|/api/admin/sessions)"
                    + "/([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})(/|$)");

    /**
     * The campaigns whose turn is taken or waited for. A campaign is forgotten as soon as nobody holds or waits for its
     * turn, so the ids of campaigns no longer played, or of none at all (any id in a path takes a turn, before the
     * controller checks it), do not pile up.
     */
    private final ConcurrentMap<UUID, Turn> turns = new ConcurrentHashMap<>();

    /** Waits for the campaign's turn: until no other change to it is being handled. */
    public void lock(UUID sessionId) {
        counted(sessionId).lock.lock();
    }

    /**
     * {@link #lock}, for a thread that has no other campaign's turn, refused at once when it has: two that each have
     * what the other waits for would never go on.
     */
    public void lockOnly(UUID sessionId) {
        if (hasAnotherTurnThan(sessionId)) {
            throw new IllegalStateException("Has another campaign's turn while it asks for that of " + sessionId);
        }
        lock(sessionId);
    }

    /**
     * Takes the campaign's turn when nobody holds or waits for it; false (and no turn taken) otherwise. For work that
     * may as well be left for later, such as forgetting an idle campaign.
     */
    public boolean tryLock(UUID sessionId) {
        if (counted(sessionId).lock.tryLock()) {
            return true;
        }
        turns.computeIfPresent(sessionId, (_, kept) -> --kept.users == 0 ? null : kept);
        return false;
    }

    /**
     * Takes the campaign's turn when it comes within {@code most}; false (and no turn taken) otherwise. For who holds
     * something others wait for meanwhile.
     */
    public boolean tryLock(UUID sessionId, Duration most) {
        ReentrantLock lock = counted(sessionId).lock;
        boolean taken = false;
        try {
            taken = lock.tryLock(most.toMillis(), TimeUnit.MILLISECONDS);
        } catch (InterruptedException _) {
            Thread.currentThread().interrupt();
        } finally {
            if (!taken) {
                turns.computeIfPresent(sessionId, (_, kept) -> --kept.users == 0 ? null : kept);
            }
        }
        return taken;
    }

    /**
     * The campaign's turn, with this taking of it counted in before it is waited for, in the map's own atomic step, so
     * the turn is not forgotten while this thread waits.
     */
    private Turn counted(UUID sessionId) {
        return turns.compute(sessionId, (_, existing) -> {
            Turn taken = existing == null ? new Turn() : existing;
            taken.users++;
            return taken;
        });
    }

    /** Ends this thread's turn with the campaign, when it has one. */
    public void unlock(UUID sessionId) {
        Turn turn = turns.get(sessionId);
        if (turn == null || !turn.lock.isHeldByCurrentThread()) {
            return;
        }
        turn.lock.unlock();
        turns.computeIfPresent(sessionId, (_, kept) -> --kept.users == 0 ? null : kept);
    }

    /** Whether this thread has the turn of a campaign, but not of this one. */
    boolean hasAnotherTurnThan(UUID sessionId) {
        Turn turn = turns.get(sessionId);
        return (turn == null || !turn.lock.isHeldByCurrentThread())
                && turns.values().stream().anyMatch(other -> other.lock.isHeldByCurrentThread());
    }

    /** Whether this thread has any campaign's turn, so that others wait for what it waits for. */
    public boolean hasTurn() {
        return turns.values().stream().anyMatch(turn -> turn.lock.isHeldByCurrentThread());
    }

    /** How many campaigns have their turn taken or waited for now (for tests: none once everything is done). */
    public int remembered() {
        return turns.size();
    }

    /**
     * A campaign's turn, with how many takings of it have not ended yet: by threads holding it (once for each time they
     * took it) or waiting for it. The count changes only inside the map's compute steps, which run one at a time for a
     * campaign.
     */
    private static final class Turn {
        private final ReentrantLock lock = new ReentrantLock(true);
        private int users;
    }

    /** The campaign a destination such as /app/session/{id}/... or a path such as /api/sessions/{id}/... is about. */
    public static @Nullable UUID campaignOf(@Nullable String destinationOrPath) {
        if (destinationOrPath == null) {
            return null;
        }
        Matcher matcher = CAMPAIGN.matcher(destinationOrPath);
        return matcher.lookingAt() ? UUID.fromString(matcher.group(1)) : null;
    }
}
