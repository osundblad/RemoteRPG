package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.SafetyCardDto;
import se.eris.rrpg.remoterpg.dto.SafetyCardKind;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.Comparator;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.function.LongSupplier;

/**
 * The safety cards played in each campaign: anyone asks the table, without their name, to skip what is happening, to
 * pause, or to take back what just happened. Nothing says who played a card: not the event, not what is kept here (but
 * for {@link #AGAIN_AFTER_MS}, to keep one person from playing the same card over and over), not the dice log, the
 * database or the server's log. Kept in this server's memory only (see "One instance" in CLAUDE.md).
 * <p>
 * A card stays open until a GM gets it (Got it), and is then gone for every GM; the players see it a while
 * ({@link #PLAYERS_SEE_MS}) or until a GM got it. One card of each kind is open at a time: playing the one open again
 * shows it again, with the same id. Every card goes to the whole campaign, the one who played it too, so their screen
 * looks like everybody else's.
 */
@Service
public class SafetyCards {

    /** One person plays the same card at most this often; what comes sooner is dropped without a word. */
    static final long AGAIN_AFTER_MS = 30_000;
    /** How long the players see a card no GM got yet: they get it with the board this long after it was played. */
    static final long PLAYERS_SEE_MS = 120_000;
    /** A card no GM got is forgotten this long after it was last played. */
    static final long KEPT_MS = 3_600_000;

    private final GameSessionRepository sessions;
    private final LongSupplier clock;

    /** When a person last played a kind of card: forgotten {@link #AGAIN_AFTER_MS} later. */
    private final ConcurrentMap<Played, Long> lastPlayed = new ConcurrentHashMap<>();
    /** Per campaign, its open cards: one per kind at most, changed under the map's own lock. */
    private final ConcurrentMap<UUID, Map<SafetyCardKind, Open>> open = new ConcurrentHashMap<>();

    /** Who played which kind, for {@link #AGAIN_AFTER_MS} only. */
    private record Played(UUID participantId, SafetyCardKind kind) {
    }

    /** An open card: its id, and when it was last played (epoch millis). */
    private record Open(UUID id, long playedAt) {
    }

    @Autowired
    public SafetyCards(GameSessionRepository sessions) {
        this(sessions, System::currentTimeMillis);
    }

    /** With another clock (epoch millis), for tests. */
    SafetyCards(GameSessionRepository sessions, LongSupplier clock) {
        this.sessions = sessions;
        this.clock = clock;
    }

    /**
     * Anyone plays the safety card. Nothing when the campaign has the safety card turned off, or when the same person
     * played the same card within {@link #AGAIN_AFTER_MS}.
     */
    @Transactional(readOnly = true)
    public @NonNull Optional<BoardEvent> play(ParticipantPrincipal actor, UUID sessionId, SafetyCardKind kind) {
        Authorization.requireMember(actor, sessionId);
        if (kind == null) {
            throw Errors.badRequest("Which card?");
        }
        if (!sessions.require(sessionId).getRules().safetyCard()) {
            return Optional.empty();
        }
        long now = clock.getAsLong();
        boolean[] allowed = {false};
        lastPlayed.compute(new Played(actor.participantId(), kind), (_, before) -> {
            if (before != null && now - before < AGAIN_AFTER_MS) {
                return before;
            }
            allowed[0] = true;
            return now;
        });
        if (!allowed[0]) {
            return Optional.empty();
        }
        while (true) {
            Map<SafetyCardKind, Open> cards = open.computeIfAbsent(sessionId,
                    _ -> new EnumMap<>(SafetyCardKind.class));
            synchronized (cards) {
                if (open.get(sessionId) != cards) {
                    continue; // forgotten meanwhile, being empty: play it on the campaign's new one
                }
                Open shown = cards.get(kind);
                UUID id = shown == null ? UUID.randomUUID() : shown.id();
                cards.put(kind, new Open(id, now));
                return Optional.of(BoardEvent.safetyCard(new SafetyCardDto(id, kind)));
            }
        }
    }

    /** A GM got the card: it goes for every GM, and the players are told. Nothing when it was already got. */
    public @NonNull Optional<BoardEvent> got(ParticipantPrincipal actor, UUID sessionId, UUID cardId) {
        Authorization.requireGm(actor, sessionId);
        Map<SafetyCardKind, Open> cards = open.get(sessionId);
        if (cards == null) {
            return Optional.empty();
        }
        synchronized (cards) {
            for (Map.Entry<SafetyCardKind, Open> card : cards.entrySet()) {
                if (card.getValue().id().equals(cardId)) {
                    cards.remove(card.getKey());
                    if (cards.isEmpty()) {
                        open.remove(sessionId, cards);
                    }
                    return Optional.of(BoardEvent.safetyCardDone(new SafetyCardDto(cardId, card.getKey())));
                }
            }
        }
        return Optional.empty();
    }

    /**
     * The open cards for the board loaded, the one played first first: a GM gets every one no GM got yet, a player
     * those played within {@link #PLAYERS_SEE_MS}.
     */
    public @NonNull List<SafetyCardDto> visibleTo(ParticipantPrincipal actor, UUID sessionId) {
        Map<SafetyCardKind, Open> cards = open.get(sessionId);
        if (cards == null) {
            return List.of();
        }
        long now = clock.getAsLong();
        synchronized (cards) {
            return cards.entrySet().stream()
                    .filter(card -> now - card.getValue().playedAt() < (actor.isGm() ? KEPT_MS : PLAYERS_SEE_MS))
                    .sorted(Comparator.comparingLong(card -> card.getValue().playedAt()))
                    .map(card -> new SafetyCardDto(card.getValue().id(), card.getKey()))
                    .toList();
        }
    }

    /** Forgets who played what once {@link #AGAIN_AFTER_MS} has passed, and the cards no GM got within an hour. */
    @Scheduled(fixedRate = AGAIN_AFTER_MS)
    public void forgetOld() {
        long now = clock.getAsLong();
        lastPlayed.values().removeIf(at -> now - at >= AGAIN_AFTER_MS);
        open.forEach((sessionId, cards) -> {
            synchronized (cards) {
                cards.values().removeIf(card -> now - card.playedAt() >= KEPT_MS);
                if (cards.isEmpty()) {
                    open.remove(sessionId, cards);
                }
            }
        });
    }

    /** Forgets the cards of a campaign that was deleted. */
    public void forgetCampaign(UUID sessionId) {
        open.remove(sessionId);
    }

    /** How many people's last cards are remembered, for tests. */
    int remembered() {
        return lastPlayed.size();
    }
}
