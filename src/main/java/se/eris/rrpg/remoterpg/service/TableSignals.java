package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.TableSignalsDto;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;

/**
 * Who in each campaign said they are away for a moment, and whose hands are up, in the order they were raised: what the
 * People box and the fight list show. Kept in this server's memory only (see "One instance" in CLAUDE.md), so a restart
 * lowers every hand. A hand stays up until its person or a GM lowers it, or its person goes; Away ends when its person
 * says they are back, rolls, moves a token or ends a turn ({@link #back}), or goes ({@link #gone}).
 * <p>
 * Each change returns the event that tells everybody, with the whole of the campaign's signals in it, or nothing when
 * nothing changed.
 */
@Service
public class TableSignals {

    /** The signals of each campaign that has any. */
    private final ConcurrentMap<UUID, Signals> campaigns = new ConcurrentHashMap<>();

    /** One campaign's signals; changed and read under its own lock. */
    private static final class Signals {
        private final Set<UUID> away = new LinkedHashSet<>();
        private final List<UUID> hands = new ArrayList<>();

        private @NonNull TableSignalsDto dto() {
            return new TableSignalsDto(List.copyOf(away), List.copyOf(hands));
        }

        private boolean isEmpty() {
            return away.isEmpty() && hands.isEmpty();
        }
    }

    /** What changes one campaign's signals; true when it changed them. */
    @FunctionalInterface
    private interface Change {
        boolean apply(Signals signals);
    }

    /** The campaign's signals now, for the board loaded. */
    public TableSignalsDto of(UUID sessionId) {
        Signals signals = campaigns.get(sessionId);
        if (signals == null) {
            return TableSignalsDto.NONE;
        }
        synchronized (signals) {
            return signals.dto();
        }
    }

    /** Whether the participant said they are away. */
    public boolean isAway(UUID sessionId, UUID participantId) {
        Signals signals = campaigns.get(sessionId);
        if (signals == null) {
            return false;
        }
        synchronized (signals) {
            return signals.away.contains(participantId);
        }
    }

    /** Anyone says they are away for a moment, or back. */
    public @NonNull Optional<BoardEvent> setAway(ParticipantPrincipal actor, UUID sessionId, boolean away) {
        Authorization.requireMember(actor, sessionId);
        UUID self = actor.participantId();
        return change(sessionId, s -> away ? s.away.add(self) : s.away.remove(self));
    }

    /** Anyone raises their hand (it goes last in line), or lowers it. */
    public @NonNull Optional<BoardEvent> raiseHand(ParticipantPrincipal actor, UUID sessionId, boolean up) {
        Authorization.requireMember(actor, sessionId);
        UUID self = actor.participantId();
        return change(sessionId, s -> up ? !s.hands.contains(self) && s.hands.add(self) : s.hands.remove(self));
    }

    /**
     * Lowers a hand: a GM anybody's, or (with no participant) every hand; anyone else only their own, as with
     * {@link #raiseHand}.
     */
    public @NonNull Optional<BoardEvent> lowerHand(ParticipantPrincipal actor, UUID sessionId,
                                                   @Nullable UUID participantId) {
        Authorization.requireMember(actor, sessionId);
        if (!actor.isGm() && !actor.participantId().equals(participantId)) {
            throw Errors.forbidden("Only a game master can lower another's hand");
        }
        return change(sessionId, s -> {
            if (participantId != null) {
                return s.hands.remove(participantId);
            }
            boolean any = !s.hands.isEmpty();
            s.hands.clear();
            return any;
        });
    }

    /** The participant did something at the table (rolled, moved a token, ended a turn): they are not away. */
    public @NonNull Optional<BoardEvent> back(UUID sessionId, UUID participantId) {
        return change(sessionId, s -> s.away.remove(participantId));
    }

    /** The participant's boards are gone: their hand goes down, and they are no longer away either. */
    public @NonNull Optional<BoardEvent> gone(UUID sessionId, UUID participantId) {
        return change(sessionId, s -> s.away.remove(participantId) | s.hands.remove(participantId));
    }

    /** Forgets the participant (removed from the campaign), without an event: the others drop them anyway. */
    public void forget(UUID sessionId, UUID participantId) {
        change(sessionId, s -> s.away.remove(participantId) | s.hands.remove(participantId));
    }

    /** How many campaigns have signals kept, for tests: those with nobody away and no hand up are forgotten. */
    int campaignsKept() {
        return campaigns.size();
    }

    /** Forgets every signal of a campaign that was deleted. */
    public void forgetCampaign(UUID sessionId) {
        campaigns.remove(sessionId);
    }

    /**
     * Changes the campaign's signals under its lock, and gives the event with them all when they changed. A campaign
     * left with none is forgotten, so campaigns no longer played do not pile up.
     */
    private @NonNull Optional<BoardEvent> change(UUID sessionId, Change change) {
        while (true) {
            Signals signals = campaigns.computeIfAbsent(sessionId, _ -> new Signals());
            synchronized (signals) {
                if (campaigns.get(sessionId) != signals) {
                    continue; // forgotten meanwhile, being empty: change the campaign's new one
                }
                if (!change.apply(signals)) {
                    if (signals.isEmpty()) {
                        campaigns.remove(sessionId, signals);
                    }
                    return Optional.empty();
                }
                TableSignalsDto now = signals.dto();
                if (signals.isEmpty()) {
                    campaigns.remove(sessionId, signals);
                }
                return Optional.of(BoardEvent.signalsChanged(now));
            }
        }
    }
}
