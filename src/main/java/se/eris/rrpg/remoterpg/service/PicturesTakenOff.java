package se.eris.rrpg.remoterpg.service;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

/**
 * The pictures players took off tokens of theirs, so that they can put them back (Undo), also when nothing shows
 * them to the player any more: they saw them on the token. Once a GM has changed the token's picture, it is as the
 * GM wants it, and none is put back; nor once the token has been given to a player, or was deleted and put back.
 * Kept in this server's memory only (see "One instance" in CLAUDE.md), and only the latest ones: one no longer known
 * here is put back only while the player may see it, or by a GM.
 */
@Component
class PicturesTakenOff {

    /** How long a picture can be put back. */
    static final Duration KEEP = Duration.ofMinutes(30);
    /** The most pictures kept for a player, over all their tokens: the latest ones. */
    static final int MOST_OF_A_PLAYER = 20;
    /** The most players pictures are kept for: those who took one off last. */
    static final int MOST_PLAYERS = 2_000;

    private record Taken(UUID tokenId, UUID imageId) {
    }

    private final Clock clock;
    /** When each picture was taken off, by player; the players and the pictures of each with the latest last. */
    private final LinkedHashMap<UUID, LinkedHashMap<Taken, Instant>> byPlayer = new LinkedHashMap<>();

    @Autowired
    PicturesTakenOff() {
        this(Clock.systemUTC());
    }

    PicturesTakenOff(Clock clock) {
        this.clock = clock;
    }

    /** The player gave their token another picture than this one, or none. */
    synchronized void add(UUID tokenId, UUID playerId, UUID imageId) {
        LinkedHashMap<Taken, Instant> taken = byPlayer.remove(playerId);
        if (taken == null) {
            taken = new LinkedHashMap<>();
        }
        Taken latest = new Taken(tokenId, imageId);
        taken.remove(latest);
        taken.put(latest, clock.instant());
        if (taken.size() > MOST_OF_A_PLAYER) {
            taken.pollFirstEntry();
        }
        byPlayer.put(playerId, taken);
        if (byPlayer.size() > MOST_PLAYERS) {
            byPlayer.pollFirstEntry();
        }
    }

    /** Whether the player took the picture off the token, and no GM has changed its picture or whose it is since. */
    synchronized boolean contains(UUID tokenId, UUID playerId, UUID imageId) {
        Map<Taken, Instant> taken = byPlayer.get(playerId);
        return taken != null && taken.containsKey(new Taken(tokenId, imageId));
    }

    /** A GM changed the token's picture, or whose it is: nobody puts back one from before. */
    synchronized void forget(UUID tokenId) {
        byPlayer.values().removeIf(taken -> {
            taken.keySet().removeIf(one -> one.tokenId().equals(tokenId));
            return taken.isEmpty();
        });
    }

    /** Lets go of those taken off long ago. */
    @Scheduled(fixedRate = 60_000)
    synchronized void sweep() {
        Instant oldest = clock.instant().minus(KEEP);
        byPlayer.values().removeIf(taken -> {
            taken.values().removeIf(at -> at.isBefore(oldest));
            return taken.isEmpty();
        });
    }

    /** How many pictures are kept, for tests. */
    synchronized int size() {
        return byPlayer.values().stream().mapToInt(Map::size).sum();
    }
}
