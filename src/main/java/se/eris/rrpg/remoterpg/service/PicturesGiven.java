package se.eris.rrpg.remoterpg.service;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * The campaign's pictures that players got for what they brought (an upload, a picture of the library): who brings the
 * same again gets the same, and the campaign no more pictures. Of any other that is the same, the player is not told
 * ({@link ImageService#saveFor}). Kept in this server's memory only (see "One instance" in CLAUDE.md), and only the
 * latest ones: for one no longer known here they get another of their own.
 */
@Component
class PicturesGiven {

    /** How long a picture is known, from when the player got it last. */
    static final Duration KEEP = Duration.ofDays(1);
    /** The most pictures kept for a player: the latest ones. */
    static final int MOST_OF_A_PLAYER = 50;
    /** The most players pictures are kept for: those who brought one last. */
    static final int MOST_PLAYERS = 2_000;

    private final Clock clock;
    /** When each picture was given, by player; the players and the pictures of each with the latest last. */
    private final LinkedHashMap<UUID, LinkedHashMap<UUID, Instant>> byPlayer = new LinkedHashMap<>();

    @Autowired
    PicturesGiven() {
        this(Clock.systemUTC());
    }

    PicturesGiven(Clock clock) {
        this.clock = clock;
    }

    /** The player got this picture for what they brought. */
    synchronized void add(UUID playerId, UUID imageId) {
        LinkedHashMap<UUID, Instant> given = byPlayer.remove(playerId);
        if (given == null) {
            given = new LinkedHashMap<>();
        }
        given.remove(imageId);
        given.put(imageId, clock.instant());
        if (given.size() > MOST_OF_A_PLAYER) {
            given.pollFirstEntry();
        }
        byPlayer.put(playerId, given);
        if (byPlayer.size() > MOST_PLAYERS) {
            byPlayer.pollFirstEntry();
        }
    }

    /** The pictures known to have been given to the player; some may be gone from the campaign since. */
    synchronized Set<UUID> to(UUID playerId) {
        Map<UUID, Instant> given = byPlayer.get(playerId);
        return given == null ? Set.of() : Set.copyOf(given.keySet());
    }

    /** Lets go of those given long ago. */
    @Scheduled(fixedRate = 60_000)
    synchronized void sweep() {
        Instant oldest = clock.instant().minus(KEEP);
        byPlayer.values().removeIf(given -> {
            given.values().removeIf(at -> at.isBefore(oldest));
            return given.isEmpty();
        });
    }
}
