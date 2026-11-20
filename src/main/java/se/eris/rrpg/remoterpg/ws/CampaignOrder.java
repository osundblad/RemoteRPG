package se.eris.rrpg.remoterpg.ws;

import org.springframework.stereotype.Component;

import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.locks.ReentrantLock;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Handles the changes to one campaign one at a time, each with the events it sends, so everybody gets the events in the
 * order the changes were saved. Otherwise a change saved first could be sent last (two players dropping the same PC):
 * each request sends its events after its own transaction ends, on threads of its own, and every client would then show
 * what was saved first. One campaign's commands take milliseconds, so waiting for each other is not felt; different
 * campaigns never wait for each other.
 * <p>
 * The commands sent over the WebSocket take the campaign's turn in {@link CampaignOrderInterceptor}, and the changes made
 * over HTTP in {@code se.eris.rrpg.remoterpg.web.CampaignOrderFilter}. The turns are kept in this server's memory: with
 * more than one server a campaign's players would have to be on the same one (see the review's notes on scaling out).
 */
@Component
public class CampaignOrder {

    /** The campaign a WebSocket destination or a URL path is about: what follows /session/ or /sessions/. */
    private static final Pattern CAMPAIGN = Pattern.compile(
            "/sessions?/([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})(/|$)");

    private final ConcurrentMap<UUID, ReentrantLock> turns = new ConcurrentHashMap<>();

    /** Waits for the campaign's turn: until no other change to it is being handled. */
    public void lock(UUID sessionId) {
        turns.computeIfAbsent(sessionId, _ -> new ReentrantLock(true)).lock();
    }

    /** Ends this thread's turn with the campaign, when it has one. */
    public void unlock(UUID sessionId) {
        ReentrantLock turn = turns.get(sessionId);
        if (turn != null && turn.isHeldByCurrentThread()) {
            turn.unlock();
        }
    }

    /** The campaign a destination such as /app/session/{id}/... or a path such as /api/sessions/{id}/... is about. */
    public static UUID campaignOf(String destinationOrPath) {
        if (destinationOrPath == null) {
            return null;
        }
        Matcher matcher = CAMPAIGN.matcher(destinationOrPath);
        return matcher.find() ? UUID.fromString(matcher.group(1)) : null;
    }
}
