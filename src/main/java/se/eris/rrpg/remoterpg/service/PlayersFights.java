package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.dto.CombatDto;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Arrays;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.Consumer;
import java.util.function.Supplier;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * The fight on each map as the players last got it. They get only the PCs and NPCs they see in it (see
 * {@link CombatDto#forPlayers}), so it is sent to them again when one comes into their sight or goes out of it (the fog
 * changed, or the token did), and only when it is not what they have: an update that shows them nothing new would tell
 * them that something they do not see had changed. Empty after a restart, and for a map hidden and shown again, until a
 * player loads the board, and has the fight from there ({@link #loaded}). When all fights take more than {@link
 * #MAX_BYTES}, only a digest is kept of those used longest ago, which tells as well whether an update is what they have.
 */
@Component
public class PlayersFights {

    /** About how many bytes the fights of all maps may take. */
    static final long MAX_BYTES = 64_000_000;

    private final CombatTracker combats;
    private final ApplicationEventPublisher events;
    private final Map<UUID, Sent> sent = new ConcurrentHashMap<>();
    private final KeptSizes sizes;

    @Autowired
    public PlayersFights(CombatTracker combats, ApplicationEventPublisher events) {
        this(combats, events, MAX_BYTES);
    }

    PlayersFights(CombatTracker combats, ApplicationEventPublisher events, long maxBytes) {
        this.combats = combats;
        this.events = events;
        this.sizes = new KeptSizes(maxBytes);
    }

    /**
     * What the players have of the fight on one map, and the lock for changing it: one for each map, so that reading a
     * campaign from the database for one holds up no other.
     */
    private static final class Sent {
        private @Nullable CombatDto fight;
        /** The digest of the fight, once it was let go of itself. */
        private byte @Nullable [] digest;
        /** Whether all players were sent it, rather than one having loaded it. */
        private boolean sent;
        private final ReentrantLock lock = new ReentrantLock();
        /** Whether only the digest is to be kept, once nobody uses the fight. */
        private volatile boolean asked;

        boolean isNone() {
            return fight == null && digest == null;
        }

        boolean is(CombatDto other) {
            return digest == null ? other.equals(fight) : Arrays.equals(digest, digest(other));
        }

        void set(@Nullable CombatDto now) {
            fight = now;
            digest = null;
        }

        /**
         * Keeps only the digest of the fight, when that was asked for. Nobody waits for one who uses the fight: they
         * do it when they are done.
         */
        void letGoIfAsked() {
            while (asked && lock.tryLock()) {
                try {
                    asked = false;
                    if (fight != null) {
                        digest = digest(fight);
                        fight = null;
                    }
                } finally {
                    lock.unlock();
                }
            }
        }

        private static byte[] digest(CombatDto fight) {
            try {
                return MessageDigest.getInstance("SHA-256").digest(fight.toString().getBytes(StandardCharsets.UTF_8));
            } catch (NoSuchAlgorithmException e) {
                throw new IllegalStateException("Every Java has SHA-256", e);
            }
        }
    }

    /**
     * Gives {@code send} the players' fight on the map, unless it is what they have already; one that {@code starts}
     * always, for a player who loaded the board just then has it, and the others do not. Gives the entries that came
     * into the fight they have or left it by that (all that are in it now, when only a digest was kept of what they
     * have).
     */
    public Set<UUID> send(UUID mapId, CombatDto fight, boolean starts, Consumer<CombatDto> send) {
        return change(mapId, () -> fight, starts, send);
    }

    /**
     * Gives {@code send} the fight on the map as the players see it now, as committed, when it is not what they have.
     * One at a time for a map, so the last one sent is the latest. Gives the entries that came into the fight they have
     * or left it by that.
     */
    public Set<UUID> sendIfChanged(UUID mapId, Consumer<CombatDto> send) {
        return change(mapId, () -> combats.playersFight(mapId).orElse(null), false, send);
    }

    /**
     * A player got the fight on the map in the campaign with the board they loaded. What all players were sent stands.
     * When they were sent none yet (after a restart, say), it is what they have, or the older of what two of them
     * loaded. A fight older than the one committed now asks for that one to be sent ({@link PlayersFightBehind}), when
     * it is not what they have then: the change that made it may have been sent already, while another player's load
     * of it was what they had, and the next change may be long in coming. Nothing is kept for a map without a fight.
     */
    public void loaded(UUID sessionId, UUID mapId, CombatDto fight) {
        boolean[] behind = {false};
        inTurn(mapId, has -> {
            CombatDto now = combats.playersFight(mapId).orElse(null);
            if (now != null && (has.isNone() || !has.sent && !fight.equals(now))) {
                has.set(fight);
                has.sent = false;
            }
            behind[0] = now != null && !fight.equals(now);
        });
        if (behind[0]) {
            events.publishEvent(new PlayersFightBehind(sessionId, mapId));
        }
    }

    private Set<UUID> change(UUID mapId, Supplier<@Nullable CombatDto> now, boolean starts,
                             Consumer<CombatDto> send) {
        CombatDto[] fights = new CombatDto[2];
        inTurn(mapId, has -> {
            CombatDto fight = now.get();
            if (fight != null && (starts || !has.is(fight))) {
                send.accept(fight);
                has.sent = true;
                fights[0] = has.fight;
                fights[1] = fight;
            }
            has.set(fight);
        });
        Set<UUID> before = entries(fights[0]);
        Set<UUID> after = entries(fights[1]);
        return Stream.concat(before.stream(), after.stream())
                .filter(entry -> before.contains(entry) != after.contains(entry)).collect(Collectors.toSet());
    }

    private static @NonNull Set<UUID> entries(@Nullable CombatDto fight) {
        return fight == null ? Set.of()
                : fight.entries().stream().map(CombatDto.Entry::id).collect(Collectors.toSet());
    }

    /** Does {@code work} on what the players have of the map's fight, one at a time; none is kept for one without. */
    private void inTurn(UUID mapId, Consumer<Sent> work) {
        while (true) {
            Sent has = sent.computeIfAbsent(mapId, _ -> new Sent());
            List<UUID> tooMuch = List.of();
            has.lock.lock();
            try {
                // Forgotten while this waited for it: what is kept now is another.
                if (sent.get(mapId) != has) {
                    continue;
                }
                has.asked = false;
                try {
                    work.accept(has);
                } finally {
                    if (sent.get(mapId) == has) {
                        if (has.isNone()) {
                            sizes.forget(mapId);
                            sent.remove(mapId, has);
                        } else if (has.fight != null) {
                            tooMuch = sizes.used(mapId, bytes(has.fight));
                        }
                    }
                }
            } finally {
                has.lock.unlock();
                has.letGoIfAsked();
                tooMuch.forEach(this::letGo);
            }
            return;
        }
    }

    private void letGo(UUID mapId) {
        Sent has = sent.get(mapId);
        if (has != null) {
            has.asked = true;
            has.letGoIfAsked();
        }
    }

    /** The campaign's maps with a fight. */
    public List<UUID> on(UUID sessionId) {
        return combats.mapsWithAFight(sessionId);
    }

    /** The players have no fight on the maps any more: it is over, or the map is hidden from them or gone. */
    public void forget(Collection<UUID> mapIds) {
        mapIds.forEach(mapId -> {
            sizes.forget(mapId);
            sent.remove(mapId);
        });
    }

    /** About how many bytes a fight takes: each entry with its texts, and the ids of its tokens. */
    private static long bytes(CombatDto fight) {
        long bytes = 200;
        for (CombatDto.Entry entry : fight.entries()) {
            bytes += 200 + 40L * entry.tokenIds().size() + 2L * length(entry.label()) + 2L * length(entry.problem());
        }
        return bytes;
    }

    private static int length(@Nullable String text) {
        return text == null ? 0 : text.length();
    }

    /** How many fights are kept, also only as digests. */
    int kept() {
        return sent.size();
    }

    /** About how many bytes the fights kept take, for tests. */
    long bytes() {
        return sizes.all();
    }
}
